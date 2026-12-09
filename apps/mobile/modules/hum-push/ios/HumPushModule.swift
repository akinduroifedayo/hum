import ExpoModulesCore

/// The phone's push module (#414): its sealed-text key and the server and
/// session the notification service extension fetches with. The JS side is
/// src/push/native.ts.
public class HumPushModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HumPush")

    AsyncFunction("sealedKey") { () throws -> String in
      SealedBox.publicKey(try HumPushKeychain.sealedKeyMakingOne())
    }

    AsyncFunction("openSealed") { (wakeId: String, ciphertext: String) throws -> String in
      guard let key = HumPushKeychain.sealedKey() else { throw NoSealedKeyException() }
      return try SealedBox.open(ciphertext, wakeId: wakeId, with: key)
    }

    AsyncFunction("setWakeAccess") { (server: String, token: String, scope: String) throws in
      try HumPushKeychain.setWakeAccess(.init(server: server, token: token, scope: scope))
    }

    AsyncFunction("clearWakeAccess") { () throws in
      try HumPushKeychain.clearWakeAccess()
    }
  }
}

final class NoSealedKeyException: Exception {
  override var reason: String { "This phone has no sealed-text key yet" }
}
