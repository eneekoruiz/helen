import Foundation

/// What the phone tells `POST /api/aqui` (`web/src/server/hereRoute.ts`).
enum Report {
    /// `at`: when it happened. It may take days to get there.
    static func request(_ report: [String: Any], at: Date, to address: Address, key: String) throws -> URLRequest {
        try post("/api/aqui", report.merging(["cuando": ISO8601DateFormatter().string(from: at)]) { $1 }, to: address, key: key)
    }

    static func post(_ path: String, _ body: [String: Any], to address: Address, key: String) throws -> URLRequest {
        var request = URLRequest(url: URL(string: address.origin + path)!, timeoutInterval: 25)
        request.httpMethod = "POST"
        // The key is enough: his session stays in her page.
        request.httpShouldHandleCookies = false
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: body, options: .sortedKeys)
        return request
    }

    enum Fate { case done, later, noKey }

    /// Without a status there was no connection. Something she does not understand today she will not understand tomorrow either.
    static func fate(_ status: Int?) -> Fate {
        switch status {
        case 401: return .noKey
        case nil, 408, 429, .some(500...): return .later
        default: return .done
        }
    }

    /// His day, as a calendar writes it.
    static func day(_ date: Date, in calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
    }
}

/// One of his places, as he has it in her page.
struct Place: Codable, Equatable {
    let id: String, name: String
    let lat: Double, lon: Double, radius: Double

    /// Metres to there: the phone only watches the closest ones.
    func far(from lat: Double, _ lon: Double) -> Double {
        let rad = Double.pi / 180
        let height = pow(sin((self.lat - lat) * rad / 2), 2) + cos(lat * rad) * cos(self.lat * rad) * pow(sin((self.lon - lon) * rad / 2), 2)
        return 12_742_000 * asin(min(1, height.squareRoot()))
    }
}
