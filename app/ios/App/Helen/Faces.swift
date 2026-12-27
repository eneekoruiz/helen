import CryptoKit
import LocalAuthentication

/// Why something could not be. The page says it in her words.
enum Refusal: String, Error {
    /// This phone is already one of those that open her.
    case there
    /// The key is not here, or she no longer knows it.
    case missing
    /// He said no, or it was not him.
    case cancelled
    /// Its switch in the app is off.
    case off
    /// iOS has not given the permission.
    case denied
    case failed
}

/// The key that opens her. It is made in the chip of the phone and never leaves it, and it signs nothing until the phone has recognised him.
struct Face: Codable {
    let id: Data
    /// What the chip gives to find the key again. It is worth nothing in any other phone.
    let key: Data

    static let slot = "face"
    static var mine: Face? { Keychain.read(slot).flatMap { try? JSONDecoder().decode(Face.self, from: $0) } }

    static var can: Bool {
        SecureEnclave.isAvailable && LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    /// His face, his fingerprint or the code of the phone. What he has just shown is worth it for one signature.
    private static func recognise(_ reason: String) async throws -> LAContext {
        let context = LAContext()
        guard (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) == true else { throw Refusal.cancelled }
        return context
    }

    static func add(challenge: String, known: [String], to address: Address) async throws -> [String: Any] {
        if let mine, known.contains(mine.id.base64url) { throw Refusal.there }
        let context = try await recognise("Para que Helen se abra con tu cara")
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, [.privateKeyUsage, .userPresence], nil) else { throw Refusal.failed }
        let key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access, authenticationContext: context)
        let id = Data((0..<16).map { _ in UInt8.random(in: .min ... .max) })
        guard Keychain.write(slot, try JSONEncoder().encode(Face(id: id, key: key.dataRepresentation))) else { throw Refusal.failed }
        return [
            "id": id.base64url,
            "key": key.publicKey.derRepresentation.base64url,
            "client": Passkey.client("webauthn.create", challenge: challenge, origin: address.origin).base64url,
            "auth": Passkey.auth(host: address.host, id: id).base64url
        ]
    }

    static func show(challenge: String, known: [String], to address: Address) async throws -> [String: Any] {
        guard let mine, known.contains(mine.id.base64url) else { throw Refusal.missing }
        let context = try await recognise("Para abrir a Helen")
        let key = try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: mine.key, authenticationContext: context)
        let client = Passkey.client("webauthn.get", challenge: challenge, origin: address.origin)
        let auth = Passkey.auth(host: address.host)
        let signature = try key.signature(for: Passkey.signed(auth: auth, client: client))
        return ["id": mine.id.base64url, "client": client.base64url, "auth": auth.base64url, "signature": signature.derRepresentation.base64url]
    }
}
