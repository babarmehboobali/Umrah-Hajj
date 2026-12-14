import ExpoModulesCore
import ImageIO
import Foundation
import Vision

public final class AstraQrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AstraQr")
    AsyncFunction("decode") { (input: String, region: String) throws -> [String] in
      guard let url = URL(string: input), url.isFileURL else { throw NSError(domain: "QR", code: 1) }
      let file = url.resolvingSymlinksInPath().standardizedFileURL
      var safe = [FileManager.default.temporaryDirectory, FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]]
      if let group=Bundle.main.object(forInfoDictionaryKey:"ExpoShareIntoAppGroupId") as? String,
        let container=FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:group) {
        safe.append(container.appendingPathComponent("Library/Caches/expo-sharing",isDirectory:true))
      }
      guard safe.contains(where: { file.path.hasPrefix($0.resolvingSymlinksInPath().standardizedFileURL.path + "/") }),
            let length = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, length > 0, length <= 8*1024*1024,
            let source = CGImageSourceCreateWithURL(file as CFURL, [kCGImageSourceShouldCache:false] as CFDictionary),
            let kind = CGImageSourceGetType(source) as String?, ["public.png","public.jpeg","org.webmproject.webp"].contains(kind),
            let props = CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
            let width = props[kCGImagePropertyPixelWidth] as? Int, let height = props[kCGImagePropertyPixelHeight] as? Int,
            (1...16384).contains(width), (1...16384).contains(height), width*height <= 48_000_000,
            let image = CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:2048] as CFDictionary)
      else { throw NSError(domain: "QR",code: 2) }
      let request = VNDetectBarcodesRequest()
      request.symbologies = [.qr]
      let areas: [String:CGRect] = ["all":CGRect(x:0,y:0,width:1,height:1),"center":CGRect(x:0.17,y:0.17,width:0.66,height:0.66),"tl":CGRect(x:0,y:0.35,width:0.65,height:0.65),"tr":CGRect(x:0.35,y:0.35,width:0.65,height:0.65),"bl":CGRect(x:0,y:0,width:0.65,height:0.65),"br":CGRect(x:0.35,y:0,width:0.65,height:0.65)]
      guard let area = areas[region] else { throw NSError(domain:"QR",code:3) }
      request.regionOfInterest=area
      try VNImageRequestHandler(cgImage:image).perform([request])
      return Array((request.results ?? []).compactMap { $0.payloadStringValue }.filter { !$0.isEmpty && $0.utf8.count<=8192 }.prefix(16))
    }
  }
}
