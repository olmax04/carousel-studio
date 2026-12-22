import Vision
import CoreImage
import Foundation
let ctx = CIContext()
for p in CommandLine.arguments.dropFirst() {
  let img = CIImage(contentsOf: URL(fileURLWithPath: p), options: [.applyOrientationProperty: true])!
  let r = VNGenerateForegroundInstanceMaskRequest(); let h = VNImageRequestHandler(ciImage: img)
  do { try h.perform([r]); if let o = r.results?.first { let b = try o.generateScaledMaskForImage(forInstances: o.allInstances, from: h); try ctx.writePNGRepresentation(of: CIImage(cvPixelBuffer: b), to: URL(fileURLWithPath: p + ".mask.png"), format: .L8, colorSpace: CGColorSpace(name: CGColorSpace.linearGray)!); print(p, "ok", o.allInstances.count) } else { print(p, "none") } } catch { print(p, error) }
}
