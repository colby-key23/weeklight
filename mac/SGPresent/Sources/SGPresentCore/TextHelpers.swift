import Foundation

/// Small regular-expression helpers (NSRegularExpression works the same on every platform).
enum Pattern {
    nonisolated(unsafe) private static var cache: [String: NSRegularExpression] = [:]
    private static let lock = NSLock()

    static func regex(_ pattern: String, _ options: NSRegularExpression.Options = []) -> NSRegularExpression {
        let key = "\(options.rawValue)|\(pattern)"
        lock.lock()
        defer { lock.unlock() }
        if let cached = cache[key] { return cached }
        let made = try! NSRegularExpression(pattern: pattern, options: options)
        cache[key] = made
        return made
    }

    /// The capture groups of a match covering the whole string (nil for a group that took no part).
    static func wholeMatch(_ pattern: String, _ text: String, _ options: NSRegularExpression.Options = []) -> [String?]? {
        let ns = text as NSString
        guard let m = regex("^(?:\(pattern))$", options).firstMatch(in: text, range: NSRange(location: 0, length: ns.length))
        else { return nil }
        return (0..<m.numberOfRanges).map { i in
            let r = m.range(at: i)
            return r.location == NSNotFound ? nil : ns.substring(with: r)
        }
    }

    static func replace(_ pattern: String, in text: String, with template: String, _ options: NSRegularExpression.Options = []) -> String {
        let ns = text as NSString
        return regex(pattern, options).stringByReplacingMatches(
            in: text, range: NSRange(location: 0, length: ns.length), withTemplate: template)
    }

    static func matches(_ pattern: String, _ text: String, _ options: NSRegularExpression.Options = []) -> Bool {
        let ns = text as NSString
        return regex(pattern, options).firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) != nil
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }

    /// Removes trailing spaces and tabs only.
    var trimmingTrailingWhitespace: String {
        var s = Substring(self)
        while let last = s.last, last == " " || last == "\t" || last.isWhitespace && !last.isNewline { s.removeLast() }
        return String(s)
    }

    var trimmingLeadingWhitespace: String {
        String(drop(while: { $0.isWhitespace && !$0.isNewline }))
    }

    /// Unix line endings.
    var normalizedNewlines: String {
        replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    }
}
