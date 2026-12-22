// Keeps the planner (the web files) up to date without reinstalling the app, the same way the
// Mac app does: it reads latest.json from the Weeklight service, downloads the zip, checks its
// SHA-256 and its Ed25519 signature against the public key in Info.plist, and unpacks it into
// Application Support/Weeklight/Planner/<version>. Anything that fails a check is thrown away.
import CryptoKit
import Foundation

struct UpdateManifest: Decodable {
    let version: String
    let minIOSAppVersion: String?
    let url: URL
    let sha256: String
    let signature: String
}

enum UpdateError: LocalizedError {
    case notConfigured, badResponse, checksumMismatch, badSignature, unpackFailed, appTooOld(String)
    var errorDescription: String? {
        switch self {
        case .notConfigured: return "Updates are not set up in this copy of Weeklight."
        case .badResponse: return "Couldn’t reach the update server."
        case .checksumMismatch, .badSignature: return "The update didn’t pass its security check, so it wasn’t installed."
        case .unpackFailed: return "The update couldn’t be unpacked."
        case .appTooOld(let v): return "This update needs Weeklight \(v) or newer."
        }
    }
}

final class Updater {
    static let shared = Updater()

    private let defaults = UserDefaults.standard
    private let activeKey = "WeeklightActivePlannerVersion"
    private let info = Bundle.main.infoDictionary ?? [:]

    var appVersion: String { info["CFBundleShortVersionString"] as? String ?? "0" }

    /// The planner version inside the app, read from its js/config.js.
    lazy var bundledVersion: String = {
        let config = bundledFolder.appendingPathComponent("js/config.js")
        guard let text = try? String(contentsOf: config, encoding: .utf8),
              let range = text.range(of: #"version:\s*'([\d.]+)'"#, options: .regularExpression) else { return "0" }
        return text[range].components(separatedBy: "'")[1]
    }()

    private var storeFolder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Weeklight/Planner", isDirectory: true)
    }

    private var bundledFolder: URL {
        Bundle.main.resourceURL!.appendingPathComponent("Planner", isDirectory: true)
    }

    /// The planner version shown right now: a downloaded update if it is newer than the one inside the app.
    var activeVersion: String {
        if let saved = defaults.string(forKey: activeKey), Self.isNewer(saved, than: bundledVersion),
           FileManager.default.fileExists(atPath: storeFolder.appendingPathComponent("\(saved)/index.html").path) {
            return saved
        }
        return bundledVersion
    }

    var activeFolder: URL {
        let version = activeVersion
        return version == bundledVersion ? bundledFolder : storeFolder.appendingPathComponent(version, isDirectory: true)
    }

    /// Calls back on the main thread with the installed version, nil if already up to date, or an error.
    func check(completion: @escaping (Result<String?, Error>) -> Void) {
        let done: (Result<String?, Error>) -> Void = { result in DispatchQueue.main.async { completion(result) } }
        guard let manifestString = info["WeeklightUpdateManifestURL"] as? String,
              let manifestURL = URL(string: manifestString),
              let keyString = info["WeeklightUpdatePublicKey"] as? String,
              let keyData = Data(base64Encoded: keyString),
              let publicKey = try? Curve25519.Signing.PublicKey(rawRepresentation: keyData) else {
            return done(.failure(UpdateError.notConfigured))
        }
        let request = URLRequest(url: manifestURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        URLSession.shared.dataTask(with: request) { data, response, _ in
            guard let data, (response as? HTTPURLResponse)?.statusCode == 200,
                  let manifest = try? JSONDecoder().decode(UpdateManifest.self, from: data) else {
                return done(.failure(UpdateError.badResponse))
            }
            guard Self.isNewer(manifest.version, than: self.activeVersion) else { return done(.success(nil)) }
            if let minimum = manifest.minIOSAppVersion, Self.isNewer(minimum, than: self.appVersion) {
                return done(.failure(UpdateError.appTooOld(minimum)))
            }
            self.download(manifest, publicKey: publicKey, done: done)
        }.resume()
    }

    private func download(_ manifest: UpdateManifest, publicKey: Curve25519.Signing.PublicKey,
                          done: @escaping (Result<String?, Error>) -> Void) {
        guard manifest.url.scheme == "https" else { return done(.failure(UpdateError.badResponse)) }
        URLSession.shared.dataTask(with: URLRequest(url: manifest.url, timeoutInterval: 60)) { data, response, _ in
            guard let data, (response as? HTTPURLResponse)?.statusCode == 200 else {
                return done(.failure(UpdateError.badResponse))
            }
            let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            guard digest == manifest.sha256.lowercased() else { return done(.failure(UpdateError.checksumMismatch)) }
            guard let signature = Data(base64Encoded: manifest.signature),
                  publicKey.isValidSignature(signature, for: data) else {
                return done(.failure(UpdateError.badSignature))
            }
            do {
                try self.install(data, version: manifest.version)
                done(.success(manifest.version))
            } catch {
                done(.failure(error))
            }
        }.resume()
    }

    private func install(_ zip: Data, version: String) throws {
        let fm = FileManager.default
        guard version.range(of: #"^\d+(\.\d+){0,3}$"#, options: .regularExpression) != nil else {
            throw UpdateError.unpackFailed
        }
        try fm.createDirectory(at: storeFolder, withIntermediateDirectories: true)
        let unpacked = storeFolder.appendingPathComponent(".incoming-\(UUID().uuidString)", isDirectory: true)
        defer { try? fm.removeItem(at: unpacked) }
        do { try Unzip.extract(zip, to: unpacked) } catch { throw UpdateError.unpackFailed }
        guard fm.fileExists(atPath: unpacked.appendingPathComponent("index.html").path) else {
            throw UpdateError.unpackFailed
        }
        let target = storeFolder.appendingPathComponent(version, isDirectory: true)
        if fm.fileExists(atPath: target.path) { try fm.removeItem(at: target) }
        try fm.moveItem(at: unpacked, to: target)
        let previous = activeVersion
        defaults.set(version, forKey: activeKey)
        // Remove older downloads, keeping the one that was just in use as a fallback.
        for item in (try? fm.contentsOfDirectory(atPath: storeFolder.path)) ?? []
        where item != version && item != previous && !item.hasPrefix(".") {
            try? fm.removeItem(at: storeFolder.appendingPathComponent(item))
        }
    }

    func resetToBundled() { defaults.removeObject(forKey: activeKey) }

    static func isNewer(_ a: String, than b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }, y = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(x.count, y.count) {
            let l = i < x.count ? x[i] : 0, r = i < y.count ? y[i] : 0
            if l != r { return l > r }
        }
        return false
    }
}
