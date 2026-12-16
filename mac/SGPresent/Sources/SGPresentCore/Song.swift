import Foundation

/// One slide of a song: its lyrics and a note only the operator sees.
public struct Slide: Codable, Hashable, Sendable {
    public var text: String
    public var notes: String

    public init(text: String, notes: String = "") {
        self.text = text
        self.notes = notes
    }
}

/// A named run of slides, such as "Verse 1" or "Chorus". Color is "#rrggbb" or empty.
public struct SlideGroup: Codable, Hashable, Sendable {
    public var name: String
    public var color: String
    public var slides: [Slide]

    public init(name: String, color: String = "", slides: [Slide]) {
        self.name = name
        self.color = color
        self.slides = slides
    }
}

/// An order of groups, such as "Verse 1, Chorus, Verse 2, Chorus". The first one is the default.
public struct Arrangement: Codable, Hashable, Sendable {
    public var name: String
    public var order: [String]

    public init(name: String, order: [String]) {
        self.name = name
        self.order = order
    }
}

public struct Song: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var author: String
    public var copyright: String
    public var ccli: String
    public var notes: String
    /// Where it came from: "ProPresenter 7", "Planning Center", "Typed in"…
    public var source: String
    public var groups: [SlideGroup]
    public var arrangements: [Arrangement]
    public var updatedAt: Date

    public init(
        id: String = UUID().uuidString, title: String, author: String = "", copyright: String = "", ccli: String = "",
        notes: String = "", source: String = "", groups: [SlideGroup] = [], arrangements: [Arrangement] = [],
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.title = title
        self.author = author
        self.copyright = copyright
        self.ccli = ccli
        self.notes = notes
        self.source = source
        self.groups = groups
        self.arrangements = arrangements
        self.updatedAt = updatedAt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? "Untitled"
        author = try c.decodeIfPresent(String.self, forKey: .author) ?? ""
        copyright = try c.decodeIfPresent(String.self, forKey: .copyright) ?? ""
        ccli = try c.decodeIfPresent(String.self, forKey: .ccli) ?? ""
        notes = try c.decodeIfPresent(String.self, forKey: .notes) ?? ""
        source = try c.decodeIfPresent(String.self, forKey: .source) ?? ""
        groups = try c.decodeIfPresent([SlideGroup].self, forKey: .groups) ?? []
        arrangements = try c.decodeIfPresent([Arrangement].self, forKey: .arrangements) ?? []
        updatedAt = try c.decodeIfPresent(Date.self, forKey: .updatedAt) ?? Date()
    }

    /// A short line for lists: "Ed Cash · CCLI 7117726".
    public var subtitle: String {
        [author, ccli.isEmpty ? "" : "CCLI \(ccli)"].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

/// A slide in the order it is shown, with the group it belongs to.
public struct ShowSlide: Codable, Hashable, Sendable {
    public var group: String
    public var color: String
    public var text: String
    public var notes: String
    /// The first slide of its group (the stage screen labels it).
    public var first: Bool

    public init(group: String = "", color: String = "", text: String, notes: String = "", first: Bool = false) {
        self.group = group
        self.color = color
        self.text = text
        self.notes = notes
        self.first = first
    }
}
