import CryptoKit
import Foundation
import Security

/// The Keychain items the app and its notification service extension share
/// (#414): the sealed-text private key and the server and session the
/// extension fetches a wake's text with. Both read the access group from
/// their Info.plist (`HumKeychainGroup`, set by plugins/ios-push-extension.cjs).
/// The app module and the extension both compile this file.
enum HumPushKeychain {
  struct WakeAccess: Codable, Equatable {
    let server: String
    let token: String
    let scope: String
  }

  struct Failure: Error {
    let status: OSStatus
  }

  private static let service = "com.hum.app.push"
  private static let sealedKeyAccount = "sealed-key"
  private static let wakeAccessAccount = "wake-access"

  /// The kept key, or a new one when there is none. Two callers at once keep the first one written.
  static func sealedKeyMakingOne() throws -> P256.KeyAgreement.PrivateKey {
    if let key = sealedKey() { return key }
    let made = SealedBox.makeKey()
    let status = SecItemAdd(
      item(sealedKeyAccount).merging(attributes(SealedBox.keyBytes(made))) { $1 } as CFDictionary, nil)
    if status == errSecDuplicateItem, let kept = sealedKey() { return kept }
    guard status == errSecSuccess else { throw Failure(status: status) }
    return made
  }

  static func sealedKey() -> P256.KeyAgreement.PrivateKey? {
    read(sealedKeyAccount).flatMap { try? SealedBox.restoreKey($0) }
  }

  static func wakeAccess() -> WakeAccess? {
    read(wakeAccessAccount).flatMap { try? JSONDecoder().decode(WakeAccess.self, from: $0) }
  }

  static func setWakeAccess(_ access: WakeAccess) throws {
    let data = try JSONEncoder().encode(access)
    var status = SecItemUpdate(
      item(wakeAccessAccount) as CFDictionary, attributes(data) as CFDictionary)
    if status == errSecItemNotFound {
      status = SecItemAdd(
        item(wakeAccessAccount).merging(attributes(data)) { $1 } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw Failure(status: status) }
  }

  /// Sign-out: the extension can no longer fetch, and with the key gone it opens
  /// nothing a server that missed the sign-out still seals. The next sign-in makes a new key.
  static func clearWakeAccess() throws {
    for account in [wakeAccessAccount, sealedKeyAccount] {
      let status = SecItemDelete(item(account) as CFDictionary)
      guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
  }

  private static func item(_ account: String) -> [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    // Unset or unexpanded (a build with no team) falls back to the default group.
    if let group = Bundle.main.object(forInfoDictionaryKey: "HumKeychainGroup") as? String,
      !group.isEmpty, !group.hasPrefix("$(")
    {
      query[kSecAttrAccessGroup as String] = group
    }
    return query
  }

  private static func attributes(_ data: Data) -> [String: Any] {
    [
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
  }

  private static func read(_ account: String) -> Data? {
    var query = item(account)
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
    return result as? Data
  }
}
