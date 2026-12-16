import Foundation

/// Everything SG Present keeps on this computer, in one folder
/// (on a Mac: ~/Library/Application Support/SG Present):
///
///   Songs/<id>.txt      one song per file, in the readable song text format
///   Songs/index.json    ids, where each song came from and when it changed
///   settings.json       the look, the chosen plan and the operator's choices for plan items
///   plan.json           the last plan synced from Planning Center, for when the internet drops
///   Backgrounds/        background pictures
public final class LibraryStore {
    public let folder: URL
    var songsFolder: URL { folder.appendingPathComponent("Songs", isDirectory: true) }
    public var backgroundsFolder: URL { folder.appendingPathComponent("Backgrounds", isDirectory: true) }
    var indexFile: URL { songsFolder.appendingPathComponent("index.json") }
    var settingsFile: URL { folder.appendingPathComponent("settings.json") }
    var planFile: URL { folder.appendingPathComponent("plan.json") }

    public struct Settings: Codable, Sendable {
        public var look = Look()
        public var planKey = ""
        public var links: [String: String] = [:]
        public var serviceAddress = ""

        public init() {}

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            look = try c.decodeIfPresent(Look.self, forKey: .look) ?? Look()
            planKey = try c.decodeIfPresent(String.self, forKey: .planKey) ?? ""
            links = try c.decodeIfPresent([String: String].self, forKey: .links) ?? [:]
            serviceAddress = try c.decodeIfPresent(String.self, forKey: .serviceAddress) ?? ""
        }
    }

    struct IndexEntry: Codable {
        var source: String
        var updatedAt: Date
    }

    public init(folder: URL) throws {
        self.folder = folder
        let fm = FileManager.default
        for dir in [folder, songsFolder, backgroundsFolder] {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        }
    }

    /// The standard place on this computer.
    public static func standardFolder() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        return base.appendingPathComponent("SG Present", isDirectory: true)
    }

    static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        e.dateEncodingStrategy = .iso8601
        return e
    }()

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }()

    static func safeId(_ id: String) -> String {
        let cleaned = String(id.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_" })
        return cleaned.isEmpty ? UUID().uuidString : String(cleaned.prefix(80))
    }

    // MARK: Songs

    public func loadSongs() -> [Song] {
        let fm = FileManager.default
        let index = (try? Data(contentsOf: indexFile)).flatMap { try? Self.decoder.decode([String: IndexEntry].self, from: $0) } ?? [:]
        let files = (try? fm.contentsOfDirectory(at: songsFolder, includingPropertiesForKeys: nil)) ?? []
        var songs: [Song] = []
        for file in files where file.pathExtension.lowercased() == "txt" {
            guard let data = try? Data(contentsOf: file) else { continue }
            let id = file.deletingPathExtension().lastPathComponent
            var song = SongText.parse(String(decoding: data, as: UTF8.self), fallbackTitle: id, id: id)
            if let entry = index[id] {
                if song.source.isEmpty { song.source = entry.source }
                song.updatedAt = entry.updatedAt
            }
            songs.append(song)
        }
        return songs.sorted { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
    }

    public func save(_ songs: [Song]) throws {
        var index = (try? Data(contentsOf: indexFile)).flatMap { try? Self.decoder.decode([String: IndexEntry].self, from: $0) } ?? [:]
        for song in songs {
            let id = Self.safeId(song.id)
            try Data(SongText.format(song).utf8).write(to: songsFolder.appendingPathComponent("\(id).txt"), options: .atomic)
            index[id] = IndexEntry(source: song.source, updatedAt: song.updatedAt)
        }
        try Self.encoder.encode(index).write(to: indexFile, options: .atomic)
    }

    public func delete(songId: String) throws {
        let id = Self.safeId(songId)
        try? FileManager.default.removeItem(at: songsFolder.appendingPathComponent("\(id).txt"))
        var index = (try? Data(contentsOf: indexFile)).flatMap { try? Self.decoder.decode([String: IndexEntry].self, from: $0) } ?? [:]
        index[id] = nil
        try Self.encoder.encode(index).write(to: indexFile, options: .atomic)
    }

    // MARK: Settings and the cached plan

    public func loadSettings() -> Settings {
        (try? Data(contentsOf: settingsFile)).flatMap { try? Self.decoder.decode(Settings.self, from: $0) } ?? Settings()
    }

    public func save(_ settings: Settings) throws {
        try Self.encoder.encode(settings).write(to: settingsFile, options: .atomic)
    }

    public func loadPlan() -> PlanDetail? {
        (try? Data(contentsOf: planFile)).flatMap { try? Self.decoder.decode(PlanDetail.self, from: $0) }
    }

    public func save(_ plan: PlanDetail) throws {
        try Self.encoder.encode(plan).write(to: planFile, options: .atomic)
    }

    // MARK: Export

    static func fileName(_ title: String) -> String {
        let cleaned = Pattern.replace(#"[\\/:*?"<>|\x{0}-\x{1f}]"#, in: title, with: "-").trimmed
        return cleaned.isEmpty ? "Untitled" : String(cleaned.prefix(120))
    }

    /// Every song as a .txt file, in a zip.
    public static func exportZip(_ songs: [Song]) -> [UInt8] {
        var used = Set<String>()
        let entries = songs.map { song -> ZipEntry in
            let base = fileName(song.title)
            var name = base
            var n = 2
            while used.contains(name.lowercased()) {
                name = "\(base) (\(n))"
                n += 1
            }
            used.insert(name.lowercased())
            return ZipEntry(name: "SG Present Songs/\(name).txt", data: Array(SongText.format(song).utf8))
        }
        return Zip.write(entries)
    }

    public static func exportFileName(_ song: Song) -> String { "\(fileName(song.title)).txt" }
}

// MARK: - Importing files

public struct ImportResult: Sendable {
    /// Songs to save: new ones, and library songs updated in place (same CCLI number or title).
    public var songs: [Song] = []
    public var updated = 0
    public var problems: [ImportProblem] = []
    public var notes: [String] = []
}

public enum Importer {
    /// ProPresenter files, song .txt files, and zips of either.
    public static func importFiles(_ files: [(name: String, bytes: [UInt8])], into library: [Song]) -> ImportResult {
        var converted: [ConvertedSong] = []
        var result = ImportResult()
        for file in files {
            if file.name.lowercased().hasSuffix(".txt") {
                converted.append(textSong(file.name, file.bytes))
            } else if Zip.isZip(file.bytes), let texts = try? Zip.read(file.bytes, wanted: { name in
                let base = name.split(separator: "/").last.map(String.init) ?? name
                return name.lowercased().hasSuffix(".txt") && !base.hasPrefix("._")
            }), !texts.isEmpty {
                // A zip of song text files (for example from Export all).
                converted += texts.map { textSong($0.name, $0.data) }
                let pro = ProPresenter.convert(fileName: file.name, bytes: file.bytes)
                converted += pro.songs
            } else {
                let pro = ProPresenter.convert(fileName: file.name, bytes: file.bytes)
                converted += pro.songs
                result.problems += pro.errors
            }
        }
        for item in converted {
            if item.song.groups.isEmpty {
                result.problems.append(ImportProblem(file: item.file, error: "No text slides found."))
                continue
            }
            let match = SongText.findSong(in: result.songs + library, ccli: item.song.ccli, title: item.song.title)
            if match != nil { result.updated += 1 }
            if !item.warnings.isEmpty { result.notes.append("\(item.song.title): \(item.warnings.joined(separator: " "))") }
            var song = item.song
            song.id = match?.id ?? UUID().uuidString
            song.updatedAt = Date()
            if let at = result.songs.firstIndex(where: { $0.id == song.id }) {
                result.songs[at] = song
            } else {
                result.songs.append(song)
            }
        }
        return result
    }

    static func textSong(_ name: String, _ bytes: [UInt8]) -> ConvertedSong {
        let base = (name.split(separator: "/").last.map(String.init) ?? name)
        let title = Pattern.replace(#"\.txt$"#, in: base, with: "", .caseInsensitive)
        var song = SongText.parse(String(decoding: bytes, as: UTF8.self), fallbackTitle: title)
        if song.source.isEmpty { song.source = "Song text file" }
        return ConvertedSong(file: base, song: song, warnings: [])
    }
}
