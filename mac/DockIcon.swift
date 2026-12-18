import AppKit
import WebKit

/// Draws the Dock icon in the planner's current church-year color.
/// The planner posts {light, accent, deep, mark} hex colors to `weeklightAccent`
/// whenever the season or the person's color choice changes. The last colors are
/// remembered so the next launch shows the right icon straight away.
final class DockIcon: NSObject, WKScriptMessageHandler {
    static let shared = DockIcon()
    private let defaultsKey = "WeeklightDockIconColors"

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let colors = message.body as? [String: String] else { return }
        if UserDefaults.standard.dictionary(forKey: defaultsKey) as? [String: String] != colors {
            UserDefaults.standard.set(colors, forKey: defaultsKey)
        }
        apply(colors)
    }

    func restore() {
        if let colors = UserDefaults.standard.dictionary(forKey: defaultsKey) as? [String: String] { apply(colors) }
    }

    private func apply(_ d: [String: String]) {
        guard let light = Self.color(d["light"]), let accent = Self.color(d["accent"]),
              let deep = Self.color(d["deep"]), let markColor = Self.color(d["mark"]),
              let mask = Bundle.main.image(forResource: "logo-mark") else { return }
        let image = NSImage(size: NSSize(width: 1024, height: 1024), flipped: false) { rect in
            // Standard macOS icon grid: an 824pt tile centred in 1024.
            let tile = rect.insetBy(dx: 100, dy: 100)
            let path = NSBezierPath(roundedRect: tile, xRadius: 185, yRadius: 185)
            NSGraphicsContext.current?.saveGraphicsState()
            let shadow = NSShadow()
            shadow.shadowColor = NSColor.black.withAlphaComponent(0.3)
            shadow.shadowBlurRadius = 24
            shadow.shadowOffset = NSSize(width: 0, height: -12)
            shadow.set()
            deep.setFill()
            path.fill()
            NSGraphicsContext.current?.restoreGraphicsState()
            NSGradient(colors: [light, accent, deep], atLocations: [0, 0.45, 1], colorSpace: .sRGB)?
                .draw(in: path, angle: -45)
            let markRect = tile.insetBy(dx: tile.width * 0.1, dy: tile.height * 0.1)
            let tinted = NSImage(size: markRect.size, flipped: false) { r in
                mask.draw(in: r)
                markColor.set()
                r.fill(using: .sourceAtop)
                return true
            }
            tinted.draw(in: markRect)
            return true
        }
        NSApp.applicationIconImage = image
    }

    private static func color(_ hex: String?) -> NSColor? {
        guard var s = hex?.trimmingCharacters(in: .whitespaces), s.hasPrefix("#"), s.count == 7 else { return nil }
        s.removeFirst()
        guard let v = UInt32(s, radix: 16) else { return nil }
        return NSColor(srgbRed: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255,
                       blue: CGFloat(v & 0xff) / 255, alpha: 1)
    }
}
