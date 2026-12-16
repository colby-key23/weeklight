import Foundation

// Zip files: reading (ProPresenter bundles, playlists, zipped libraries) and writing (song export).
// Pure Swift, so it behaves the same on the Mac, an iPhone and in tests.

public struct ZipEntry: Sendable {
    public var name: String
    public var data: [UInt8]

    public init(name: String, data: [UInt8]) {
        self.name = name
        self.data = data
    }
}

public enum ZipError: Error, LocalizedError {
    case damaged, zip64, badDeflate

    public var errorDescription: String? {
        switch self {
        case .damaged: return "This zip file looks damaged."
        case .zip64: return "This zip is too large (ZIP64). Export the presentations without media."
        case .badDeflate: return "A file in this zip couldn’t be unpacked."
        }
    }
}

public enum Zip {
    public static func isZip(_ b: [UInt8]) -> Bool {
        b.count > 4 && b[0] == 0x50 && b[1] == 0x4B && b[2] == 0x03 && b[3] == 0x04
    }

    static func u16(_ b: [UInt8], _ i: Int) -> Int { i + 1 < b.count ? Int(b[i]) | Int(b[i + 1]) << 8 : 0 }
    static func u32(_ b: [UInt8], _ i: Int) -> UInt32 {
        guard i >= 0, i + 3 < b.count else { return 0 }
        return UInt32(b[i]) | UInt32(b[i + 1]) << 8 | UInt32(b[i + 2]) << 16 | UInt32(b[i + 3]) << 24
    }

    /// The files in a zip whose names `wanted` accepts (folders are skipped).
    public static func read(_ bytes: [UInt8], wanted: (String) -> Bool = { _ in true }) throws -> [ZipEntry] {
        var eocd = -1
        var i = bytes.count - 22
        while i >= max(0, bytes.count - 65557) {
            if u32(bytes, i) == 0x0605_4B50 {
                eocd = i
                break
            }
            i -= 1
        }
        guard eocd >= 0 else { throw ZipError.damaged }
        let count = u16(bytes, eocd + 10)
        let start = u32(bytes, eocd + 16)
        guard start != 0xFFFF_FFFF else { throw ZipError.zip64 }
        var p = Int(start)
        var files: [ZipEntry] = []
        for _ in 0..<count {
            guard u32(bytes, p) == 0x0201_4B50 else { break }
            let method = u16(bytes, p + 10)
            let size = Int(u32(bytes, p + 20))
            let nameLength = u16(bytes, p + 28)
            let extraLength = u16(bytes, p + 30)
            let commentLength = u16(bytes, p + 32)
            let offset = Int(u32(bytes, p + 42))
            guard p + 46 + nameLength <= bytes.count else { throw ZipError.damaged }
            let name = String(decoding: bytes[(p + 46)..<(p + 46 + nameLength)], as: UTF8.self)
            p += 46 + nameLength + extraLength + commentLength
            if name.hasSuffix("/") || !wanted(name) { continue }
            let dataStart = offset + 30 + u16(bytes, offset + 26) + u16(bytes, offset + 28)
            guard dataStart >= 0, dataStart + size <= bytes.count else { throw ZipError.damaged }
            let data = Array(bytes[dataStart..<(dataStart + size)])
            if method == 0 {
                files.append(ZipEntry(name: name, data: data))
            } else if method == 8 {
                files.append(ZipEntry(name: name, data: try Inflate.raw(data)))
            }
        }
        return files
    }

    static let crcTable: [UInt32] = (0..<256).map { n in
        var c = UInt32(n)
        for _ in 0..<8 { c = c & 1 != 0 ? 0xEDB8_8320 ^ (c >> 1) : c >> 1 }
        return c
    }

    public static func crc32(_ bytes: [UInt8]) -> UInt32 {
        var crc: UInt32 = 0xFFFF_FFFF
        for b in bytes { crc = crcTable[Int((crc ^ UInt32(b)) & 0xFF)] ^ (crc >> 8) }
        return crc ^ 0xFFFF_FFFF
    }

    /// A stored (uncompressed) zip: plenty for text files.
    public static func write(_ entries: [ZipEntry]) -> [UInt8] {
        func le16(_ v: Int) -> [UInt8] { [UInt8(v & 0xFF), UInt8((v >> 8) & 0xFF)] }
        func le32(_ v: UInt32) -> [UInt8] { [UInt8(v & 0xFF), UInt8((v >> 8) & 0xFF), UInt8((v >> 16) & 0xFF), UInt8(v >> 24)] }
        var out: [UInt8] = []
        var central: [UInt8] = []
        for entry in entries {
            let name = Array(entry.name.utf8)
            let crc = crc32(entry.data)
            let size = UInt32(entry.data.count)
            let offset = UInt32(out.count)
            out += le32(0x0403_4B50) + le16(20) + le16(0x0800) + le16(0) + le16(0) + le16(0)
            out += le32(crc) + le32(size) + le32(size) + le16(name.count) + le16(0)
            out += name + entry.data
            central += le32(0x0201_4B50) + le16(20) + le16(20) + le16(0x0800) + le16(0) + le16(0) + le16(0)
            central += le32(crc) + le32(size) + le32(size) + le16(name.count) + le16(0) + le16(0) + le16(0) + le16(0)
            central += le32(0) + le32(offset) + name
        }
        let centralStart = UInt32(out.count)
        out += central
        out += le32(0x0605_4B50) + le16(0) + le16(0) + le16(entries.count) + le16(entries.count)
        out += le32(UInt32(central.count)) + le32(centralStart) + le16(0)
        return out
    }
}

/// Raw DEFLATE (RFC 1951) decompression.
enum Inflate {
    struct Bits {
        let data: [UInt8]
        var pos = 0
        var bit = 0

        mutating func read(_ n: Int) throws -> Int {
            var value = 0
            for i in 0..<n {
                guard pos < data.count else { throw ZipError.badDeflate }
                value |= Int((data[pos] >> UInt8(bit)) & 1) << i
                bit += 1
                if bit == 8 {
                    bit = 0
                    pos += 1
                }
            }
            return value
        }

        mutating func alignToByte() {
            if bit != 0 {
                bit = 0
                pos += 1
            }
        }
    }

    struct Huffman {
        var counts = [Int](repeating: 0, count: 16)
        var symbols: [Int] = []

        init(lengths: [Int]) {
            for l in lengths { counts[l] += 1 }
            counts[0] = 0
            var offsets = [Int](repeating: 0, count: 16)
            for i in 1..<16 { offsets[i] = offsets[i - 1] + counts[i - 1] }
            symbols = [Int](repeating: 0, count: lengths.count)
            for (s, l) in lengths.enumerated() where l != 0 {
                symbols[offsets[l]] = s
                offsets[l] += 1
            }
        }

        func decode(_ bits: inout Bits) throws -> Int {
            var code = 0, first = 0, index = 0
            for len in 1..<16 {
                code |= try bits.read(1)
                let count = counts[len]
                if code - count < first { return symbols[index + (code - first)] }
                index += count
                first += count
                first <<= 1
                code <<= 1
            }
            throw ZipError.badDeflate
        }
    }

    static let lengthBase = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
    static let lengthExtra = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
    static let distBase = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
    static let distExtra = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
    static let fixedLit = Huffman(lengths: (0..<288).map { $0 < 144 ? 8 : $0 < 256 ? 9 : $0 < 280 ? 7 : 8 })
    static let fixedDist = Huffman(lengths: [Int](repeating: 5, count: 30))

    static func raw(_ data: [UInt8]) throws -> [UInt8] {
        var bits = Bits(data: data)
        var out: [UInt8] = []
        out.reserveCapacity(data.count * 4)
        var last = 0
        repeat {
            last = try bits.read(1)
            let type = try bits.read(2)
            switch type {
            case 0:
                bits.alignToByte()
                guard bits.pos + 4 <= data.count else { throw ZipError.badDeflate }
                let len = Int(data[bits.pos]) | Int(data[bits.pos + 1]) << 8
                bits.pos += 4
                guard bits.pos + len <= data.count else { throw ZipError.badDeflate }
                out += data[bits.pos..<(bits.pos + len)]
                bits.pos += len
            case 1:
                try block(&bits, &out, fixedLit, fixedDist)
            case 2:
                let hlit = try bits.read(5) + 257
                let hdist = try bits.read(5) + 1
                let hclen = try bits.read(4) + 4
                let order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
                var codeLengths = [Int](repeating: 0, count: 19)
                for i in 0..<hclen { codeLengths[order[i]] = try bits.read(3) }
                let codeTree = Huffman(lengths: codeLengths)
                var lengths: [Int] = []
                while lengths.count < hlit + hdist {
                    let sym = try codeTree.decode(&bits)
                    if sym < 16 {
                        lengths.append(sym)
                    } else if sym == 16 {
                        guard let prev = lengths.last else { throw ZipError.badDeflate }
                        lengths += [Int](repeating: prev, count: 3 + (try bits.read(2)))
                    } else if sym == 17 {
                        lengths += [Int](repeating: 0, count: 3 + (try bits.read(3)))
                    } else {
                        lengths += [Int](repeating: 0, count: 11 + (try bits.read(7)))
                    }
                }
                guard lengths.count == hlit + hdist else { throw ZipError.badDeflate }
                try block(&bits, &out, Huffman(lengths: Array(lengths[0..<hlit])), Huffman(lengths: Array(lengths[hlit...])))
            default:
                throw ZipError.badDeflate
            }
        } while last == 0
        return out
    }

    static func block(_ bits: inout Bits, _ out: inout [UInt8], _ lit: Huffman, _ dist: Huffman) throws {
        while true {
            let sym = try lit.decode(&bits)
            if sym < 256 {
                out.append(UInt8(sym))
            } else if sym == 256 {
                return
            } else {
                let li = sym - 257
                guard li < lengthBase.count else { throw ZipError.badDeflate }
                let length = lengthBase[li] + (try bits.read(lengthExtra[li]))
                let di = try dist.decode(&bits)
                guard di < distBase.count else { throw ZipError.badDeflate }
                let distance = distBase[di] + (try bits.read(distExtra[di]))
                guard distance <= out.count else { throw ZipError.badDeflate }
                let start = out.count - distance
                for k in 0..<length { out.append(out[start + k]) }
            }
        }
    }
}
