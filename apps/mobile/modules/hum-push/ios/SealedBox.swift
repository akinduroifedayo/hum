import CryptoKit
import Foundation

/// Opens the sealed text a self-hosted Hum puts in a push (#414,
/// Notifications rule 10), the reverse of `sealText` in
/// apps/server/src/push-sealed.ts:
///
///   ephemeral public key (65) | iv (12) | AES-256-GCM ciphertext | tag (16)
///
/// base64url. The AES key is HKDF-SHA256 over the ECDH secret, salted with the
/// ephemeral public key, with `hum push sealed v1:<wake id>` as info. The app
/// module and the notification service extension both compile this file.
enum SealedBox {
  enum Failure: Error {
    case malformed
    case notText
  }

  static func makeKey() -> P256.KeyAgreement.PrivateKey {
    P256.KeyAgreement.PrivateKey()
  }

  /// The 32 bytes the Keychain keeps.
  static func keyBytes(_ key: P256.KeyAgreement.PrivateKey) -> Data {
    key.rawRepresentation
  }

  static func restoreKey(_ bytes: Data) throws -> P256.KeyAgreement.PrivateKey {
    try P256.KeyAgreement.PrivateKey(rawRepresentation: bytes)
  }

  /// The public half as the server's `isSealedKey` takes it: 65 bytes uncompressed, base64url.
  static func publicKey(_ key: P256.KeyAgreement.PrivateKey) -> String {
    base64url(key.publicKey.x963Representation)
  }

  /// Throws when the bytes were changed or were sealed for another wake or key.
  static func open(_ sealed: String, wakeId: String, with key: P256.KeyAgreement.PrivateKey) throws -> String {
    guard let raw = data(base64url: sealed), raw.count >= 65 + 12 + 16 else { throw Failure.malformed }
    let ephemeral = raw.prefix(65)
    let iv = raw.dropFirst(65).prefix(12)
    let body = raw.dropFirst(65 + 12)
    let secret = try key.sharedSecretFromKeyAgreement(
      with: P256.KeyAgreement.PublicKey(x963Representation: ephemeral))
    let aesKey = secret.hkdfDerivedSymmetricKey(
      using: SHA256.self,
      salt: ephemeral,
      sharedInfo: Data("hum push sealed v1:\(wakeId)".utf8),
      outputByteCount: 32)
    let box = try AES.GCM.SealedBox(
      nonce: AES.GCM.Nonce(data: iv), ciphertext: body.dropLast(16), tag: body.suffix(16))
    guard let text = String(data: try AES.GCM.open(box, using: aesKey), encoding: .utf8) else {
      throw Failure.notText
    }
    return text
  }

  static func base64url(_ bytes: Data) -> String {
    bytes.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  static func data(base64url text: String) -> Data? {
    guard !text.contains("+"), !text.contains("/"), !text.contains("=") else { return nil }
    var standard = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    standard += String(repeating: "=", count: (4 - standard.count % 4) % 4)
    return Data(base64Encoded: standard)
  }
}
