import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Planning Center, through the Weeklight connection service (the `service` folder), which holds
/// the Planning Center sign-in. This Mac pairs once with a one-time code and keeps a device token.
public struct PlanningCenterClient: Sendable {
    public static let defaultServiceAddress = "https://weeklight-service.onrender.com"

    public var serviceAddress: String
    public var token: String

    public init(serviceAddress: String, token: String) {
        self.serviceAddress = serviceAddress
        self.token = token
    }

    public struct ServiceError: LocalizedError, Sendable {
        public var message: String
        public var status: Int
        public var errorDescription: String? { message }
        public var unpaired: Bool { status == 401 }
    }

    var base: String {
        var s = serviceAddress.trimmed
        if s.isEmpty { s = Self.defaultServiceAddress }
        if !s.lowercased().hasPrefix("http") { s = "https://" + s }
        while s.hasSuffix("/") { s.removeLast() }
        return s
    }

    /// The page that signs in to Planning Center and shows the one-time code.
    public var connectURL: URL? { URL(string: base + "/oauth/start") }

    func request(_ path: String, method: String = "GET", body: [String: String]? = nil) async throws -> Data {
        guard let url = URL(string: base + path) else { throw ServiceError(message: "The service address isn’t valid.", status: 0) }
        var req = URLRequest(url: url, timeoutInterval: 30)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if !token.isEmpty { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body { req.httpBody = try JSONSerialization.data(withJSONObject: body) }
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw ServiceError(message: message ?? "The Weeklight service returned \(status).", status: status)
        }
        return data
    }

    /// Trades the one-time code from the Connect page for this Mac's device token.
    public func pair(code: String) async throws -> String {
        let data = try await request("/api/pair", method: "POST", body: ["code": code.trimmed])
        guard let token = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["token"] as? String, !token.isEmpty else {
            throw ServiceError(message: "That code didn’t work. Connect Planning Center again for a new code.", status: 400)
        }
        return token
    }

    public func upcomingPlans() async throws -> [PlanSummary] {
        try JSONDecoder().decode(UpcomingPlans.self, from: try await request("/api/services/upcoming")).plans
    }

    public func plan(serviceTypeId: String, planId: String) async throws -> PlanDetail {
        let allowed = CharacterSet.alphanumerics
        let st = serviceTypeId.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
        let p = planId.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
        return try JSONDecoder().decode(PlanDetail.self, from: try await request("/api/services/plan?serviceType=\(st)&plan=\(p)"))
    }
}
