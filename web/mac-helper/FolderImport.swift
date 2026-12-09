import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Make a private, browser-readable session. Only re-encoded image pixels and
/// relative image metadata enter the manifest. The original files stay in place.
func makeSession(folder: URL, assets: URL, destination: URL) throws -> URL {
    let fm = FileManager.default
    try fm.createDirectory(at: destination, withIntermediateDirectories: true,
                           attributes: [.posixPermissions: 0o700])
    let keys: [URLResourceKey] = [.isRegularFileKey, .isSymbolicLinkKey, .contentModificationDateKey]
    var incomplete = false
    guard let walker = fm.enumerator(at: folder, includingPropertiesForKeys: keys,
                                     options: [.skipsHiddenFiles, .skipsPackageDescendants],
                                     errorHandler: { _, _ in incomplete = true; return true }) else {
        throw CocoaError(.fileReadNoPermission)
    }
    let manifest = destination.appendingPathComponent("photos.js")
    try Data().write(to: manifest)
    let output = try FileHandle(forWritingTo: manifest)
    defer { try? output.close() }
    func write(_ string: String) throws { try output.write(contentsOf: Data(string.utf8)) }
    func json(_ value: Any) throws -> Data {
        try JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])
    }
    try write("window.picollaImport={name:")
    try output.write(contentsOf: json(folder.lastPathComponent))
    try write(",pictures:[")
    var count = 0
    let imageExtensions: Set<String> = ["jpg","jpeg","jfif","png","heic","heif","avif","gif","webp","bmp","tif","tiff","ico","dng"]
    var skipped = 0
    for case let url as URL in walker {
        guard imageExtensions.contains(url.pathExtension.lowercased()) else { continue }
        try autoreleasepool {
            guard let values = try? url.resourceValues(forKeys: Set(keys)),
                  values.isRegularFile == true, values.isSymbolicLink != true else { return }
            let options = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                           kCGImageSourceCreateThumbnailWithTransform: true,
                           kCGImageSourceThumbnailMaxPixelSize: 2560] as CFDictionary
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                  let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else {
                skipped += 1; return
            }
            let data = NSMutableData()
            let opaque = [.none, .noneSkipFirst, .noneSkipLast].contains(image.alphaInfo)
            let format = opaque ? UTType.jpeg : UTType.png
            guard let target = CGImageDestinationCreateWithData(data, format.identifier as CFString, 1, nil) else {
                skipped += 1; return
            }
            CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: 0.94] as CFDictionary)
            guard CGImageDestinationFinalize(target) else { skipped += 1; return }
            let path = url.deletingLastPathComponent().pathComponents.dropFirst(folder.pathComponents.count)
            if count > 0 { try write(",") }
            try output.write(contentsOf: json(["name": url.lastPathComponent, "path": path.joined(separator: "/"),
                                               "type": (opaque ? "image/jpeg" : "image/png"), "data": data.base64EncodedString(),
                                               "modified": Int((values.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000)]))
            count += 1
        }
    }
    try write("],skipped:\(skipped),incomplete:\(incomplete)};")
    for name in ["style.css", "app.js", "photos"] {
        try fm.copyItem(at: assets.appendingPathComponent(name), to: destination.appendingPathComponent(name))
    }
    var html = try String(contentsOf: assets.appendingPathComponent("index.html"), encoding: .utf8)
    html = html.replacingOccurrences(of: "<script src=\"app.js", with: "<script src=\"photos.js\"></script>\n<script src=\"app.js")
    let page = destination.appendingPathComponent("index.html")
    try html.write(to: page, atomically: true, encoding: .utf8)
    return page
}
