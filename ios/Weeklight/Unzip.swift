// A small zip reader for planner updates (iOS has no built-in unzip). Handles the two kinds of
// entries the release script's `zip` makes: stored and deflated. Refuses paths that leave the folder.
import Compression
import Foundation

enum Unzip {
    struct Failure: Error {}

    static func extract(_ zip: Data, to folder: URL) throws {
        let bytes = [UInt8](zip)
        func u16(_ i: Int) throws -> Int {
            guard i >= 0, i + 2 <= bytes.count else { throw Failure() }
            return Int(bytes[i]) | Int(bytes[i + 1]) << 8
        }
        func u32(_ i: Int) throws -> Int {
            guard i >= 0, i + 4 <= bytes.count else { throw Failure() }
            return Int(bytes[i]) | Int(bytes[i + 1]) << 8 | Int(bytes[i + 2]) << 16 | Int(bytes[i + 3]) << 24
        }
        // End of central directory record: search backwards for its signature.
        var end = bytes.count - 22
        while end >= 0, try u32(end) != 0x06054b50 { end -= 1 }
        guard end >= 0 else { throw Failure() }
        let count = try u16(end + 10)
        var at = try u32(end + 16)

        let fm = FileManager.default
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let root = folder.standardizedFileURL.path
        for _ in 0..<count {
            guard try u32(at) == 0x02014b50 else { throw Failure() }
            let method = try u16(at + 10)
            let compressed = try u32(at + 20), size = try u32(at + 24)
            let nameLength = try u16(at + 28), extraLength = try u16(at + 30), commentLength = try u16(at + 32)
            let local = try u32(at + 42)
            guard at + 46 + nameLength <= bytes.count,
                  let name = String(bytes: bytes[(at + 46)..<(at + 46 + nameLength)], encoding: .utf8) else { throw Failure() }
            at += 46 + nameLength + extraLength + commentLength

            let target = folder.appendingPathComponent(name).standardizedFileURL
            guard target.path.hasPrefix(root + "/"), !name.contains("..") else { throw Failure() }
            if name.hasSuffix("/") {
                try fm.createDirectory(at: target, withIntermediateDirectories: true)
                continue
            }
            guard try u32(local) == 0x04034b50 else { throw Failure() }
            let start = local + 30 + (try u16(local + 26)) + (try u16(local + 28))
            guard start + compressed <= bytes.count else { throw Failure() }
            let raw = Array(bytes[start..<(start + compressed)])
            let content: [UInt8]
            switch method {
            case 0: content = raw
            case 8: content = try inflate(raw, size: size)
            default: throw Failure()
            }
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(content).write(to: target)
        }
    }

    // COMPRESSION_ZLIB is raw deflate, which is what zip stores.
    private static func inflate(_ input: [UInt8], size: Int) throws -> [UInt8] {
        if size == 0 { return [] }
        var output = [UInt8](repeating: 0, count: size)
        let written = input.withUnsafeBufferPointer { src in
            output.withUnsafeMutableBufferPointer { dst in
                compression_decode_buffer(dst.baseAddress!, size, src.baseAddress!, input.count, nil, COMPRESSION_ZLIB)
            }
        }
        guard written == size else { throw Failure() }
        return output
    }
}
