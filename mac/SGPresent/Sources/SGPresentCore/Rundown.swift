import Foundation

// Planning Center data, as the Weeklight connection service returns it, and the rundown the
// operator runs: each plan item with the slides it will show.

public struct PlanSummary: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var serviceTypeId: String
    public var serviceType: String
    public var title: String
    public var dates: String?
    public var date: String?
    public var seriesTitle: String?
    public var url: String?

    public init(id: String, serviceTypeId: String, serviceType: String, title: String, dates: String? = nil, date: String? = nil) {
        self.id = id
        self.serviceTypeId = serviceTypeId
        self.serviceType = serviceType
        self.title = title
        self.dates = dates
        self.date = date
    }

    /// "12345:67890": service type and plan together.
    public var key: String { "\(serviceTypeId):\(id)" }

    public var day: Date? { date.flatMap(PlanSummary.parseDate) }

    static func parseDate(_ text: String) -> Date? {
        let full = ISO8601DateFormatter()
        full.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = full.date(from: text) { return d }
        full.formatOptions = [.withInternetDateTime]
        return full.date(from: text)
    }
}

public struct UpcomingPlans: Codable, Sendable {
    public var plans: [PlanSummary]
}

public struct PlanSong: Codable, Hashable, Sendable {
    public var id: String?
    public var title: String?
    public var author: String?
    public var copyright: String?
    public var ccli: String?

    public init(id: String? = nil, title: String? = nil, author: String? = nil, copyright: String? = nil, ccli: String? = nil) {
        self.id = id
        self.title = title
        self.author = author
        self.copyright = copyright
        self.ccli = ccli
    }
}

public struct PlanArrangement: Codable, Hashable, Sendable {
    public var id: String?
    public var name: String?
    public var lyrics: String?
    public var sequence: [String]?

    public init(id: String? = nil, name: String? = nil, lyrics: String? = nil, sequence: [String]? = nil) {
        self.id = id
        self.name = name
        self.lyrics = lyrics
        self.sequence = sequence
    }
}

public struct PlanItem: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    /// "song", "header", "item" or "media".
    public var type: String
    public var title: String?
    public var description: String?
    public var keyName: String?
    public var servicePosition: String?
    public var customSequence: [String]?
    public var song: PlanSong?
    public var arrangement: PlanArrangement?

    public init(
        id: String, type: String, title: String? = nil, description: String? = nil, keyName: String? = nil,
        customSequence: [String]? = nil, song: PlanSong? = nil, arrangement: PlanArrangement? = nil
    ) {
        self.id = id
        self.type = type
        self.title = title
        self.description = description
        self.keyName = keyName
        self.customSequence = customSequence
        self.song = song
        self.arrangement = arrangement
    }
}

public struct PlanDetail: Codable, Hashable, Sendable {
    public var plan: PlanSummary
    public var items: [PlanItem]
    public var syncedAt: String?

    public init(plan: PlanSummary, items: [PlanItem], syncedAt: String? = nil) {
        self.plan = plan
        self.items = items
        self.syncedAt = syncedAt
    }

    public var syncedDate: Date? { syncedAt.flatMap(PlanSummary.parseDate) }
}

// MARK: - Rundown

public struct RundownEntry: Codable, Hashable, Identifiable, Sendable {
    public enum Kind: String, Codable, Sendable { case header, song, item }
    /// Where the slides come from.
    public enum Source: String, Codable, Sendable {
        /// A song or presentation in the library.
        case library
        /// Lyrics typed into Planning Center.
        case pco
        /// The item's description in Planning Center.
        case description
        /// A song with no lyrics anywhere.
        case missing
        /// No slides.
        case none
    }

    public var id: String
    /// What the operator's choice for this item is remembered by, week to week.
    public var key: String
    public var title: String
    public var kind: Kind
    public var source: Source?
    public var songId: String?
    /// The operator chose the library song by hand.
    public var linked: Bool
    /// A song made from Planning Center lyrics (not in the library yet).
    public var pcoSong: Song?
    public var description: String
    public var keyName: String
    public var slides: [ShowSlide]

    public enum Status: String, Sendable { case ready, pco, missing, empty, header }

    public var status: Status {
        if kind == .header { return .header }
        if !slides.isEmpty { return source == .pco ? .pco : .ready }
        return kind == .song ? .missing : .empty
    }
}

/// The operator's choice for an item: a library song's id, or one of these.
public enum LinkChoice {
    public static let description = "#description"
    public static let none = "#none"
}

public enum Rundown {
    public static func linkKey(_ item: PlanItem) -> String {
        if item.type == "song", let id = item.song?.id, !id.isEmpty { return "song:\(id)" }
        return "item:\(SongText.titleKey(item.title ?? ""))"
    }

    /// One service plan → the rundown the operator runs.
    /// links: the operator's choices ([linkKey: songId, "#description" or "#none"]); they stick week to week.
    public static func build(_ detail: PlanDetail, library: [Song], links: [String: String] = [:]) -> [RundownEntry] {
        let byId = Dictionary(library.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return detail.items.map { item in
            let title = (item.title ?? "").isEmpty ? "Untitled" : item.title!
            var entry = RundownEntry(
                id: item.id, key: linkKey(item), title: title, kind: .item, source: nil, songId: nil, linked: false,
                pcoSong: nil, description: item.description ?? "", keyName: item.keyName ?? "", slides: [])
            if item.type == "header" {
                entry.kind = .header
                return entry
            }
            let isSong = item.type == "song"
            entry.kind = isSong ? .song : .item
            let link = links[entry.key]
            let custom = item.customSequence ?? []
            let order = custom.isEmpty ? (item.arrangement?.sequence ?? []) : custom

            if link == LinkChoice.description {
                entry.source = .description
                entry.slides = descriptionSlides(item.description ?? "")
                entry.kind = .item
                return entry
            }
            if let link, link != LinkChoice.none, let song = byId[link] {
                entry.source = .library
                entry.songId = song.id
                entry.linked = true
                entry.slides = SongText.slides(of: song, order: order)
                return entry
            }
            if isSong && link != LinkChoice.none {
                let songTitle = (item.song?.title ?? "").isEmpty ? title : item.song!.title!
                if let song = SongText.findSong(in: library, ccli: item.song?.ccli ?? "", title: songTitle) {
                    entry.source = .library
                    entry.songId = song.id
                    entry.slides = SongText.slides(of: song, order: order)
                    return entry
                }
                if let lyrics = item.arrangement?.lyrics, !lyrics.trimmed.isEmpty {
                    let song = SongText.lyricsToSong(
                        title: songTitle, lyrics: lyrics, author: item.song?.author ?? "", copyright: item.song?.copyright ?? "",
                        ccli: item.song?.ccli ?? "")
                    entry.source = .pco
                    entry.pcoSong = song
                    entry.slides = SongText.slides(of: song, order: order)
                    return entry
                }
                entry.source = .missing
                return entry
            }
            entry.source = RundownEntry.Source.none
            return entry
        }
    }

    /// An item's description, one slide per paragraph.
    static func descriptionSlides(_ description: String) -> [ShowSlide] {
        let text = description.normalizedNewlines as NSString
        let parts = Pattern.regex(#"\n\s*\n"#).stringByReplacingMatches(
            in: text as String, range: NSRange(location: 0, length: text.length), withTemplate: "\u{0}")
        return parts.components(separatedBy: "\u{0}").map { $0.trimmed }.filter { !$0.isEmpty }.map { ShowSlide(text: $0) }
    }
}
