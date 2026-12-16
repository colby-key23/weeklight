#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI

// Draws one slide. The same view draws thumbnails, the operator's preview and the audience screen,
// so what the operator sees is what the room sees. Slides are laid out at 1920×1080 and scaled.

enum Canvas {
    static let width: CGFloat = 1920
    static let height: CGFloat = 1080

    /// Where the text goes.
    static func box(_ position: Look.Position) -> CGSize {
        position == .lower ? CGSize(width: 1760, height: 330) : CGSize(width: 1680, height: 900)
    }
}

enum SlideFont {
    static func nsFont(_ look: Look, size: CGFloat) -> NSFont {
        let weight: NSFont.Weight
        let managerWeight: Int
        switch look.weight {
        case ..<500: (weight, managerWeight) = (.regular, 5)
        case ..<650: (weight, managerWeight) = (.semibold, 8)
        case ..<750: (weight, managerWeight) = (.bold, 9)
        default: (weight, managerWeight) = (.heavy, 11)
        }
        if look.font == "System" { return .systemFont(ofSize: size, weight: weight) }
        return NSFontManager.shared.font(withFamily: look.font, traits: [], weight: managerWeight, size: size)
            ?? NSFont(name: look.font, size: size)
            ?? .systemFont(ofSize: size, weight: weight)
    }

    private static var cache: [String: CGFloat] = [:]

    /// The largest size (up to look.size) at which the text fits the box.
    static func fittedSize(_ text: String, _ look: Look) -> CGFloat {
        let key = "\(look.font)|\(look.weight)|\(look.size)|\(look.position.rawValue)|\(text)"
        if let cached = cache[key] { return cached }
        let box = Canvas.box(look.position)
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        func fits(_ size: CGFloat) -> Bool {
            let font = nsFont(look, size: size)
            let attributes: [NSAttributedString.Key: Any] = [.font: font, .paragraphStyle: paragraph]
            // No single word may be wider than the box.
            for word in text.split(whereSeparator: { $0 == " " || $0 == "\n" }) {
                if (String(word) as NSString).size(withAttributes: attributes).width > box.width { return false }
            }
            let rect = (text as NSString).boundingRect(
                with: CGSize(width: box.width, height: .greatestFiniteMagnitude),
                options: [.usesLineFragmentOrigin, .usesFontLeading], attributes: attributes)
            return ceil(rect.height) <= box.height
        }
        var result = CGFloat(look.size)
        if !fits(result) {
            var lo: CGFloat = 20
            var hi = result
            while hi - lo > 1 {
                let mid = floor((lo + hi) / 2)
                if fits(mid) { lo = mid } else { hi = mid }
            }
            result = lo
        }
        if cache.count > 5000 { cache.removeAll() }
        cache[key] = result
        return result
    }
}

extension Color {
    init(hex: String) {
        var value: UInt64 = 0
        Scanner(string: hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))).scanHexInt64(&value)
        self.init(
            .sRGB, red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255)
    }

    var hex: String {
        guard let c = NSColor(self).usingColorSpace(.sRGB) else { return "#000000" }
        return String(format: "#%02x%02x%02x", Int(round(c.redComponent * 255)), Int(round(c.greenComponent * 255)), Int(round(c.blueComponent * 255)))
    }
}

/// One slide, scaled to fit the space it is given (16:9, centered).
struct SlideView: View {
    var text: String
    var look: Look
    var background: NSImage?
    var black = false

    var body: some View {
        GeometryReader { geo in
            let scale = min(geo.size.width / Canvas.width, geo.size.height / Canvas.height)
            canvas
                .frame(width: Canvas.width, height: Canvas.height)
                .scaleEffect(scale)
                .frame(width: geo.size.width, height: geo.size.height)
        }
        .clipped()
    }

    private var shownText: String { look.uppercase ? text.uppercased() : text }

    private var canvas: some View {
        let box = Canvas.box(look.position)
        let size = SlideFont.fittedSize(shownText, look)
        return ZStack {
            Color(hex: look.background)
            if let background {
                Image(nsImage: background)
                    .resizable()
                    .scaledToFill()
                    .frame(width: Canvas.width, height: Canvas.height)
                    .clipped()
                Color.black.opacity(look.dim)
            }
            if !shownText.isEmpty {
                Text(shownText)
                    .font(Font(SlideFont.nsFont(look, size: size) as CTFont))
                    .foregroundColor(Color(hex: look.color))
                    .multilineTextAlignment(.center)
                    .lineSpacing(0)
                    .minimumScaleFactor(0.5)
                    .shadow(color: .black.opacity(look.shadow ? 0.75 : 0), radius: look.shadow ? 9 : 0, x: 0, y: 4)
                    .frame(width: box.width, height: box.height, alignment: look.position == .lower ? .bottom : .center)
                    .frame(maxHeight: .infinity, alignment: look.position == .lower ? .bottom : .center)
                    .padding(.bottom, look.position == .lower ? 70 : 0)
            }
            if black { Color.black }
        }
    }
}

/// A slide in a grid: the picture and a label with its number and group.
struct SlideThumbnail: View {
    var slide: ShowSlide
    var index: Int
    var look: Look
    var background: NSImage?
    var live = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SlideView(text: slide.text, look: look, background: background)
                .aspectRatio(16 / 9, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 4))
                .overlay(RoundedRectangle(cornerRadius: 4).stroke(live ? Color.red : Color.secondary.opacity(0.3), lineWidth: live ? 3 : 1))
            HStack(spacing: 5) {
                RoundedRectangle(cornerRadius: 2)
                    .fill(slide.color.isEmpty ? Color.secondary.opacity(0.4) : Color(hex: slide.color))
                    .frame(width: 4, height: 12)
                Text(slide.group.isEmpty ? "\(index + 1)" : "\(index + 1) · \(slide.group)")
                    .font(.caption)
                    .foregroundStyle(live ? Color.red : Color.secondary)
                    .lineLimit(1)
            }
        }
        .contentShape(Rectangle())
    }
}

/// The stage (confidence) screen: the clock, what's on screen now, what's next, and the notes.
struct StageView: View {
    var snapshot: ShowSnapshot

    var body: some View {
        GeometryReader { geo in
            let unit = geo.size.height / 1080
            VStack(alignment: .leading, spacing: 18 * unit) {
                HStack {
                    Text(snapshot.itemTitle).font(.system(size: 40 * unit, weight: .semibold)).foregroundColor(.gray)
                    Spacer()
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text(context.date.formatted(date: .omitted, time: .shortened))
                            .font(.system(size: 64 * unit, weight: .bold).monospacedDigit())
                            .foregroundColor(.white)
                    }
                }
                Text(snapshot.slide.map { $0.group.isEmpty ? "Now" : $0.group } ?? "Now")
                    .font(.system(size: 34 * unit, weight: .semibold))
                    .foregroundColor(.green)
                Text(snapshot.black ? "(black)" : snapshot.slide?.text ?? "")
                    .font(.system(size: 96 * unit, weight: .bold))
                    .foregroundColor(.white)
                    .minimumScaleFactor(0.3)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                Divider().background(Color.gray)
                Text(nextText)
                    .font(.system(size: 60 * unit, weight: .semibold))
                    .foregroundColor(Color(white: 0.6))
                    .minimumScaleFactor(0.3)
                    .frame(maxWidth: .infinity, maxHeight: geo.size.height * 0.25, alignment: .topLeading)
                if let notes = snapshot.slide?.notes, !notes.isEmpty {
                    Text(notes)
                        .font(.system(size: 44 * unit, weight: .medium))
                        .foregroundColor(.yellow)
                        .minimumScaleFactor(0.4)
                        .lineLimit(3)
                }
            }
            .padding(40 * unit)
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
        }
        .background(Color.black)
    }

    private var nextText: String {
        guard let next = snapshot.next else { return "" }
        return (next.first && !next.group.isEmpty ? "[\(next.group)]  " : "") + next.text
    }
}
#endif
