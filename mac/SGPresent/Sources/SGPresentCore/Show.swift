import Foundation

/// How slides look on the audience screen.
public struct Look: Codable, Hashable, Sendable {
    public enum Position: String, Codable, CaseIterable, Sendable {
        case middle
        /// Lower third, for livestreams.
        case lower
    }

    public var font: String = "Helvetica Neue"
    /// 400 regular, 600 semibold, 700 bold, 800 heavy.
    public var weight: Int = 600
    /// Largest text size, in points on a 1920×1080 screen. Longer slides get smaller text.
    public var size: Double = 100
    public var color: String = "#ffffff"
    public var background: String = "#000000"
    /// File name of the background picture in the app's Backgrounds folder.
    public var image: String = ""
    /// How much to darken the picture (0–0.8).
    public var dim: Double = 0.35
    public var shadow: Bool = true
    public var uppercase: Bool = false
    public var position: Position = .middle

    public init() {}

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = Look()
        font = try c.decodeIfPresent(String.self, forKey: .font) ?? d.font
        weight = try c.decodeIfPresent(Int.self, forKey: .weight) ?? d.weight
        size = try c.decodeIfPresent(Double.self, forKey: .size) ?? d.size
        color = try c.decodeIfPresent(String.self, forKey: .color) ?? d.color
        background = try c.decodeIfPresent(String.self, forKey: .background) ?? d.background
        image = try c.decodeIfPresent(String.self, forKey: .image) ?? d.image
        dim = try c.decodeIfPresent(Double.self, forKey: .dim) ?? d.dim
        shadow = try c.decodeIfPresent(Bool.self, forKey: .shadow) ?? d.shadow
        uppercase = try c.decodeIfPresent(Bool.self, forKey: .uppercase) ?? d.uppercase
        position = try c.decodeIfPresent(Position.self, forKey: .position) ?? d.position
    }

    public static let fonts = ["Helvetica Neue", "Avenir Next", "Gill Sans", "Futura", "Verdana", "Georgia", "Palatino", "System"]
    public static let weights: [(Int, String)] = [(400, "Regular"), (600, "Semibold"), (700, "Bold"), (800, "Heavy")]
}

/// A place in the service: item `item` of the rundown, slide `slide` of that item.
public struct Position: Codable, Hashable, Sendable {
    public var item: Int
    public var slide: Int

    public init(item: Int, slide: Int) {
        self.item = item
        self.slide = slide
    }
}

/// What a remote (an iPhone or iPad, later) can ask the Mac to do.
public enum RemoteCommand: Codable, Hashable, Sendable {
    case next
    case previous
    case goTo(Position)
    case clear
    case toggleBlack
}

/// What is showing, for the audience and stage screens and (later) a remote.
public struct ShowSnapshot: Codable, Hashable, Sendable {
    public var itemTitle: String
    public var slide: ShowSlide?
    public var next: ShowSlide?
    public var black: Bool
    public var position: Position?

    public init(itemTitle: String = "", slide: ShowSlide? = nil, next: ShowSlide? = nil, black: Bool = false, position: Position? = nil) {
        self.itemTitle = itemTitle
        self.slide = slide
        self.next = next
        self.black = black
        self.position = position
    }
}

/// Running a service: what is live, and moving through the slides. No screens here, so the Mac
/// app and a future remote behave the same way.
public struct ShowRun: Sendable {
    public var rundown: [RundownEntry] = []
    public var live: Position?
    public var black = false

    public init(rundown: [RundownEntry] = []) {
        self.rundown = rundown
    }

    public var liveSlide: ShowSlide? {
        guard let live, rundown.indices.contains(live.item) else { return nil }
        let slides = rundown[live.item].slides
        return slides.indices.contains(live.slide) ? slides[live.slide] : nil
    }

    /// The next (step 1) or previous (step -1) slide, crossing into the next item that has slides.
    /// With nothing live, starts from `start` (the item the operator is looking at).
    public func position(after from: Position?, step: Int, start: Int = 0) -> Position? {
        var item = from?.item ?? max(0, start)
        var slide = from.map { $0.slide + step } ?? (step > 0 ? 0 : -1)
        for _ in 0..<10_000 {
            guard rundown.indices.contains(item) else { return nil }
            if slide >= 0 && slide < rundown[item].slides.count { return Position(item: item, slide: slide) }
            item += step
            guard rundown.indices.contains(item) else { return nil }
            slide = step > 0 ? 0 : rundown[item].slides.count - 1
        }
        return nil
    }

    public var nextSlide: ShowSlide? {
        guard let p = position(after: live, step: 1) else { return nil }
        return rundown[p.item].slides[p.slide]
    }

    public mutating func goLive(_ position: Position) {
        guard rundown.indices.contains(position.item), rundown[position.item].slides.indices.contains(position.slide) else { return }
        live = position
        black = false
    }

    /// Returns false when there is nowhere to go.
    @discardableResult
    public mutating func step(_ direction: Int, start: Int = 0) -> Bool {
        guard let p = position(after: live, step: direction, start: start) else { return false }
        goLive(p)
        return true
    }

    /// New rundown (after a sync or a library change): the live item stays live if it is still there.
    public mutating func replaceRundown(_ new: [RundownEntry]) {
        if let live, rundown.indices.contains(live.item) {
            let id = rundown[live.item].id
            if let index = new.firstIndex(where: { $0.id == id }), live.slide < new[index].slides.count {
                self.live = Position(item: index, slide: live.slide)
            } else {
                self.live = nil
            }
        } else {
            live = nil
        }
        rundown = new
    }

    public var snapshot: ShowSnapshot {
        ShowSnapshot(
            itemTitle: live.flatMap { rundown.indices.contains($0.item) ? rundown[$0.item].title : nil } ?? "",
            slide: liveSlide, next: nextSlide, black: black, position: live)
    }

    public mutating func apply(_ command: RemoteCommand, start: Int = 0) {
        switch command {
        case .next: step(1, start: start)
        case .previous: step(-1, start: start)
        case .goTo(let p): goLive(p)
        case .clear: live = nil
        case .toggleBlack: black.toggle()
        }
    }
}
