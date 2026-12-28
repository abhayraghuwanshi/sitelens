import Foundation
import Security

// The Kauzl sign-in, kept in the iPhone's keychain so the share menu can use it too.
// Only this app and its share screen can read it, and it never leaves this iPhone.
struct SharedSession: Codable, Equatable {
    let server: URL
    let cookie: String

    // No access group named: both targets list the same one first, which makes it the default.
    private static let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "kauzl-session",
        kSecAttrAccount: "share"
    ]

    static func read() -> SharedSession? {
        var query = item
        query[kSecReturnData] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return try? JSONDecoder().decode(SharedSession.self, from: data)
    }

    // nil when signed out: takes the saved one away.
    static func write(_ session: SharedSession?) {
        guard session != read() else { return }
        SecItemDelete(item as CFDictionary)
        guard let session, let data = try? JSONEncoder().encode(session) else { return }
        var new = item
        new[kSecValueData] = data
        new[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        SecItemAdd(new as CFDictionary, nil)
    }
}
