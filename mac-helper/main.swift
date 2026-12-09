import AppKit

final class Importer: NSObject, NSApplicationDelegate {
    private var started = false
    func applicationDidFinishLaunching(_ notification: Notification) { choose() }
    func application(_ application: NSApplication, open urls: [URL]) { choose() }

    private func choose() {
        guard !started else { return }
        started = true
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.prompt = "이 폴더의 사진 가져오기"
        panel.message = "하위 폴더까지 사진을 찾아 브라우저에서 콜라주를 엽니다."
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        guard panel.runModal() == .OK, let folder = panel.url else { NSApp.terminate(nil); return }
        let fm = FileManager.default
        let destination = fm.temporaryDirectory.appendingPathComponent("PICOLLA-" + UUID().uuidString)
        let progress = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 70),
                               styleMask: [.titled], backing: .buffered, defer: false)
        progress.title = "PICOLLA"
        let label = NSTextField(labelWithString: "폴더에서 사진을 찾고 있습니다…")
        label.frame.origin = NSPoint(x: 20, y: 25)
        progress.contentView?.addSubview(label)
        progress.center()
        progress.makeKeyAndOrderFront(nil)
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let page = try makeSession(folder: folder, assets: Bundle.main.resourceURL!, destination: destination)
                DispatchQueue.main.async {
                    progress.close()
                    let browser = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.com")!)
                    if let browser = browser {
                        NSWorkspace.shared.open([page], withApplicationAt: browser, configuration: .init()) { _, error in
                            if let error = error { NSAlert(error: error).runModal() }
                            NSApp.terminate(nil)
                        }
                    } else {
                        NSWorkspace.shared.open(page)
                        NSApp.terminate(nil)
                    }
                }
            } catch {
                try? fm.removeItem(at: destination)
                DispatchQueue.main.async {
                    progress.close()
                    NSAlert(error: error).runModal()
                    NSApp.terminate(nil)
                }
            }
        }
    }
}
let app = NSApplication.shared
let delegate = Importer()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
