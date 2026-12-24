import CryptoKit
import XCTest
@testable import HelenCore

/// The same file that the tests of the web and of Android read.
private struct Vector: Decodable {
    let host: String, origin: String, point: String
    let add: [String: String], show: [String: String]

    static let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../tests/passkey.json")
    static func read() throws -> Vector { try JSONDecoder().decode(Vector.self, from: Data(contentsOf: file)) }
}

private func bytes(_ text: String?) throws -> Data {
    let plain = try XCTUnwrap(text).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    return try XCTUnwrap(Data(base64Encoded: plain.padding(toLength: (plain.count + 3) / 4 * 4, withPad: "=", startingAt: 0)))
}

final class PasskeyTests: XCTestCase {
    func testWritesWhatTheServerChecks() throws {
        let vector = try Vector.read()
        let id = try bytes(vector.add["id"])
        XCTAssertEqual(Passkey.client("webauthn.create", challenge: vector.add["challenge"]!, origin: vector.origin).base64url, vector.add["client"])
        XCTAssertEqual(Passkey.auth(host: vector.host, id: id).base64url, vector.add["auth"])
        let client = Passkey.client("webauthn.get", challenge: vector.show["challenge"]!, origin: vector.origin)
        let auth = Passkey.auth(host: vector.host)
        XCTAssertEqual([client.base64url, auth.base64url], [vector.show["client"], vector.show["auth"]])
        XCTAssertEqual(Passkey.signed(auth: auth, client: client).base64url, vector.show["signed"])
    }

    func testTheKeyAndTheSignatureTravelInTheSameShape() throws {
        let vector = try Vector.read()
        let key = try P256.Signing.PublicKey(rawRepresentation: bytes(vector.point))
        XCTAssertEqual(key.derRepresentation.base64url, vector.add["key"])
        let signature = try P256.Signing.ECDSASignature(derRepresentation: bytes(vector.show["signature"]))
        XCTAssertTrue(key.isValidSignature(signature, for: try bytes(vector.show["signed"])))
    }

    func testOnlyAChallengeGetsIntoWhatIsSigned() {
        XCTAssertTrue(Passkey.isChallenge(String(repeating: "aZ0_-", count: 8)))
        for text in ["", "short", String(repeating: "a", count: 40) + "\"", String(repeating: "a", count: 40) + "\n"] { XCTAssertFalse(Passkey.isChallenge(text), text) }
    }
}

final class AddressTests: XCTestCase {
    func testKeepsOnlyTheOrigin() {
        for text in ["helen.example", " https://Helen.example/ ", "https://helen.example/settings?a=1#b", "https://helen.example:443"] {
            XCTAssertEqual(Address(text)?.origin, "https://helen.example", text)
        }
        XCTAssertEqual(Address("helen.example:8443")?.origin, "https://helen.example:8443")
        XCTAssertEqual(Address("helen.example:8443")?.host, "helen.example")
    }

    func testRefusesWhatIsNotSafe() {
        for text in ["", "helen", "http://helen.example", "https://user:pass@helen.example", "file:///etc/hosts", "javascript://helen.example"] {
            XCTAssertNil(Address(text), text)
        }
    }
}
