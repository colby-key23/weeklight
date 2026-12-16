// Weeklight Present for macOS.
//
// The presenter (the `present` folder, bundled in Resources/Present) runs in a WebKit window,
// served from a small web server on this Mac only (127.0.0.1). The audience and stage screens are
// native windows: when a projector or TV is connected, the audience screen fills it by itself.
import AppKit
import Network
import WebKit

@main
enum PresentMain {
    static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }
}

// MARK: - Local web server (this Mac only)

final class LocalServer {
    // A fixed port keeps the song library in the same place between launches.
    static let port: UInt16 = 47817
    private let root: URL
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "weeklight.present.server")

    init(root: URL) {
        self.root = root.standardizedFileURL
    }

    func start(_ done: @escaping (Error?) -> Void) {
        do {
            let parameters = NWParameters.tcp
            parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: NWEndpoint.Port(rawValue: Self.port)!)
            let listener = try NWListener(using: parameters)
            var reported = false
            listener.stateUpdateHandler = { state in
                let result: Error??
                switch state {
                case .ready: result = .some(nil)
                case .failed(let error): result = .some(error)
                default: result = nil
                }
                guard let result, !reported else { return }
                reported = true
                DispatchQueue.main.async { done(result) }
            }
            listener.newConnectionHandler = { [weak self] connection in self?.handle(connection) }
            listener.start(queue: queue)
            self.listener = listener
        } catch {
            done(error)
        }
    }

    private func handle(_ connection: NWConnection) {
        connection.start(queue: queue)
        receive(connection, buffer: Data())
    }

    private func receive(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self else { return connection.cancel() }
            var buffer = buffer
            if let data { buffer.append(data) }
            if let end = buffer.range(of: Data("\r\n\r\n".utf8)) {
                self.respond(connection, head: String(decoding: buffer[buffer.startIndex..<end.lowerBound], as: UTF8.self))
            } else if error != nil || isComplete || buffer.count > 65536 {
                connection.cancel()
            } else {
                self.receive(connection, buffer: buffer)
            }
        }
    }

    private func respond(_ connection: NWConnection, head: String) {
        let parts = (head.components(separatedBy: "\r\n").first ?? "").components(separatedBy: " ")
        guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD" else {
            return send(connection, status: "405 Method Not Allowed", type: "text/plain", body: Data("Not allowed".utf8), headOnly: false)
        }
        var path = parts[1].components(separatedBy: "?").first ?? "/"
        path = path.removingPercentEncoding ?? path
        if path.hasSuffix("/") { path += "index.html" }
        let file = root.appendingPathComponent(String(path.drop(while: { $0 == "/" }))).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let body = try? Data(contentsOf: file) else {
            return send(connection, status: "404 Not Found", type: "text/plain", body: Data("Not found".utf8), headOnly: false)
        }
        send(connection, status: "200 OK", type: Self.mimeType(file.pathExtension), body: body, headOnly: parts[0] == "HEAD")
    }

    private func send(_ connection: NWConnection, status: String, type: String, body: Data, headOnly: Bool) {
        let header = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
        var data = Data(header.utf8)
        if !headOnly { data.append(body) }
        connection.send(content: data, completion: .contentProcessed { _ in connection.cancel() })
    }

    private static func mimeType(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "webmanifest": return "application/manifest+json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
    WKScriptMessageHandler, WKDownloadDelegate
{
    private let base = URL(string: "http://127.0.0.1:\(LocalServer.port)/")!
    private var server: LocalServer!
    private var window: NSWindow!
    private var webView: WKWebView!
    private var outputs: [String: NSWindow] = [:] // "audience" and "stage"
    private var keepAwake: NSObjectProtocol?

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Only one copy may run: both would want the same screens and the same library.
        let others = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            .filter { $0 != NSRunningApplication.current }
        if let other = others.first {
            other.activate()
            NSApp.terminate(nil)
            return
        }

        buildMenu()
        webView = makeWebView()
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Weeklight Present"
        window.minSize = NSSize(width: 1000, height: 640)
        window.backgroundColor = NSColor(red: 0x0f / 255, green: 0x11 / 255, blue: 0x11 / 255, alpha: 1)
        window.contentView = webView
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("WeeklightPresentWindow")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        let root = Bundle.main.resourceURL!.appendingPathComponent("Present")
        server = LocalServer(root: root)
        server.start { [weak self] error in
            guard let self else { return }
            if let error {
                let alert = NSAlert()
                alert.messageText = "Weeklight Present couldn’t start"
                alert.informativeText = "Another program is using what it needs (port \(LocalServer.port)). Restart the Mac and try again.\n\n\(error.localizedDescription)"
                alert.runModal()
                NSApp.terminate(nil)
            } else {
                self.webView.load(URLRequest(url: self.base))
            }
        }

        NotificationCenter.default.addObserver(
            self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func makeWebView() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default() // Keeps the song library between launches.
        configuration.userContentController.add(self, name: "weeklightPresent")
        configuration.preferences.isElementFullscreenEnabled = true
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.underPageBackgroundColor = .black
        return view
    }

    private func isLocal(_ url: URL) -> Bool {
        url.scheme == "http" && url.host == "127.0.0.1" && url.port == Int(LocalServer.port)
    }

    // MARK: Audience and stage screens

    // The page asks for a screen with webkit.messageHandlers.weeklightPresent.postMessage({ open: "audience" }).
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let mode = body["open"] as? String else { return }
        if mode == "audience" || mode == "stage" { showOutput(mode) }
    }

    @objc private func showAudience(_ sender: Any?) { showOutput("audience") }
    @objc private func showStage(_ sender: Any?) { showOutput("stage") }
    @objc private func closeOutputs(_ sender: Any?) { outputs.values.forEach { $0.close() } }

    private func showOutput(_ mode: String) {
        if let existing = outputs[mode] {
            place(existing, mode: mode)
            existing.orderFront(nil)
            return
        }
        let view = makeWebView()
        let output = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 960, height: 540),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        output.isReleasedWhenClosed = false
        output.backgroundColor = .black
        output.contentView = view
        output.delegate = self
        outputs[mode] = output
        place(output, mode: mode)
        output.orderFront(nil)
        view.load(URLRequest(url: URL(string: "output.html?mode=\(mode)", relativeTo: base)!.absoluteURL))
        updateKeepAwake()
        window.makeKeyAndOrderFront(nil) // keep the keyboard on the operator window
    }

    private func screenNumber(_ screen: NSScreen?) -> NSNumber? {
        screen?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber
    }

    // Audience: the first display that isn't the operator's. Stage: the next one, if there is one.
    // Without a spare display the screen opens as an ordinary window you can drag and resize.
    private func place(_ output: NSWindow, mode: String) {
        let operatorScreen = screenNumber(window.screen ?? NSScreen.main)
        let spare = NSScreen.screens.filter { screenNumber($0) != operatorScreen }
        let target: NSScreen? = mode == "audience" ? spare.first : (spare.count > 1 ? spare[1] : nil)
        let title = mode == "stage" ? "Stage Screen" : "Audience Screen"
        if let screen = target {
            output.styleMask = [.borderless]
            output.level = NSWindow.Level(rawValue: NSWindow.Level.mainMenu.rawValue + 1) // above the menu bar and Dock
            output.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            output.hasShadow = false
            output.setFrame(screen.frame, display: true)
        } else {
            if output.styleMask.contains(.borderless) || output.level != .normal {
                output.styleMask = [.titled, .closable, .miniaturizable, .resizable]
                output.level = .normal
                output.collectionBehavior = [.fullScreenPrimary]
                output.hasShadow = true
                output.setContentSize(NSSize(width: 960, height: 540))
                output.center()
            }
        }
        output.title = title
    }

    @objc private func screensChanged(_ notification: Notification) {
        for (mode, output) in outputs { place(output, mode: mode) }
    }

    // Keep the Mac and its displays awake while slides are showing.
    private func updateKeepAwake() {
        if outputs.isEmpty, let activity = keepAwake {
            ProcessInfo.processInfo.endActivity(activity)
            keepAwake = nil
        } else if !outputs.isEmpty, keepAwake == nil {
            keepAwake = ProcessInfo.processInfo.beginActivity(
                options: [.idleDisplaySleepDisabled, .idleSystemSleepDisabled, .userInitiated], reason: "Showing slides")
        }
    }

    func windowWillClose(_ notification: Notification) {
        guard let closing = notification.object as? NSWindow else { return }
        if closing === window {
            NSApp.terminate(nil)
            return
        }
        for (mode, output) in outputs where output === closing {
            outputs[mode] = nil
            DispatchQueue.main.async { closing.contentView = nil }
        }
        updateKeepAwake()
    }

    // MARK: Links, files and dialogs

    // Links to the web (Planning Center sign-in and plans) open in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if isLocal(url) || ["about", "blob", "data"].contains(url.scheme ?? "") { return decisionHandler(.allow) }
        if ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            if isLocal(url), url.path.hasSuffix("output.html") {
                showOutput(url.query?.contains("mode=stage") == true ? "stage" : "audience")
            } else if ["http", "https", "mailto"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }

    // "Import files…" in the library.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.treatsFilePackagesAsDirectories = false
        panel.beginSheetModal(for: webView.window ?? window) { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    // "Export .txt" and "Export all".
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { return completionHandler(nil) }
            try? FileManager.default.removeItem(at: url) // the panel already asked about replacing it
            completionHandler(url)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let alert = NSAlert()
        alert.messageText = "Couldn’t save the file"
        alert.informativeText = error.localizedDescription
        alert.beginSheetModal(for: window)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: webView.window ?? window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: webView.window ?? window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    // If the page's process stops (rare), load it again rather than leaving a blank window.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    @objc private func reloadPage(_ sender: Any?) { webView.reload() }

    // MARK: Menus

    private func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Weeklight Present", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Weeklight Present", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Weeklight Present", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        main.addItem(editItem)

        let screensItem = NSMenuItem()
        let screensMenu = NSMenu(title: "Screens")
        screensMenu.addItem(withTitle: "Show Audience Screen", action: #selector(showAudience(_:)), keyEquivalent: "1").target = self
        screensMenu.addItem(withTitle: "Show Stage Screen", action: #selector(showStage(_:)), keyEquivalent: "2").target = self
        let close = screensMenu.addItem(withTitle: "Close Audience and Stage Screens", action: #selector(closeOutputs(_:)), keyEquivalent: "w")
        close.keyEquivalentModifierMask = [.command, .option]
        close.target = self
        screensMenu.addItem(.separator())
        screensMenu.addItem(withTitle: "Reload", action: #selector(reloadPage(_:)), keyEquivalent: "r").target = self
        let fullScreen = screensMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.command, .control]
        screensItem.submenu = screensMenu
        main.addItem(screensItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowItem.submenu = windowMenu
        main.addItem(windowItem)
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = main
    }
}
