import CryptoKit
import Foundation

/// What a browser says when it recognises him (WebAuthn), said by the app: inside its web view passkeys need a paid
/// account. The other end is `web/src/server/faces.ts`, and `app/tests/passkey.json` keeps the three together.
enum Passkey {
    /// Somebody was there and the phone knew them. `made`: it comes with a key made just now.
    private static let (known, made): (UInt8, UInt8) = (0x05, 0x45)

    static func client(_ type: String, challenge: String, origin: String) -> Data {
        Data(#"{"type":"\#(type)","challenge":"\#(challenge)","origin":"\#(origin)","crossOrigin":false}"#.utf8)
    }

    /// `id`: the name of a new key. The counter and the maker stay at zero.
    static func auth(host: String, id: Data? = nil) -> Data {
        var data = Data(SHA256.hash(data: Data(host.utf8)))
        data.append(id == nil ? known : made)
        data.append(Data(count: 4))
        if let id {
            data.append(Data(count: 16))
            data.append(contentsOf: [UInt8(id.count >> 8), UInt8(id.count & 0xff)])
            data.append(id)
        }
        return data
    }

    static func signed(auth: Data, client: Data) -> Data {
        auth + Data(SHA256.hash(data: client))
    }

    /// What the server asked is letters of base64url: nothing else gets into the text that is signed.
    static func isChallenge(_ text: String) -> Bool {
        text.range(of: #"^[A-Za-z0-9_-]{16,200}\z"#, options: .regularExpression) != nil
    }
}

extension Data {
    var base64url: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
