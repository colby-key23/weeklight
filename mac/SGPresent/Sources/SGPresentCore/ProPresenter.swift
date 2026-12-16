import Foundation

// Reads ProPresenter files and turns them into songs.
//
// Supported:
//   .pro                 ProPresenter 7 (binary protocol buffers)
//   .pro6 .pro5 .pro4    ProPresenter 6, 5 and 4 (XML)
//   .probundle .proplaylist .pro6plx .zip   zip files; every presentation inside is converted
//
// Text only: pictures and videos are skipped (with a note).

public struct ConvertedSong: Sendable {
    public var file: String
    public var song: Song
    public var warnings: [String]
}

public struct ImportProblem: Sendable, Hashable {
    public var file: String
    public var error: String
}

public enum ProPresenter {
    /// One file in, the songs in it (and any problems) out.
    public static func convert(fileName: String, bytes: [UInt8]) -> (songs: [ConvertedSong], errors: [ImportProblem]) {
        var songs: [ConvertedSong] = []
        var errors: [ImportProblem] = []
        func one(_ name: String, _ data: [UInt8]) {
            do {
                if isXML(data) {
                    songs.append(try convertPro6(String(decoding: data, as: UTF8.self), fileName: name))
                } else if looksLikePro7(data) {
                    songs.append(convertPro7(data, fileName: name))
                } else {
                    errors.append(ImportProblem(file: name, error: "Not a ProPresenter presentation this app can read."))
                }
            } catch {
                errors.append(ImportProblem(file: name, error: error.localizedDescription))
            }
        }
        if Zip.isZip(bytes) {
            do {
                let entries = try Zip.read(bytes) { name in
                    let base = name.split(separator: "/").last.map(String.init) ?? name
                    return isPresentationFile(name) && !base.hasPrefix("._")
                }
                if entries.isEmpty {
                    errors.append(ImportProblem(file: fileName, error: "No ProPresenter presentations were found in this zip."))
                }
                for entry in entries { one(entry.name.split(separator: "/").last.map(String.init) ?? entry.name, entry.data) }
            } catch {
                errors.append(ImportProblem(file: fileName, error: error.localizedDescription))
            }
        } else {
            one(fileName, bytes)
        }
        return (songs, errors)
    }

    static func isPresentationFile(_ name: String) -> Bool {
        Pattern.matches(#"\.(pro|pro4|pro5|pro6)$"#, name, .caseInsensitive)
    }

    static func isXML(_ b: [UInt8]) -> Bool {
        var head = String(decoding: b.prefix(400), as: UTF8.self)
        if head.hasPrefix("\u{FEFF}") { head.removeFirst() }
        head = head.trimmingLeadingWhitespace.trimmingCharacters(in: .newlines)
        let trimmed = String(head.drop(while: { $0.isWhitespace }))
        return trimmed.hasPrefix("<?xml") || trimmed.hasPrefix("<RVPresentationDocument")
    }

    // MARK: - Building a song

    static func titleFromFile(_ fileName: String) -> String {
        let base = fileName.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? fileName
        let title = Pattern.replace(#"\.(pro\d?|txt)$"#, in: base, with: "", .caseInsensitive).trimmed
        return title.isEmpty ? "Untitled" : title
    }

    /// Group names must be unique so an Order line can name them.
    static func uniqueName(_ name: String, _ used: inout Set<String>) -> String {
        let base = name.trimmed.isEmpty ? "Slides" : name.trimmed
        var candidate = base
        var n = 2
        while used.contains(candidate.lowercased()) {
            candidate = "\(base) (\(n))"
            n += 1
        }
        used.insert(candidate.lowercased())
        return candidate
    }

    static func rgbHex(_ r: Double, _ g: Double, _ b: Double) -> String {
        "#" + [r, g, b].map { String(format: "%02x", Int((max(0, min(1, $0.isFinite ? $0 : 0)) * 255).rounded())) }.joined()
    }

    struct RawGroup {
        var id: String
        var name: String
        var color: String
        var slides: [Slide]
    }

    struct RawArrangement {
        var id: String
        var name: String
        var groupIds: [String]
    }

    static func finish(
        file: String, title: String, author: String, copyright: String, ccli: String, notes: String, groups: [RawGroup],
        arrangements: [RawArrangement], selected: String, warnings: [String], source: String
    ) -> ConvertedSong {
        var used = Set<String>()
        var names: [String: String] = [:]
        var outGroups: [SlideGroup] = []
        for g in groups {
            let name = uniqueName(g.name, &used)
            names[g.id] = name
            outGroups.append(SlideGroup(name: name, color: g.color, slides: g.slides))
        }
        var usedArrangements = Set<String>()
        var outArrangements: [(id: String, value: Arrangement)] = []
        for a in arrangements {
            let order = a.groupIds.compactMap { names[$0] }
            if order.isEmpty { continue }
            outArrangements.append((a.id, Arrangement(name: uniqueName(a.name.isEmpty ? "Arrangement" : a.name, &usedArrangements), order: order)))
        }
        // The arrangement ProPresenter had selected becomes the default "Order".
        let chosen = outArrangements.filter { !selected.isEmpty && $0.id == selected }
        let rest = outArrangements.filter { selected.isEmpty || $0.id != selected }
        let song = Song(
            title: title, author: author, copyright: copyright, ccli: ccli, notes: notes, source: source,
            groups: outGroups.filter { !$0.slides.isEmpty }, arrangements: (chosen + rest).map(\.value))
        return ConvertedSong(file: file, song: song, warnings: warnings)
    }

    static func plural(_ n: Int, _ one: String, _ many: String) -> String { n == 1 ? one : many }

    // MARK: - ProPresenter 7 (.pro): protocol buffers

    static func looksLikePro7(_ bytes: [UInt8]) -> Bool {
        guard let fields = try? Proto.readFields(bytes) else { return false }
        func has(_ n: Int) -> Bool { fields.contains { $0.field == n && $0.wire == 2 } }
        return has(1) && (has(12) || has(13) || has(3))
    }

    static func rtfText(_ raw: [UInt8]) -> String {
        cleanText(RTF.toText(raw))
    }

    static func convertPro7(_ bytes: [UInt8], fileName: String) -> ConvertedSong {
        let doc = Proto(bytes)
        var warnings: [String] = []
        let ccli = doc.msg(14)
        var title = doc.str(3)
        if title.isEmpty { title = ccli?.str(3) ?? "" }
        if title.isEmpty { title = titleFromFile(fileName) }
        var author = ccli?.str(1) ?? ""
        if author.isEmpty { author = ccli?.str(2) ?? "" }
        let year = ccli?.int(5) ?? 0
        let copyright = [year > 0 ? String(year) : "", ccli?.str(4) ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
        let number = ccli?.int(6) ?? 0

        var cues: [String: Slide] = [:]
        var cueOrder: [String] = []
        var mediaCues = 0
        for cue in doc.msgs(13) {
            let id = cue.msg(1)?.str(1) ?? ""
            var slide: Slide?
            for action in cue.msgs(10) {
                if let presentationSlide = action.msg(23)?.msg(2) {
                    var texts: [String] = []
                    for element in presentationSlide.msg(1)?.msgs(1) ?? [] {
                        guard let rtf = element.msg(1)?.msg(13)?.raw(5) else { continue }
                        let text = rtfText(rtf)
                        if !text.isEmpty { texts.append(text) }
                    }
                    let notes = presentationSlide.msg(2)?.raw(1).map(rtfText) ?? ""
                    slide = Slide(text: texts.joined(separator: "\n"), notes: notes)
                } else if action.has(20) {
                    mediaCues += 1
                }
            }
            if let slide {
                if cues[id] == nil { cueOrder.append(id) }
                cues[id] = slide
            }
        }

        var groups: [RawGroup] = []
        var seen = Set<String>()
        for cueGroup in doc.msgs(12) {
            let group = cueGroup.msg(1)
            let slides = cueGroup.msgs(2).map { $0.str(1) }.compactMap { id -> Slide? in
                seen.insert(id)
                return cues[id]
            }
            let color = group?.msg(3).map { rgbHex($0.num(1), $0.num(2), $0.num(3)) } ?? ""
            let gid = group?.msg(1)?.str(1) ?? ""
            groups.append(RawGroup(id: gid.isEmpty ? String(groups.count) : gid, name: group?.str(2) ?? "", color: color, slides: slides))
        }
        // Slides that belong to no group still matter.
        let loose = cueOrder.filter { !seen.contains($0) }.compactMap { cues[$0] }
        if !loose.isEmpty { groups.append(RawGroup(id: "#loose", name: groups.isEmpty ? "Slides" : "Other slides", color: "", slides: loose)) }

        let arrangements = doc.msgs(11).map { a in
            RawArrangement(id: a.msg(1)?.str(1) ?? "", name: a.str(2), groupIds: a.msgs(3).map { $0.str(1) })
        }
        if mediaCues > 0 {
            warnings.append("\(mediaCues) picture or video \(plural(mediaCues, "cue was", "cues were")) skipped (text only).")
        }
        if cues.isEmpty { warnings.append("No text slides were found in this presentation.") }
        return finish(
            file: fileName, title: title, author: author, copyright: copyright, ccli: number > 0 ? String(number) : "",
            notes: doc.str(7), groups: groups, arrangements: arrangements, selected: doc.msg(10)?.str(1) ?? "",
            warnings: warnings, source: "ProPresenter 7")
    }

    // MARK: - ProPresenter 4, 5 and 6 (.pro4 .pro5 .pro6): XML

    static func base64(_ text: String) -> [UInt8] {
        var clean = String(text.unicodeScalars.filter {
            CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/-_").contains($0)
        })
        clean = clean.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while clean.count % 4 != 0 { clean += "=" }
        return Data(base64Encoded: clean).map { [UInt8]($0) } ?? []
    }

    static func textOfElement(_ el: XMLNode) -> String {
        var rtf = el.attrs["RTFData"] ?? ""
        var plain = el.attrs["PlainText"] ?? ""
        for child in el.children {
            switch child.attrs["rvXMLIvarName"] {
            case "RTFData": rtf = child.text
            case "PlainText": plain = child.text
            default: break
            }
        }
        if !rtf.isEmpty {
            let text = rtfText(base64(rtf))
            if !text.isEmpty { return text }
        }
        return plain.isEmpty ? "" : cleanText(String(decoding: base64(plain), as: UTF8.self))
    }

    static func colorFromPro6(_ value: String?) -> String {
        let parts = (value ?? "").split(whereSeparator: { $0.isWhitespace }).map { Double($0) }
        guard parts.count >= 3, parts.allSatisfy({ $0 != nil }) else { return "" }
        return rgbHex(parts[0]!, parts[1]!, parts[2]!)
    }

    struct NotProPresenter: LocalizedError {
        var errorDescription: String? { "This is not a ProPresenter presentation." }
    }

    static func convertPro6(_ text: String, fileName: String) throws -> ConvertedSong {
        guard let doc = XMLNode.parse(text).first("RVPresentationDocument") else { throw NotProPresenter() }
        let a = doc.attrs
        let version = Int(a["versionNumber"] ?? "") ?? 0
        var mediaSlides = 0
        var groups: [RawGroup] = []
        for grouping in doc.descendants("RVSlideGrouping") {
            var slides: [Slide] = []
            for slide in grouping.descendants("RVDisplaySlide") {
                let texts = slide.descendants("RVTextElement").map(textOfElement).filter { !$0.isEmpty }
                if texts.isEmpty
                    && (slide.first("RVImageElement") != nil || slide.first("RVVideoElement") != nil || slide.first("RVMediaCue") != nil)
                {
                    mediaSlides += 1
                }
                slides.append(Slide(text: texts.joined(separator: "\n"), notes: cleanText(slide.attrs["notes"] ?? "")))
            }
            let gid = grouping.attrs["uuid"] ?? ""
            groups.append(RawGroup(
                id: gid.isEmpty ? String(groups.count) : gid, name: grouping.attrs["name"] ?? "",
                color: colorFromPro6(grouping.attrs["color"]), slides: slides))
        }
        let uuid = #"[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}"#
        let arrangements = doc.descendants("RVSongArrangement").map { arr in
            RawArrangement(
                id: arr.attrs["uuid"] ?? "", name: arr.attrs["name"] ?? "",
                groupIds: arr.descendants(nil).map { $0.text.trimmed }.filter { Pattern.wholeMatch(uuid, $0, .caseInsensitive) != nil })
        }
        var warnings: [String] = []
        if mediaSlides > 0 {
            warnings.append("\(mediaSlides) picture or video \(plural(mediaSlides, "slide was", "slides were")) skipped (text only).")
        }
        func attr(_ names: String...) -> String { names.lazy.compactMap { a[$0] }.first { !$0.isEmpty } ?? "" }
        let copyright = [attr("CCLICopyrightYear", "CCLICopyrightInfo"), attr("CCLIPublisher")].filter { !$0.isEmpty }.joined(separator: " ")
        let title = attr("CCLISongTitle")
        return finish(
            file: fileName, title: title.isEmpty ? titleFromFile(fileName) : title, author: attr("CCLIAuthor", "CCLIArtistCredits"),
            copyright: copyright, ccli: attr("CCLISongNumber", "CCLILicenseNumber"), notes: a["notes"] ?? "", groups: groups,
            arrangements: arrangements, selected: a["selectedArrangementID"] ?? "", warnings: warnings,
            source: version >= 600 ? "ProPresenter 6" : version >= 500 ? "ProPresenter 5" : "ProPresenter 4")
    }

    // MARK: - Text clean-up

    static func cleanText(_ text: String) -> String {
        var t = text.normalizedNewlines
        for sep in ["\u{2028}", "\u{2029}", "\u{0B}"] { t = t.replacingOccurrences(of: sep, with: "\n") }
        t = t.replacingOccurrences(of: "\u{00A0}", with: " ")
        let lines = t.components(separatedBy: "\n").map { line -> String in
            var l = Substring(line)
            while let last = l.last, last == " " || last == "\t" { l.removeLast() }
            while let first = l.first, first == "\t" { l.removeFirst() }
            return String(l)
        }
        var joined = lines.joined(separator: "\n")
        while joined.hasPrefix("\n") { joined.removeFirst() }
        while joined.hasSuffix("\n") { joined.removeLast() }
        return joined
    }
}

// MARK: - Protocol buffers (wire format only; field numbers come from ProPresenter 7's schema)

struct Proto {
    struct Field {
        var field: Int
        var wire: Int
        var varint: UInt64 = 0
        var bytes: [UInt8] = []
    }

    struct Bad: Error {}

    let fields: [Field]

    init(_ bytes: [UInt8]) {
        fields = (try? Proto.readFields(bytes)) ?? []
    }

    static func readFields(_ bytes: [UInt8]) throws -> [Field] {
        var fields: [Field] = []
        var i = 0
        func varint() throws -> UInt64 {
            var result: UInt64 = 0
            var shift: UInt64 = 0
            while true {
                guard i < bytes.count, shift < 64 else { throw Bad() }
                let b = bytes[i]
                i += 1
                result |= UInt64(b & 0x7F) << shift
                if b & 0x80 == 0 { return result }
                shift += 7
            }
        }
        func take(_ n: Int) throws -> [UInt8] {
            guard n >= 0, i + n <= bytes.count else { throw Bad() }
            defer { i += n }
            return Array(bytes[i..<(i + n)])
        }
        while i < bytes.count {
            let key = try varint()
            let field = Int(key >> 3)
            let wire = Int(key & 7)
            guard field >= 1 else { throw Bad() }
            switch wire {
            case 0: fields.append(Field(field: field, wire: 0, varint: try varint()))
            case 1: fields.append(Field(field: field, wire: 1, bytes: try take(8)))
            case 2:
                let length = try varint()
                guard length <= UInt64(bytes.count) else { throw Bad() }
                fields.append(Field(field: field, wire: 2, bytes: try take(Int(length))))
            case 5: fields.append(Field(field: field, wire: 5, bytes: try take(4)))
            default: throw Bad()
            }
        }
        return fields
    }

    func all(_ n: Int) -> [Field] { fields.filter { $0.field == n } }
    func has(_ n: Int) -> Bool { fields.contains { $0.field == n } }
    func raw(_ n: Int) -> [UInt8]? {
        guard let f = all(n).last, f.wire == 2 else { return nil }
        return f.bytes
    }
    func str(_ n: Int) -> String { raw(n).map { String(decoding: $0, as: UTF8.self) } ?? "" }
    func msg(_ n: Int) -> Proto? { raw(n).map(Proto.init) }
    func msgs(_ n: Int) -> [Proto] { all(n).filter { $0.wire == 2 }.map { Proto($0.bytes) } }
    func int(_ n: Int) -> UInt64 {
        guard let f = all(n).last, f.wire == 0 else { return 0 }
        return f.varint
    }
    func num(_ n: Int) -> Double {
        guard let f = all(n).last else { return 0 }
        switch f.wire {
        case 0: return Double(f.varint)
        case 5:
            let bits = UInt32(f.bytes[0]) | UInt32(f.bytes[1]) << 8 | UInt32(f.bytes[2]) << 16 | UInt32(f.bytes[3]) << 24
            return Double(Float(bitPattern: bits))
        case 1:
            var bits: UInt64 = 0
            for (k, b) in f.bytes.enumerated() { bits |= UInt64(b) << (8 * UInt64(k)) }
            return Double(bitPattern: bits)
        default: return 0
        }
    }
}

// MARK: - RTF → plain text

enum RTF {
    static let cp1252: [UInt8: UInt16] = [
        0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6,
        0x89: 0x2030, 0x8A: 0x0160, 0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C,
        0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A,
        0x9C: 0x0153, 0x9E: 0x017E, 0x9F: 0x0178,
    ]
    static let skipDestinations: Set<String> = [
        "fonttbl", "colortbl", "expandedcolortbl", "stylesheet", "info", "pict", "listtable", "listoverridetable", "rsidtbl",
        "generator", "header", "footer", "headerl", "headerr", "footerl", "footerr", "themedata", "colorschememapping",
        "latentstyles", "datastore", "xmlnstbl", "filetbl", "revtbl", "object", "fldinst", "shppict", "nonshppict", "pgdsctbl",
        "operator", "author", "title", "company", "falt",
    ]
    static let wordChars: [String: String] = [
        "par": "\n", "line": "\n", "sect": "\n", "tab": "\t", "emdash": "\u{2014}", "endash": "\u{2013}", "lquote": "\u{2018}",
        "rquote": "\u{2019}", "ldblquote": "\u{201C}", "rdblquote": "\u{201D}", "bullet": "\u{2022}", "emspace": "\u{2003}",
        "enspace": "\u{2002}",
    ]

    static func isLetter(_ c: UInt8) -> Bool { (c >= 65 && c <= 90) || (c >= 97 && c <= 122) }
    static func isDigit(_ c: UInt8) -> Bool { c >= 48 && c <= 57 }

    /// RTF bytes (as ProPresenter stores them) to text. Anything that isn't RTF is returned as Latin-1 text.
    static func toText(_ rtf: [UInt8]) -> String {
        guard rtf.starts(with: Array("{\\rtf".utf8)) else {
            return String(rtf.map { Character(Unicode.Scalar($0)) }).normalizedNewlines
        }
        var out: [UInt16] = []
        struct State {
            var skip = false
            var uc = 1
        }
        var state = State()
        var stack: [State] = []
        var fallback = 0
        func emit(_ units: [UInt16]) {
            if fallback > 0 {
                fallback -= 1
                return
            }
            if !state.skip { out += units }
        }
        var i = 0
        let n = rtf.count
        while i < n {
            let ch = rtf[i]
            if ch == UInt8(ascii: "{") {
                stack.append(state)
                fallback = 0
                i += 1
            } else if ch == UInt8(ascii: "}") {
                state = stack.popLast() ?? state
                fallback = 0
                i += 1
            } else if ch == UInt8(ascii: "\\") {
                guard i + 1 < n else { break }
                let next = rtf[i + 1]
                if isLetter(next) {
                    var j = i + 1
                    while j < n, isLetter(rtf[j]) { j += 1 }
                    let name = String(decoding: rtf[(i + 1)..<j], as: UTF8.self)
                    var param: Int?
                    var k = j
                    if k < n, rtf[k] == UInt8(ascii: "-") || isDigit(rtf[k]) {
                        var m = k + (rtf[k] == UInt8(ascii: "-") ? 1 : 0)
                        let digitsStart = m
                        while m < n, isDigit(rtf[m]) { m += 1 }
                        if m > digitsStart {
                            param = Int(String(decoding: rtf[k..<m], as: UTF8.self))
                            k = m
                        }
                    }
                    if k < n, rtf[k] == UInt8(ascii: " ") { k += 1 }
                    i = k
                    if skipDestinations.contains(name) {
                        state.skip = true
                    } else if name == "uc" {
                        state.uc = param ?? 1
                    } else if name == "u" {
                        fallback = 0
                        let v = param ?? 0
                        if !state.skip { out.append(UInt16(truncatingIfNeeded: v < 0 ? v + 65536 : v)) }
                        fallback = state.uc
                    } else if let text = wordChars[name] {
                        fallback = 0
                        if !state.skip { out += Array(text.utf16) }
                    }
                } else if next == UInt8(ascii: "*") {
                    state.skip = true
                    i += 2
                } else if next == UInt8(ascii: "'") {
                    let hex = i + 4 <= n ? String(decoding: rtf[(i + 2)..<(i + 4)], as: UTF8.self) : ""
                    i += 4
                    if let code = UInt8(hex, radix: 16) { emit([cp1252[code] ?? UInt16(code)]) }
                } else if next == 10 || next == 13 {
                    fallback = 0
                    if !state.skip { out.append(10) }
                    i += 2
                } else {
                    i += 2
                    if next == UInt8(ascii: "~") {
                        emit([0x20])
                    } else if next == UInt8(ascii: "_") {
                        emit([0x2011])
                    } else if next != UInt8(ascii: "-") {
                        emit([UInt16(next)])
                    }
                }
            } else if ch == 10 || ch == 13 {
                i += 1
            } else {
                emit([UInt16(ch)])
                i += 1
            }
        }
        return String(decoding: out, as: UTF16.self)
    }
}

// MARK: - A small XML reader (enough for ProPresenter 4–6 documents)

final class XMLNode {
    let name: String
    var attrs: [String: String] = [:]
    var children: [XMLNode] = []
    var text = ""

    init(name: String) { self.name = name }

    func descendants(_ name: String?) -> [XMLNode] {
        var out: [XMLNode] = []
        func walk(_ node: XMLNode) {
            for child in node.children {
                if name == nil || child.name == name { out.append(child) }
                walk(child)
            }
        }
        walk(self)
        return out
    }

    func first(_ name: String) -> XMLNode? {
        for child in children {
            if child.name == name { return child }
            if let found = child.first(name) { return found }
        }
        return nil
    }

    static func decodeEntities(_ s: String) -> String {
        guard s.contains("&") else { return s }
        var out = ""
        var rest = Substring(s)
        while let amp = rest.firstIndex(of: "&") {
            out += rest[..<amp]
            let after = rest[rest.index(after: amp)...]
            if let semi = after.prefix(12).firstIndex(of: ";") {
                let entity = String(after[..<semi])
                var replacement: String?
                if entity.hasPrefix("#x") || entity.hasPrefix("#X") {
                    replacement = UInt32(entity.dropFirst(2), radix: 16).flatMap(Unicode.Scalar.init).map { String(Character($0)) }
                } else if entity.hasPrefix("#") {
                    replacement = UInt32(entity.dropFirst()).flatMap(Unicode.Scalar.init).map { String(Character($0)) }
                } else {
                    replacement = ["amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'"][entity.lowercased()]
                }
                if let replacement {
                    out += replacement
                    rest = after[after.index(after: semi)...]
                    continue
                }
            }
            out += "&"
            rest = after
        }
        return out + rest
    }

    static func parse(_ text: String) -> XMLNode {
        let root = XMLNode(name: "#root")
        var stack = [root]
        let b = Array(text.utf8)
        let n = b.count
        var i = 0
        var last = 0
        func str(_ from: Int, _ to: Int) -> String { String(decoding: b[from..<to], as: UTF8.self) }
        func find(_ needle: String, from: Int) -> Int? {
            let nb = Array(needle.utf8)
            var k = from
            while k + nb.count <= n {
                if b[k] == nb[0] && Array(b[k..<(k + nb.count)]) == nb { return k }
                k += 1
            }
            return nil
        }
        func isSpace(_ c: UInt8) -> Bool { c == 32 || c == 9 || c == 10 || c == 13 }
        while i < n {
            guard b[i] == UInt8(ascii: "<") else {
                i += 1
                continue
            }
            let top = stack.last!
            if i > last { top.text += decodeEntities(str(last, i)) }
            if b[i...].starts(with: Array("<!--".utf8)) {
                i = (find("-->", from: i + 4) ?? n - 3) + 3
            } else if b[i...].starts(with: Array("<![CDATA[".utf8)) {
                let end = find("]]>", from: i + 9) ?? n
                top.text += str(i + 9, end)
                i = min(n, end + 3)
            } else if b[i...].starts(with: Array("<?".utf8)) {
                i = (find("?>", from: i + 2) ?? n - 2) + 2
            } else if b[i...].starts(with: Array("<!".utf8)) {
                i = (find(">", from: i + 2) ?? n - 1) + 1
            } else if i + 1 < n, b[i + 1] == UInt8(ascii: "/") {
                i = (find(">", from: i + 2) ?? n - 1) + 1
                if stack.count > 1 { stack.removeLast() }
            } else {
                var j = i + 1
                while j < n, !isSpace(b[j]), b[j] != UInt8(ascii: ">"), b[j] != UInt8(ascii: "/") { j += 1 }
                let node = XMLNode(name: str(i + 1, j))
                var selfClosing = false
                while j < n {
                    while j < n, isSpace(b[j]) { j += 1 }
                    guard j < n else { break }
                    if b[j] == UInt8(ascii: ">") {
                        j += 1
                        break
                    }
                    if b[j] == UInt8(ascii: "/") {
                        selfClosing = true
                        j += 1
                        continue
                    }
                    let nameStart = j
                    while j < n, !isSpace(b[j]), b[j] != UInt8(ascii: "="), b[j] != UInt8(ascii: ">"), b[j] != UInt8(ascii: "/") { j += 1 }
                    let attrName = str(nameStart, j)
                    while j < n, isSpace(b[j]) { j += 1 }
                    guard j < n, b[j] == UInt8(ascii: "=") else { continue }
                    j += 1
                    while j < n, isSpace(b[j]) { j += 1 }
                    guard j < n, b[j] == UInt8(ascii: "\"") || b[j] == UInt8(ascii: "'") else { continue }
                    let quote = b[j]
                    let valueStart = j + 1
                    var valueEnd = valueStart
                    while valueEnd < n, b[valueEnd] != quote { valueEnd += 1 }
                    node.attrs[attrName] = decodeEntities(str(valueStart, min(valueEnd, n)))
                    j = valueEnd + 1
                }
                top.children.append(node)
                if !selfClosing { stack.append(node) }
                i = j
            }
            last = i
        }
        return root
    }
}
