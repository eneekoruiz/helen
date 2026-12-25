import Foundation

/// Where his Helen lives. Only the origin, and only over https: his key and his places go there.
struct Address: Equatable {
    let host: String
    /// As a browser writes it, which is what the server compares.
    let origin: String

    init?(_ text: String) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: clean.contains("://") ? clean : "https://\(clean)"),
              parts.scheme?.lowercased() == "https", parts.user == nil, parts.password == nil,
              let host = parts.host?.lowercased(), host.contains(".") else { return nil }
        self.host = host
        let port = parts.port.map { $0 == 443 ? "" : ":\($0)" } ?? ""
        origin = "https://\(host)\(port)"
    }
}
