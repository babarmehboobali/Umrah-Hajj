import Foundation
import Darwin

/// v11.2 range — iOS side of the LAN / hotspot UDP transport (port 41447), wire-compatible with Android:
/// the JSON envelope {"c":channel,"d":base64}, split into UMC1 chunks (10-byte header) when larger than 60000 bytes.
///
/// iOS limits (honest): without Apple's com.apple.developer.networking.multicast entitlement an app can neither send
/// nor receive broadcast/multicast. So this transport UNICASTS: it sends a 4-byte "UMD1" probe across its /24 until an
/// Android phone answers (v11.2 Android replies and then unicasts to us), and afterwards sends frames to every peer
/// address it has heard. Typical use: an iPhone joins an Android leader's offline hotspot by scanning its WIFI: QR code.
final class UmrahLanUdp {
  static let port: UInt16 = 41447
  private static let maxPart = 60000
  private static let header = 10
  private static let probe: [UInt8] = [0x55, 0x4D, 0x44, 0x31] // "UMD1"
  private static let peerTtl: TimeInterval = 120
  private static let maxPeers = 64
  private static let probeEvery: TimeInterval = 15

  private let queue = DispatchQueue(label: "umrah.lan.udp")
  private var fd: Int32 = -1
  private var running = false
  private var peers: [String: Date] = [:]
  private var buckets: [String: (total: Int, parts: [Int: Data], created: Date)] = [:]
  private var msgCounter: UInt16 = 1
  private var lastProbe = Date.distantPast
  private let onEnvelope: (_ peer: String, _ channel: String, _ dataBase64: String) -> Void

  init(onEnvelope: @escaping (_ peer: String, _ channel: String, _ dataBase64: String) -> Void) {
    self.onEnvelope = onEnvelope
  }

  var isListening: Bool { queue.sync { fd >= 0 && running } }
  var peerCount: Int { queue.sync { peers.count } }

  func start() {
    queue.async {
      if self.fd >= 0 { return }
      let s = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
      guard s >= 0 else { return }
      var yes: Int32 = 1
      setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
      setsockopt(s, SOL_SOCKET, SO_REUSEPORT, &yes, socklen_t(MemoryLayout<Int32>.size))
      setsockopt(s, SOL_SOCKET, SO_BROADCAST, &yes, socklen_t(MemoryLayout<Int32>.size))
      var buf: Int32 = 1 << 18
      setsockopt(s, SOL_SOCKET, SO_SNDBUF, &buf, socklen_t(MemoryLayout<Int32>.size))
      setsockopt(s, SOL_SOCKET, SO_RCVBUF, &buf, socklen_t(MemoryLayout<Int32>.size))
      var addr = sockaddr_in()
      addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
      addr.sin_family = sa_family_t(AF_INET)
      addr.sin_port = UmrahLanUdp.port.bigEndian
      addr.sin_addr = in_addr(s_addr: INADDR_ANY)
      let bound = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(s, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
      guard bound == 0 else { close(s); return }
      self.fd = s
      self.running = true
      let t = Thread { [weak self] in self?.receiveLoop(s) }
      t.name = "umrah-udp-rx"
      t.start()
      self.sendProbesIfNeeded(force: true)
    }
  }

  func stop() {
    queue.sync {
      running = false
      if fd >= 0 { shutdown(fd, SHUT_RDWR); close(fd) }
      fd = -1
      peers.removeAll()
      buckets.removeAll()
    }
  }

  /// Sends one envelope to every known peer (plus a best-effort subnet broadcast). Returns peers addressed.
  @discardableResult
  func send(envelope: Data) -> Int {
    return queue.sync {
      guard fd >= 0 else { return 0 }
      pruneLocked()
      sendProbesIfNeeded(force: false)
      let parts = split(envelope)
      var targets = Array(peers.keys)
      if let bcast = UmrahLanUdp.localIPv4()?.broadcast { targets.append(bcast) } // works only with the entitlement
      for ip in targets { for p in parts { sendTo(ip, p) } }
      return peers.count
    }
  }

  // MARK: - internals (called on `queue`)
  private func sendTo(_ ip: String, _ data: Data) {
    var addr = sockaddr_in()
    addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    addr.sin_family = sa_family_t(AF_INET)
    addr.sin_port = UmrahLanUdp.port.bigEndian
    guard inet_pton(AF_INET, ip, &addr.sin_addr) == 1 else { return }
    _ = data.withUnsafeBytes { raw in
      withUnsafePointer(to: &addr) { ap in
        ap.withMemoryRebound(to: sockaddr.self, capacity: 1) { sendto(fd, raw.baseAddress, data.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
      }
    }
  }

  /// No peer known yet: unicast the 4-byte probe to every host of our /24 (at most every 15 s).
  private func sendProbesIfNeeded(force: Bool) {
    guard peers.isEmpty, fd >= 0 else { return }
    if !force && Date().timeIntervalSince(lastProbe) < UmrahLanUdp.probeEvery { return }
    guard let me = UmrahLanUdp.localIPv4() else { return }
    lastProbe = Date()
    let octets = me.ip.split(separator: ".")
    guard octets.count == 4, let last = Int(octets[3]) else { return }
    let prefix = octets[0..<3].joined(separator: ".")
    let probe = Data(UmrahLanUdp.probe)
    for host in 1...254 where host != last { sendTo("\(prefix).\(host)", probe) }
  }

  private func pruneLocked() {
    let now = Date()
    peers = peers.filter { now.timeIntervalSince($0.value) <= UmrahLanUdp.peerTtl }
    buckets = buckets.filter { now.timeIntervalSince($0.value.created) <= 60 }
  }

  private func split(_ env: Data) -> [Data] {
    if env.count <= UmrahLanUdp.maxPart { return [env] }
    msgCounter = msgCounter &+ 1
    let id = msgCounter
    let body = UmrahLanUdp.maxPart - UmrahLanUdp.header
    let total = (env.count + body - 1) / body
    return (0..<total).map { seq in
      var f = Data([0x55, 0x4D, 0x43, 0x31, UInt8(id >> 8), UInt8(id & 0xFF), UInt8(seq >> 8), UInt8(seq & 0xFF), UInt8(total >> 8), UInt8(total & 0xFF)])
      let start = env.startIndex + seq * body
      f.append(env[start..<min(env.endIndex, start + body)])
      return f
    }
  }

  private func receiveLoop(_ s: Int32) {
    var buffer = [UInt8](repeating: 0, count: 65536)
    while true {
      var from = sockaddr_in()
      var len = socklen_t(MemoryLayout<sockaddr_in>.size)
      let n = withUnsafeMutablePointer(to: &from) { fp in
        fp.withMemoryRebound(to: sockaddr.self, capacity: 1) { recvfrom(s, &buffer, buffer.count, 0, $0, &len) }
      }
      if n <= 0 { if queue.sync(execute: { !running || fd != s }) { return } else { continue } }
      var ipBuf = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
      var a = from.sin_addr
      inet_ntop(AF_INET, &a, &ipBuf, socklen_t(INET_ADDRSTRLEN))
      let src = String(cString: ipBuf)
      let data = Data(buffer[0..<n])
      handle(src: src, data: data)
    }
  }

  private func handle(src: String, data: Data) {
    let full: Data? = queue.sync {
      if src == UmrahLanUdp.localIPv4()?.ip { return nil }
      peers[src] = Date()
      if peers.count > UmrahLanUdp.maxPeers, let oldest = peers.min(by: { $0.value < $1.value })?.key { peers.removeValue(forKey: oldest) }
      if data.count == 4 && [UInt8](data) == UmrahLanUdp.probe { return nil }
      let b = [UInt8](data.prefix(UmrahLanUdp.header))
      guard data.count > UmrahLanUdp.header, b[0] == 0x55, b[1] == 0x4D, b[2] == 0x43, b[3] == 0x31 else { return data }
      let id = Int(b[4]) << 8 | Int(b[5]); let seq = Int(b[6]) << 8 | Int(b[7]); let total = Int(b[8]) << 8 | Int(b[9])
      guard total > 0, seq < total else { return nil }
      let key = "\(src):\(id)"
      var bucket = buckets[key] ?? (total: total, parts: [:], created: Date())
      guard bucket.total == total else { return nil }
      bucket.parts[seq] = data.subdata(in: (data.startIndex + UmrahLanUdp.header)..<data.endIndex)
      if bucket.parts.count < total { buckets[key] = bucket; return nil }
      buckets.removeValue(forKey: key)
      var out = Data()
      for i in 0..<total { if let p = bucket.parts[i] { out.append(p) } else { return nil } }
      return out
    }
    guard let env = full,
          let obj = try? JSONSerialization.jsonObject(with: env) as? [String: Any],
          let ch = obj["c"] as? String, let d = obj["d"] as? String else { return }
    onEnvelope(src, ch, d)
  }

  /// First IPv4 address on a Wi-Fi interface (en0 / bridge), with its /24-or-netmask broadcast address.
  static func localIPv4() -> (ip: String, broadcast: String)? {
    var ifaddr: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return nil }
    defer { freeifaddrs(ifaddr) }
    var result: (String, String)?
    for ptr in sequence(first: first, next: { $0.pointee.ifa_next }) {
      let ifa = ptr.pointee
      guard let sa = ifa.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET), let nm = ifa.ifa_netmask else { continue }
      let name = String(cString: ifa.ifa_name)
      guard name.hasPrefix("en") else { continue }
      let addr = sa.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
      let mask = nm.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
      func str(_ v: in_addr_t) -> String {
        var a = in_addr(s_addr: v); var b = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
        inet_ntop(AF_INET, &a, &b, socklen_t(INET_ADDRSTRLEN)); return String(cString: b)
      }
      result = (str(addr), str(addr | ~mask))
      if name == "en0" { break }
    }
    return result.map { (ip: $0.0, broadcast: $0.1) }
  }
}
