import Foundation

// Songs as plain, readable text. A song file looks like this. A blank line starts a new slide;
// [Name] starts a group (optionally followed by a color).
//
//   Title: Amazing Grace
//   Author: John Newton
//   CCLI: 22025
//   Copyright: Public Domain
//   Order: Verse 1, Verse 2, Chorus, Verse 2
//   Order (Short): Verse 1, Chorus
//
//   [Verse 1] #4285f5
//   Amazing grace how sweet the sound
//   That saved a wretch like me
//
//   I once was lost but now am found
//   Was blind but now I see
//   // a line starting with // is a note only the operator sees
//
// (blank) on its own makes an empty slide.
public enum SongText {
    static let blank = "(blank)"
    static let headerKeys: Set<String> = ["title", "author", "ccli", "copyright", "notes", "order", "source"]

    public static func parse(_ text: String, fallbackTitle: String = "Untitled", id: String = UUID().uuidString) -> Song {
        var body = text.normalizedNewlines
        if body.hasPrefix("\u{FEFF}") { body.removeFirst() }
        let lines = body.components(separatedBy: "\n")
        var song = Song(id: id, title: "")
        var i = 0
        while i < lines.count {
            let line = lines[i].trimmed
            if line.isEmpty {
                i += 1
                continue
            }
            guard let m = Pattern.wholeMatch(#"([A-Za-z]+)(?:\s*\(([^)]*)\))?\s*:\s*(.*)"#, line),
                let key = m[1]?.lowercased(), headerKeys.contains(key)
            else { break }
            let value = (m[3] ?? "").trimmed
            switch key {
            case "order":
                let order = value.split(separator: ",").map { String($0).trimmed }.filter { !$0.isEmpty }
                if !order.isEmpty {
                    let name = (m[2] ?? "").trimmed
                    song.arrangements.append(Arrangement(name: name.isEmpty ? "Default" : name, order: order))
                }
            case "title": song.title = value
            case "author": song.author = value
            case "ccli": song.ccli = value
            case "copyright": song.copyright = value
            case "notes": song.notes = value
            case "source": song.source = value
            default: break
            }
            i += 1
        }

        var group: SlideGroup?
        var slideLines: [String]?
        var slideNotes: [String] = []
        var slideBlank = false
        func endGroup() {
            if let g = group { song.groups.append(g) }
            group = nil
        }
        func endSlide() {
            if let lines = slideLines, !lines.isEmpty || slideBlank {
                if group == nil { group = SlideGroup(name: "Slides", slides: []) }
                group!.slides.append(Slide(text: lines.joined(separator: "\n"), notes: slideNotes.joined(separator: "\n")))
            }
            slideLines = nil
            slideNotes = []
            slideBlank = false
        }
        while i < lines.count {
            let raw = lines[i].trimmingTrailingWhitespace
            let trimmed = raw.trimmed
            i += 1
            if let g = Pattern.wholeMatch(#"\[([^\]]+)\](?:\s+(#[0-9a-f]{6}))?"#, trimmed, .caseInsensitive) {
                endSlide()
                endGroup()
                group = SlideGroup(name: (g[1] ?? "").trimmed, color: g[2] ?? "", slides: [])
            } else if trimmed.isEmpty {
                endSlide()
            } else {
                if slideLines == nil { slideLines = [] }
                if trimmed.hasPrefix("//") {
                    var note = String(trimmed.dropFirst(2))
                    if note.hasPrefix(" ") { note.removeFirst() }
                    slideNotes.append(note)
                } else if trimmed.lowercased() == blank {
                    slideBlank = true
                } else {
                    slideLines!.append(raw.trimmingLeadingWhitespace)
                }
            }
        }
        endSlide()
        endGroup()
        song.groups = song.groups.filter { !$0.slides.isEmpty }
        if song.title.isEmpty { song.title = fallbackTitle }
        return song
    }

    public static func format(_ song: Song) -> String {
        var out = ["Title: \(song.title.isEmpty ? "Untitled" : song.title)"]
        if !song.author.isEmpty { out.append("Author: \(song.author)") }
        if !song.ccli.isEmpty { out.append("CCLI: \(song.ccli)") }
        if !song.copyright.isEmpty { out.append("Copyright: \(song.copyright)") }
        if !song.notes.isEmpty { out.append("Notes: \(Pattern.replace(#"\s*\n\s*"#, in: song.notes, with: " "))") }
        for (index, a) in song.arrangements.enumerated() {
            let label = index == 0 && a.name.lowercased() == "default" ? "" : " (\(a.name))"
            out.append("Order\(label): \(a.order.joined(separator: ", "))")
        }
        for group in song.groups {
            out.append("")
            out.append("[\(group.name)]\(group.color.isEmpty ? "" : " " + group.color)")
            for (index, slide) in group.slides.enumerated() {
                if index > 0 { out.append("") }
                let text = Pattern.replace(#"\n{2,}"#, in: slide.text, with: "\n")
                out.append(text.trimmed.isEmpty ? blank : text)
                for note in slide.notes.components(separatedBy: "\n") where !note.trimmed.isEmpty {
                    out.append("// \(note.trimmed)")
                }
            }
        }
        return out.joined(separator: "\n") + "\n"
    }

    // MARK: - Group names

    static let abbreviations: [String: String] = [
        "v": "verse", "c": "chorus", "ch": "chorus", "pc": "prechorus", "pre": "prechorus", "b": "bridge", "br": "bridge",
        "t": "tag", "i": "intro", "o": "outro", "e": "ending", "end": "ending", "inst": "instrumental", "int": "interlude",
        "r": "refrain",
    ]

    /// "V1", "Verse", "verse 1" and "VERSE 1:" all name the same group.
    public static func groupKey(_ name: String) -> String {
        var key = Pattern.replace(#"\(\d+\)$"#, in: name.lowercased(), with: "")
        key = Pattern.replace("[^a-z0-9]", in: key, with: "")
        if let m = Pattern.wholeMatch("([a-z]+?)(\\d*)", key), let word = m[1], let full = abbreviations[word] {
            key = full + (m[2] ?? "")
        }
        return key
    }

    static func findGroup(_ song: Song, _ name: String) -> SlideGroup? {
        let key = groupKey(name)
        let withoutOne = key.hasSuffix("1") ? String(key.dropLast()) : key
        return song.groups.first { groupKey($0.name) == key }
            ?? song.groups.first { groupKey($0.name) == withoutOne }
            ?? song.groups.first { let k = groupKey($0.name); return (k.hasSuffix("1") ? String(k.dropLast()) : k) == key }
    }

    /// The slides of a song in the order they are sung. `order` (names from Planning Center) is
    /// used only if every name matches a group; otherwise the song's own first arrangement.
    public static func slides(of song: Song, order: [String] = []) -> [ShowSlide] {
        var groups: [SlideGroup]?
        if !order.isEmpty {
            let found = order.map { findGroup(song, $0) }
            if found.allSatisfy({ $0 != nil }) { groups = found.compactMap { $0 } }
        }
        if groups == nil, let first = song.arrangements.first {
            groups = first.order.compactMap { findGroup(song, $0) }
        }
        if groups == nil || groups!.isEmpty { groups = song.groups }
        var out: [ShowSlide] = []
        for group in groups! {
            for (index, slide) in group.slides.enumerated() {
                out.append(ShowSlide(group: group.name, color: group.color, text: slide.text, notes: slide.notes, first: index == 0))
            }
        }
        return out
    }

    // MARK: - Planning Center lyrics

    static let section =
        #"\s*[\[(]?\s*((?:verse|chorus|pre[- ]?chorus|bridge|tag|intro|outro|ending|interlude|refrain|vamp|turnaround|instrumental|hook|coda|misc|channel)(?:\s*\d+[a-z]?)?)\s*[\])]?\s*:?\s*(?:\(?x\d\)?)?\s*"#

    static func split(_ lines: [String], maxLines: Int) -> [[String]] {
        let count = Int((Double(lines.count) / Double(maxLines)).rounded(.up))
        let size = Int((Double(lines.count) / Double(count)).rounded(.up))
        return stride(from: 0, to: lines.count, by: size).map { Array(lines[$0..<min($0 + size, lines.count)]) }
    }

    /// Plain lyrics (for example from Planning Center) to a song.
    public static func lyricsToSong(
        title: String, lyrics: String, author: String = "", copyright: String = "", ccli: String = "", maxLines: Int = 4
    ) -> Song {
        var song = Song(title: title.isEmpty ? "Untitled" : title, author: author, copyright: copyright, ccli: ccli, source: "Planning Center")
        var group: SlideGroup?
        var stanza: [String] = []
        var used = Set<String>()
        func flush() {
            guard !stanza.isEmpty else { return }
            if group == nil { group = SlideGroup(name: "Lyrics", slides: []) }
            for chunk in split(stanza, maxLines: maxLines) { group!.slides.append(Slide(text: chunk.joined(separator: "\n"))) }
            stanza = []
        }
        func endGroup() {
            if let g = group { song.groups.append(g) }
            group = nil
        }
        for raw in lyrics.normalizedNewlines.components(separatedBy: "\n") {
            var line = Pattern.replace(#"\[[A-G][^\]]*\]"#, in: raw, with: "")
            line = Pattern.replace(#"\s+"#, in: line, with: " ").trimmed
            if let m = Pattern.wholeMatch(section, line, .caseInsensitive), let found = m[1] {
                flush()
                endGroup()
                let base = Pattern.replace(#"\s+"#, in: found, with: " ").lowercased()
                    .split(separator: " ", omittingEmptySubsequences: false)
                    .map { word in word.split(separator: "-", omittingEmptySubsequences: false).map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: "-") }
                    .joined(separator: " ")
                var name = base
                var n = 2
                while used.contains(name.lowercased()) {
                    name = "\(base) (\(n))"
                    n += 1
                }
                used.insert(name.lowercased())
                group = SlideGroup(name: name, slides: [])
            } else if line.isEmpty {
                flush()
            } else {
                stanza.append(line)
            }
        }
        flush()
        endGroup()
        song.groups = song.groups.filter { !$0.slides.isEmpty }
        return song
    }

    // MARK: - Matching titles

    /// "Goodness of God (Live)" and "Goodness Of God" match.
    public static func titleKey(_ title: String) -> String {
        let folded = String(String.UnicodeScalarView(title.lowercased().decomposedStringWithCompatibilityMapping.unicodeScalars.filter {
            !(0x300...0x36F).contains($0.value)
        }))
        var key = Pattern.replace(#"\(.*?\)|\[.*?\]"#, in: folded, with: "")
        key = key.replacingOccurrences(of: "&", with: "and")
        return Pattern.replace("[^a-z0-9]+", in: key, with: "")
    }

    /// A song in the library with the same CCLI number, or else the same title.
    public static func findSong(in library: [Song], ccli: String, title: String) -> Song? {
        let number = ccli.trimmed
        if !number.isEmpty, let byNumber = library.first(where: { !$0.ccli.isEmpty && $0.ccli.trimmed == number }) { return byNumber }
        let key = titleKey(title)
        return key.isEmpty ? nil : library.first { titleKey($0.title) == key }
    }
}
