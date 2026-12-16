#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI

/// The audience screen (projector or TV) and the stage screen (confidence monitor). Each is a
/// native window. With a spare display connected, the audience screen fills the first one and the
/// stage screen the second; without one, they open as ordinary windows you can drag and resize.
@MainActor
final class OutputWindows: NSObject, NSWindowDelegate {
    enum Mode: String { case audience, stage }

    private var windows: [Mode: NSWindow] = [:]
    private var keepAwakeActivity: NSObjectProtocol?

    override init() {
        super.init()
        NotificationCenter.default.addObserver(
            self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    func isOutput(_ window: NSWindow) -> Bool { windows.values.contains { $0 === window } }

    func show(_ mode: Mode, model: AppModel) {
        if let existing = windows[mode] {
            place(existing, mode: mode)
            existing.orderFront(nil)
            return
        }
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 960, height: 540),
            styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.backgroundColor = .black
        window.delegate = self
        let content: AnyView = mode == .audience
            ? AnyView(AudienceScreen().environmentObject(model))
            : AnyView(StageScreen().environmentObject(model))
        window.contentView = NSHostingView(rootView: content)
        windows[mode] = window
        place(window, mode: mode)
        window.orderFront(nil)
        keepAwake()
        // Keep the keyboard on the operator window.
        NSApp.windows.first { $0.identifier?.rawValue.contains("main") == true && $0.isVisible }?.makeKeyAndOrderFront(nil)
    }

    func closeAll() {
        windows.values.forEach { $0.close() }
    }

    private func screenNumber(_ screen: NSScreen?) -> NSNumber? {
        screen?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber
    }

    private func place(_ window: NSWindow, mode: Mode) {
        let operatorWindow = NSApp.windows.first { !isOutput($0) && $0.isVisible && $0.canBecomeMain }
        let operatorScreen = screenNumber(operatorWindow?.screen ?? NSScreen.main)
        let spare = NSScreen.screens.filter { screenNumber($0) != operatorScreen }
        let target: NSScreen? = mode == .audience ? spare.first : (spare.count > 1 ? spare[1] : nil)
        window.title = mode == .stage ? "Stage Screen" : "Audience Screen"
        if let screen = target {
            window.styleMask = [.borderless]
            window.level = NSWindow.Level(rawValue: NSWindow.Level.mainMenu.rawValue + 1) // above the menu bar and Dock
            window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            window.hasShadow = false
            window.setFrame(screen.frame, display: true)
        } else if window.styleMask.contains(.borderless) || window.level != .normal || !window.isVisible {
            window.styleMask = [.titled, .closable, .miniaturizable, .resizable]
            window.level = .normal
            window.collectionBehavior = [.fullScreenPrimary]
            window.hasShadow = true
            window.setContentSize(NSSize(width: 960, height: 540))
            window.center()
        }
    }

    @objc private func screensChanged() {
        for (mode, window) in windows { place(window, mode: mode) }
    }

    /// Keeps the Mac and its displays awake while a screen is open.
    func keepAwake() {
        if windows.isEmpty, let activity = keepAwakeActivity {
            ProcessInfo.processInfo.endActivity(activity)
            keepAwakeActivity = nil
        } else if !windows.isEmpty, keepAwakeActivity == nil {
            keepAwakeActivity = ProcessInfo.processInfo.beginActivity(
                options: [.idleDisplaySleepDisabled, .idleSystemSleepDisabled, .userInitiated], reason: "Showing slides")
        }
    }

    nonisolated func windowWillClose(_ notification: Notification) {
        MainActor.assumeIsolated {
            guard let closing = notification.object as? NSWindow else { return }
            for (mode, window) in windows where window === closing {
                windows[mode] = nil
                DispatchQueue.main.async { closing.contentView = nil }
            }
            keepAwake()
        }
    }
}

/// Fills the window; the pointer hides when it stops moving.
struct AudienceScreen: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        let snapshot = model.run.snapshot
        SlideView(text: snapshot.slide?.text ?? "", look: model.look, background: model.backgroundImage, black: snapshot.black)
            .background(Color.black)
            .ignoresSafeArea()
            .onHover { inside in if inside { NSCursor.setHiddenUntilMouseMoves(true) } }
    }
}

struct StageScreen: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        StageView(snapshot: model.run.snapshot)
            .ignoresSafeArea()
    }
}
#endif
