import ExpoModulesCore
import CoreBluetooth
import MultipeerConnectivity

private let kUmrahServiceUUID = CBUUID(string: "7A4F0001-9E12-4D8C-B3A1-55A8E9011447")
private let kUmrahCharUUID    = CBUUID(string: "7A4F0002-9E12-4D8C-B3A1-55A8E9011447")
private let kMultipeerType    = "umrahmesh"
private let kGattHeaderBytes  = 6
private let kMaxChunkPayload  = 174
private let kStaleChunkTtlSec: TimeInterval = 20.0

private struct GattBucket {
  var parts: [Int: Data] = [:]
  let createdAt: Date = Date()
}

public class UmrahP2PBridgeModule: Module,
  CBCentralManagerDelegate, CBPeripheralManagerDelegate, CBPeripheralDelegate,
  MCSessionDelegate, MCNearbyServiceAdvertiserDelegate, MCNearbyServiceBrowserDelegate {

  private var centralManager: CBCentralManager?
  private var peripheralManager: CBPeripheralManager?
  private var beaconCharacteristic: CBMutableCharacteristic?
  private var connectedAndroidPeripherals: [UUID: CBPeripheral] = [:]
  private var gattWriteChars: [UUID: CBCharacteristic] = [:]
  private var gattReassembly: [UInt16: GattBucket] = [:]
  private var pendingNotifyQueue: [Data] = []
  private var gattMsgCounter: UInt16 = 1
  private var currentBeaconData = Data(count: 16)
  private var activeGroupHash = ""
  private var dutyCycleMode = "high_alert_1s"
  private var communityRelayEnabled = false
  private var myPeerID: MCPeerID?
  private var mcSession: MCSession?
  private var mcAdvertiser: MCNearbyServiceAdvertiser?
  private var mcBrowser: MCNearbyServiceBrowser?
  /// v11.2: LAN / hotspot UDP 41447 (unicast; see UmrahLanUdp.swift for the iOS broadcast limits).
  private lazy var lanUdp: UmrahLanUdp = UmrahLanUdp { [weak self] peer, channel, dataBase64 in
    self?.sendEvent("onPayloadReceived", ["peerId": peer, "channel": channel, "dataBase64": dataBase64, "transport": "lan_udp", "timestampMs": Int(Date().timeIntervalSince1970 * 1000)])
  }
  /// v11.2: CoreBluetooth restoration + Multipeer retry.
  private var isMeshRunning = false
  private var mcRetryCount = 0
  private let kMaxMcRetries = 3
  private var mcRetryWorkItem: DispatchWorkItem?
  private var restoredPeripherals: [CBPeripheral] = []

  public func definition() -> ModuleDefinition {
    Name("UmrahP2PBridge")
    Events("onBeaconReceived", "onPayloadReceived", "onPeerStateChanged", "onRadioError", "onRadioStateChanged")

    AsyncFunction("startMesh") { (config: [String: Any]) -> Bool in
      let localPeer = config["localPeerId"] as? String ?? UIDevice.current.name
      self.activeGroupHash = config["groupHashHex"] as? String ?? ""
      self.dutyCycleMode = config["dutyCycleMode"] as? String ?? "high_alert_1s"
      self.communityRelayEnabled = config["communityRelayEnabled"] as? Bool ?? false
      if let b64 = config["beaconPayloadBase64"] as? String, let data = Data(base64Encoded: b64) { self.currentBeaconData = data }
      self.isMeshRunning = true
      self.mcRetryCount = 0
      self.mcRetryWorkItem?.cancel()
      DispatchQueue.main.async { self.startBluetooth(); self.startMultipeer(peerName: localPeer) }
      self.lanUdp.start()
      return true
    }

    AsyncFunction("stopMesh") {
      self.isMeshRunning = false
      self.mcRetryWorkItem?.cancel()
      self.mcRetryWorkItem = nil
      self.mcRetryCount = 0
      DispatchQueue.main.async {
        self.centralManager?.stopScan(); self.peripheralManager?.stopAdvertising()
        self.mcAdvertiser?.stopAdvertisingPeer(); self.mcBrowser?.stopBrowsingForPeers(); self.mcSession?.disconnect()
        self.connectedAndroidPeripherals.removeAll(); self.gattWriteChars.removeAll()
        self.gattReassembly.removeAll(); self.pendingNotifyQueue.removeAll()
        self.restoredPeripherals.removeAll()
      }
      self.lanUdp.stop()
    }

    AsyncFunction("setDutyCycleMode") { (mode: String) in
      // v11.2: "max_range" is accepted; iOS exposes no Coded PHY / TX power control, so it behaves like high_alert_1s.
      self.dutyCycleMode = (mode == "eco_4s" || mode == "max_range") ? mode : "high_alert_1s"
    }

    AsyncFunction("setCommunityRelayEnabled") { (enabled: Bool) in
      self.communityRelayEnabled = enabled
    }

    AsyncFunction("updateBeaconPayload") { (payloadBase64: String) in
      guard let data = Data(base64Encoded: payloadBase64) else { return }
      self.currentBeaconData = data
    }

    AsyncFunction("broadcastPayload") { (channel: String, dataBase64: String) -> Int in
      guard let encoded = try? JSONSerialization.data(withJSONObject: ["c": channel, "d": dataBase64]) else { return 0 }
      var delivered = 0
      if let session = self.mcSession, !session.connectedPeers.isEmpty {
        try? session.send(encoded, toPeers: session.connectedPeers, with: .reliable)
        delivered += session.connectedPeers.count
      }
      // v11.2.0: live-walkie segments only go on fast links (Multipeer / LAN UDP), never on BLE GATT.
      if channel != "live" && (!self.gattWriteChars.isEmpty || self.beaconCharacteristic != nil) {
        self.broadcastGattChunks(payload: encoded)
        delivered += max(1, self.gattWriteChars.count)
      }
      delivered += self.lanUdp.send(envelope: encoded)
      return delivered
    }

    AsyncFunction("getPocketGuardHealth") { () -> [String: Any] in
      return [
        "batteryOptimizationIgnored": true,
        "foregroundServiceActive": true,
        "dutyCycleMode": self.dutyCycleMode,
        "manufacturer": "Apple",
      ]
    }
    // v10.1 Connection Status API (iOS: MultipeerConnectivity + CoreBluetooth). Android has the full implementation.
    AsyncFunction("getLinks") { () -> [String: Any] in
      let mc = self.mcSession?.connectedPeers.map { $0.displayName } ?? []
      return [
        "running": self.mcSession != nil,
        "nearby": mc, "nearbyPending": 0, "nearbyDiscovered": 0,
        "nearbyAdvertising": self.mcAdvertiser != nil, "nearbyDiscovering": self.mcBrowser != nil,
        "gattServer": [String](), "gattClient": Array(self.gattWriteChars.keys.map { $0.uuidString }),
        "bleAdvertising": self.peripheralManager?.isAdvertising ?? false, "bleScanning": self.centralManager?.isScanning ?? false,
        "udpListening": self.lanUdp.isListening, "multicastLock": false,
        "bleCodedActive": false, "hotspotActive": false, "hotspotJoined": false, "wifiAwareActive": false,
        "udpPeers": self.lanUdp.peerCount,
        "communityRelayEnabled": self.communityRelayEnabled,
        "bluetoothOn": self.centralManager?.state == .poweredOn, "locationOn": true,
        "foregroundService": true, "errors": [String: String](),
      ]
    }
    AsyncFunction("getRadioState") { () -> [String: Any] in
      return ["bluetoothOn": self.centralManager?.state == .poweredOn, "bluetoothPresent": true, "locationOn": true, "wifiOn": true, "sdkInt": 0, "manufacturer": "Apple"]
    }
    AsyncFunction("openBluetoothSettings") { () -> Bool in
      DispatchQueue.main.async { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } }
      return true
    }
    AsyncFunction("openLocationSettings") { () -> Bool in
      DispatchQueue.main.async { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } }
      return true
    }
    AsyncFunction("openWifiSettings") { () -> Bool in false }

    // v11.2 range — honest iOS capabilities: no hotspot hosting, no Coded PHY, no Wi-Fi Aware API for apps.
    // Joining an Android leader's hotspot is done by scanning its WIFI: QR code with the iPhone Camera.
    AsyncFunction("getRadioCapabilities") { () -> [String: Any] in
      return [
        "platform": "ios", "sdkInt": 0,
        "bleCodedPhy": false, "bleExtendedAdvertising": false, "bleMaxAdvDataLength": 31,
        "wifiAware": false, "localOnlyHotspot": false, "hotspotJoin": false, "lanUdp": true,
      ]
    }
    AsyncFunction("startLocalHotspot") { () -> [String: Any] in
      return ["ok": false, "error": "unsupported"]
    }
    AsyncFunction("stopLocalHotspot") { () -> Bool in false }
    AsyncFunction("joinLocalHotspot") { (ssid: String, passphrase: String) -> [String: Any] in
      return ["ok": false, "state": "unsupported"]
    }
    AsyncFunction("leaveLocalHotspot") { () -> Bool in false }
    AsyncFunction("openBatteryOptimizationSettings") { () -> Bool in false }
    AsyncFunction("openOemAutoStartSettings") { () -> Bool in false }

    Function("isOpusAvailable") { () -> Bool in OpusNativeCodec.isLibOpusLinked() }

    AsyncFunction("encodeOpusFrame") { (pcm16Base64: String, sampleRate: Int, bitrate: Int) -> String? in
      OpusNativeCodec.encodePcm16Base64(pcm16Base64, sampleRate: sampleRate, bitrate: bitrate)
    }
    AsyncFunction("decodeOpusFrame") { (opusBase64: String, sampleRate: Int) -> String? in
      OpusNativeCodec.decodeOpusBase64(opusBase64, sampleRate: sampleRate)
    }
  }

  private func pruneStaleGattBuckets() {
    let now = Date()
    gattReassembly = gattReassembly.filter { now.timeIntervalSince($0.value.createdAt) <= kStaleChunkTtlSec }
  }

  private func makeChunks(payload: Data, maxPayloadPerChunk: Int, msgId: UInt16) -> [Data] {
    let chunkSize = max(14, min(kMaxChunkPayload, maxPayloadPerChunk))
    let total = max(1, (payload.count + chunkSize - 1) / chunkSize)
    var frames: [Data] = []
    frames.reserveCapacity(total)
    for seq in 0..<total {
      let start = seq * chunkSize; let end = min(payload.count, start + chunkSize)
      var frame = Data(capacity: kGattHeaderBytes + (end - start))
      frame.append(UInt8((msgId >> 8) & 0xFF)); frame.append(UInt8(msgId & 0xFF))
      frame.append(UInt8((seq >> 8) & 0xFF)); frame.append(UInt8(seq & 0xFF))
      frame.append(UInt8((total >> 8) & 0xFF)); frame.append(UInt8(total & 0xFF))
      frame.append(payload.subdata(in: start..<end))
      frames.append(frame)
    }
    return frames
  }

  private func broadcastGattChunks(payload: Data) {
    gattMsgCounter = gattMsgCounter &+ 1
    let msgId = gattMsgCounter
    for (uuid, char) in gattWriteChars {
      if let p = connectedAndroidPeripherals[uuid] {
        let maxWrite = max(20, p.maximumWriteValueLength(for: .withoutResponse))
        for frame in makeChunks(payload: payload, maxPayloadPerChunk: maxWrite - kGattHeaderBytes, msgId: msgId) {
          p.writeValue(frame, for: char, type: .withoutResponse)
        }
      }
    }
    if beaconCharacteristic != nil {
      pendingNotifyQueue.append(contentsOf: makeChunks(payload: payload, maxPayloadPerChunk: kMaxChunkPayload, msgId: msgId))
      drainPendingNotifyQueue()
    }
  }

  private func drainPendingNotifyQueue() {
    guard let localChar = beaconCharacteristic, let pm = peripheralManager else { return }
    while !pendingNotifyQueue.isEmpty {
      if pm.updateValue(pendingNotifyQueue[0], for: localChar, onSubscribedCentrals: nil) {
        pendingNotifyQueue.removeFirst()
      } else { break }
    }
  }

  private func handleGattChunk(peerId: String, chunk: Data) {
    pruneStaleGattBuckets()
    guard chunk.count >= kGattHeaderBytes else { return }
    let msgId = (UInt16(chunk[0]) << 8) | UInt16(chunk[1])
    let seq   = (Int(chunk[2]) << 8) | Int(chunk[3])
    let total = (Int(chunk[4]) << 8) | Int(chunk[5])
    guard total > 0, total <= 4096, seq < total else { return }
    var bucket = gattReassembly[msgId] ?? GattBucket()
    bucket.parts[seq] = chunk.subdata(in: kGattHeaderBytes..<chunk.count)
    gattReassembly[msgId] = bucket
    if bucket.parts.count == total {
      gattReassembly.removeValue(forKey: msgId)
      var full = Data()
      for i in 0..<total { if let part = bucket.parts[i] { full.append(part) } }
      if let obj = try? JSONSerialization.jsonObject(with: full) as? [String: String], let ch = obj["c"], let d = obj["d"] {
        sendEvent("onPayloadReceived", ["peerId": peerId, "channel": ch, "dataBase64": d, "timestampMs": Int(Date().timeIntervalSince1970 * 1000)])
      }
    }
  }

  private func startBluetooth() {
    // Keep the existing restoration identifiers so iOS can resume this app's previous BLE session.
    if centralManager == nil {
      centralManager = CBCentralManager(delegate: self, queue: .global(qos: .userInitiated), options: [CBCentralManagerOptionRestoreIdentifierKey: "com.smartpathapps.umrahoffline.central"])
    } else if centralManager?.state == .poweredOn {
      centralManager?.scanForPeripherals(withServices: [kUmrahServiceUUID], options: [CBCentralManagerScanOptionAllowDuplicatesKey: dutyCycleMode != "eco_4s"])
    }
    if peripheralManager == nil {
      peripheralManager = CBPeripheralManager(delegate: self, queue: .global(qos: .userInitiated), options: [CBPeripheralManagerOptionRestoreIdentifierKey: "com.smartpathapps.umrahoffline.peripheral"])
    } else if peripheralManager?.state == .poweredOn {
      startPeripheralAdvertising()
    }
  }

  private func startMultipeer(peerName: String) {
    let peer = MCPeerID(displayName: peerName); myPeerID = peer
    let session = MCSession(peer: peer, securityIdentity: nil, encryptionPreference: .required); session.delegate = self; mcSession = session
    let adv = MCNearbyServiceAdvertiser(peer: peer, discoveryInfo: ["g": activeGroupHash], serviceType: kMultipeerType); adv.delegate = self; adv.startAdvertisingPeer(); mcAdvertiser = adv
    let browser = MCNearbyServiceBrowser(peer: peer, serviceType: kMultipeerType); browser.delegate = self; browser.startBrowsingForPeers(); mcBrowser = browser
  }

  public func centralManager(_ central: CBCentralManager, willRestoreState dict: [String: Any]) {
    if let peripherals = dict[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral] {
      for peripheral in peripherals {
        peripheral.delegate = self
        connectedAndroidPeripherals[peripheral.identifier] = peripheral
        if peripheral.state == .connected { restoredPeripherals.append(peripheral) }
      }
    }
  }

  public func centralManagerDidUpdateState(_ central: CBCentralManager) {
    guard central.state == .poweredOn else { return }
    if !restoredPeripherals.isEmpty {
      let toDiscover = restoredPeripherals
      restoredPeripherals.removeAll()
      for peripheral in toDiscover where peripheral.state == .connected {
        sendEvent("onPeerStateChanged", ["peerId": peripheral.identifier.uuidString, "state": "connected", "transport": "ble"])
        peripheral.discoverServices([kUmrahServiceUUID])
      }
    }
    if isMeshRunning {
      central.scanForPeripherals(withServices: [kUmrahServiceUUID], options: [CBCentralManagerScanOptionAllowDuplicatesKey: dutyCycleMode != "eco_4s"])
    }
  }
  public func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
    let serviceData = advertisementData[CBAdvertisementDataServiceDataKey] as? [CBUUID: Data]
    if let payload = serviceData?[kUmrahServiceUUID] ?? (advertisementData[CBAdvertisementDataManufacturerDataKey] as? Data), payload.count >= 16 {
      sendEvent("onBeaconReceived", ["peerId": peripheral.identifier.uuidString, "rssi": RSSI.intValue, "txPower": (advertisementData[CBAdvertisementDataTxPowerLevelKey] as? Int) ?? -59, "payloadBase64": payload.prefix(16).base64EncodedString(), "transport": "ble", "timestampMs": Int(Date().timeIntervalSince1970 * 1000)])
    }
    if connectedAndroidPeripherals[peripheral.identifier] == nil {
      connectedAndroidPeripherals[peripheral.identifier] = peripheral; peripheral.delegate = self; central.connect(peripheral, options: nil)
    }
  }
  public func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    sendEvent("onPeerStateChanged", ["peerId": peripheral.identifier.uuidString, "state": "connected", "transport": "ble"])
    peripheral.discoverServices([kUmrahServiceUUID])
  }
  public func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    connectedAndroidPeripherals.removeValue(forKey: peripheral.identifier)
    gattWriteChars.removeValue(forKey: peripheral.identifier)
    sendEvent("onPeerStateChanged", ["peerId": peripheral.identifier.uuidString, "state": "disconnected", "transport": "ble"])
  }
  public func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    connectedAndroidPeripherals.removeValue(forKey: peripheral.identifier); gattWriteChars.removeValue(forKey: peripheral.identifier)
  }
  public func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) { peripheral.services?.filter { $0.uuid == kUmrahServiceUUID }.forEach { peripheral.discoverCharacteristics([kUmrahCharUUID], for: $0) } }
  public func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    service.characteristics?.filter { $0.uuid == kUmrahCharUUID }.forEach { gattWriteChars[peripheral.identifier] = $0; peripheral.setNotifyValue(true, for: $0); peripheral.readValue(for: $0) }
  }
  public func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let d = characteristic.value else { return }
    if d.count == 16 {
      sendEvent("onBeaconReceived", ["peerId": peripheral.identifier.uuidString, "rssi": -65, "txPower": -59, "payloadBase64": d.base64EncodedString(), "transport": "ble", "timestampMs": Int(Date().timeIntervalSince1970 * 1000)])
    } else { handleGattChunk(peerId: peripheral.identifier.uuidString, chunk: d) }
  }
  public func peripheralManager(_ peripheral: CBPeripheralManager, willRestoreState dict: [String: Any]) {
    if let services = dict[CBPeripheralManagerRestoredStateServicesKey] as? [CBMutableService] {
      for service in services where service.uuid == kUmrahServiceUUID {
        if let chars = service.characteristics as? [CBMutableCharacteristic],
           let restoredChar = chars.first(where: { $0.uuid == kUmrahCharUUID }) {
          beaconCharacteristic = restoredChar
        }
      }
    }
  }

  public func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
    guard peripheral.state == .poweredOn else { return }
    if isMeshRunning { startPeripheralAdvertising() }
  }

  private func startPeripheralAdvertising() {
    guard let pm = peripheralManager, pm.state == .poweredOn else { return }
    if beaconCharacteristic == nil {
      let char = CBMutableCharacteristic(type: kUmrahCharUUID, properties: [.read, .notify, .writeWithoutResponse], value: nil, permissions: [.readable, .writeable])
      beaconCharacteristic = char
      let s = CBMutableService(type: kUmrahServiceUUID, primary: true)
      s.characteristics = [char]
      pm.add(s)
    }
    if !pm.isAdvertising {
      pm.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [kUmrahServiceUUID], CBAdvertisementDataLocalNameKey: "UMR-\(activeGroupHash.prefix(6))"])
    }
  }
  public func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
    guard request.offset <= currentBeaconData.count else { peripheral.respond(to: request, withResult: .invalidOffset); return }
    request.value = currentBeaconData.subdata(in: request.offset..<currentBeaconData.count)
    peripheral.respond(to: request, withResult: .success)
  }
  public func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) { drainPendingNotifyQueue() }
  public func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
    requests.forEach { if let d = $0.value { handleGattChunk(peerId: $0.central.identifier.uuidString, chunk: d) }; peripheral.respond(to: $0, withResult: .success) }
  }
  private func scheduleMultipeerRetry(reason: String) {
    guard isMeshRunning else { return }
    guard mcRetryCount < kMaxMcRetries else {
      sendEvent("onRadioError", ["transport": "multipeer", "message": "Multipeer max retries reached (\(reason))"])
      return
    }
    mcRetryCount += 1
    mcRetryWorkItem?.cancel()
    let jitterSeconds = Double.random(in: 5.0...15.0)
    let workItem = DispatchWorkItem { [weak self] in
      guard let self = self, self.isMeshRunning else { return }
      let peerName = self.myPeerID?.displayName ?? UIDevice.current.name
      self.mcAdvertiser?.stopAdvertisingPeer()
      self.mcBrowser?.stopBrowsingForPeers()
      self.mcSession?.disconnect()
      self.startMultipeer(peerName: peerName)
    }
    mcRetryWorkItem = workItem
    DispatchQueue.main.asyncAfter(deadline: .now() + jitterSeconds, execute: workItem)
  }

  public func browser(_ browser: MCNearbyServiceBrowser, didNotStartBrowsingForPeers error: Error) {
    scheduleMultipeerRetry(reason: "browse_failed: \(error.localizedDescription)")
  }

  public func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didNotStartAdvertisingPeer error: Error) {
    scheduleMultipeerRetry(reason: "advertise_failed: \(error.localizedDescription)")
  }

  public func session(_ session: MCSession, peer peerID: MCPeerID, didChange state: MCSessionState) {
    switch state {
    case .connected:
      mcRetryCount = 0
      mcRetryWorkItem?.cancel()
      sendEvent("onPeerStateChanged", ["peerId": peerID.displayName, "state": "connected", "transport": "multipeer"])
    case .notConnected:
      sendEvent("onPeerStateChanged", ["peerId": peerID.displayName, "state": "disconnected", "transport": "multipeer"])
      if isMeshRunning && session.connectedPeers.isEmpty {
        scheduleMultipeerRetry(reason: "peer_dropped")
      }
    case .connecting:
      sendEvent("onPeerStateChanged", ["peerId": peerID.displayName, "state": "discovering", "transport": "multipeer"])
    @unknown default:
      break
    }
  }
  public func session(_ session: MCSession, didReceive data: Data, fromPeer peerID: MCPeerID) {
    guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: String], let ch = obj["c"], let d = obj["d"] else { return }
    sendEvent("onPayloadReceived", ["peerId": peerID.displayName, "channel": ch, "dataBase64": d, "timestampMs": Int(Date().timeIntervalSince1970 * 1000)])
  }
  public func session(_ session: MCSession, didReceive stream: InputStream, withName streamName: String, fromPeer peerID: MCPeerID) {}
  public func session(_ session: MCSession, didStartReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, with progress: Progress) {}
  public func session(_ session: MCSession, didFinishReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?) {}
  public func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peerID: MCPeerID, withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) { invitationHandler(true, mcSession) }
  public func browser(_ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID, withDiscoveryInfo info: [String: String]?) {
    guard let s = mcSession else { return }
    let sameGroup = info?["g"] == activeGroupHash
    guard sameGroup || communityRelayEnabled else { return }
    if !sameGroup {
      // Leave room in MCSession (max 8 peers) for own-group members, and avoid simultaneous mutual invites.
      if s.connectedPeers.count >= 5 { return }
      if let me = myPeerID?.displayName, me >= peerID.displayName { return }
    }
    browser.invitePeer(peerID, to: s, withContext: nil, timeout: 15)
  }
  public func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {}
}
