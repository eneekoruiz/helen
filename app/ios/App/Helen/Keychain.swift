import Foundation

/// What nobody else on the phone can read. It stays on this phone, and is there after the first unlock: a place he gets to with the phone in his pocket has to be told.
enum Keychain {
    private static func query(_ slot: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "helen", kSecAttrAccount: slot]
    }

    static func read(_ slot: String) -> Data? {
        var found: CFTypeRef?
        SecItemCopyMatching(query(slot).merging([kSecReturnData: true]) { $1 } as CFDictionary, &found)
        return found as? Data
    }

    /// Nil: it is gone. False when the phone would not keep it.
    @discardableResult
    static func write(_ slot: String, _ data: Data?) -> Bool {
        SecItemDelete(query(slot) as CFDictionary)
        guard let data else { return true }
        return SecItemAdd(query(slot).merging([kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil) == errSecSuccess
    }
}
