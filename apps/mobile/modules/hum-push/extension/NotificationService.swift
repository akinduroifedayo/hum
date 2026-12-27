import UserNotifications

/// Shows a push from a self-hosted Hum with its real text (#414,
/// Notifications rule 10, DESIGN.md "Push from a self-hosted Hum"). The relay
/// sends the placeholder alert with the wake's ID and, in sealed mode, text
/// only this phone's key opens. Sealed text opens here; otherwise the text is
/// fetched from the phone's own server; otherwise the placeholder stays.
/// plugins/ios-push-extension.cjs builds this into the HumPushExtension target
/// with SealedBox.swift and HumPushKeychain.swift. Never log a token or text.
final class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var handler: ((UNNotificationContent) -> Void)?
  private var content: UNMutableNotificationContent?
  private var session: URLSession?
  private var scope: String?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    guard let wake = Wake(request.content.userInfo),
      let content = request.content.mutableCopy() as? UNMutableNotificationContent
    else { return contentHandler(request.content) }
    lock.withLock {
      handler = contentHandler
      self.content = content
      self.scope = wake.scope
    }

    guard let scope = wake.scope, let access = HumPushKeychain.wakeAccess(),
      access.scope == scope
    else { return showPlaceholder() }

    // Sign-out deletes the key. Both paths still check the captured access
    // just before publishing in case it changed while opening or fetching.
    if let sealed = wake.sealed, let key = HumPushKeychain.sealedKey(),
      let opened = try? SealedBox.open(sealed, wakeId: wake.id, with: key),
      let text = WakeText(sealed: Data(opened.utf8), scope: scope)
    {
      return show(text, access: access)
    }
    guard let url = URL(string: access.server.trimmingTrailingSlashes + "/api/push/wakes/" + wake.id),
      url.scheme == "https"
    else { return showPlaceholder() }

    var fetch = URLRequest(url: url, timeoutInterval: 20)
    fetch.setValue("Bearer \(access.token)", forHTTPHeaderField: "Authorization")
    fetch.setValue("application/json", forHTTPHeaderField: "Accept")
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForResource = 20
    let session = URLSession(configuration: config)
    lock.withLock { self.session = session }
    session.dataTask(with: fetch) { data, response, _ in
      if (response as? HTTPURLResponse)?.statusCode == 200, let data,
        let text = WakeText(fetched: data, wakeId: wake.id)
      {
        self.show(text, access: access)
      } else {
        self.showPlaceholder()
      }
    }.resume()
  }

  override func serviceExtensionTimeWillExpire() {
    showPlaceholder()
    lock.withLock { session }?.invalidateAndCancel()
  }

  private func show(_ text: WakeText, access: HumPushKeychain.WakeAccess) {
    guard case let (handler, original, scope)? = take() else { return }
    guard let content = original.mutableCopy() as? UNMutableNotificationContent else {
      return publishPlaceholder(handler, original, scope: scope)
    }
    // A record with no code or title keeps the relay's heading, as Android does.
    if !text.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { content.title = text.title }
    content.body = text.body
    // expo-notifications hands a remote push's userInfo["body"] to JS as its
    // data; `tapTarget` in src/push/receive.ts reads these keys.
    var tap = ["hum_record_table": text.recordTable, "hum_record_id": text.recordId]
    if let siteId = text.siteId { tap["hum_site_id"] = siteId }
    if let code = text.code { tap["hum_record_code"] = code }
    if let approvalId = text.approvalId { tap["hum_approval_id"] = approvalId }
    content.userInfo["body"] = tap
    // The Keychain read is the last check before handing text to iOS.
    guard HumPushKeychain.wakeAccess() == access else {
      return publishPlaceholder(handler, original, scope: scope)
    }
    handler(content)
  }

  /// The relay's alert as it came, naming no record. There is no collapse ID
  /// (it would replace pushes that have text too), so this server's earlier
  /// marked placeholders go here, and only the first one since the person
  /// last opened or cleared one makes a sound.
  private func showPlaceholder() {
    guard case let (handler, content, scope)? = take() else { return }
    publishPlaceholder(handler, content, scope: scope)
  }

  private func publishPlaceholder(
    _ handler: @escaping (UNNotificationContent) -> Void, _ content: UNMutableNotificationContent, scope: String?
  ) {
    guard let scope else { return handler(content) }
    Placeholders.mark(&content.userInfo, scope: scope)
    let center = UNUserNotificationCenter.current()
    center.getDeliveredNotifications { delivered in
      let earlier = Placeholders.toReplace(
        delivered.map { (id: $0.request.identifier, userInfo: $0.request.content.userInfo) },
        scope: scope)
      if !earlier.isEmpty {
        center.removeDeliveredNotifications(withIdentifiers: earlier)
        content.sound = nil
      }
      handler(content)
    }
  }

  /// The handler and content once; whichever of the answer and the time limit comes second finds nothing.
  private func take() -> ((UNNotificationContent) -> Void, UNMutableNotificationContent, String?)? {
    lock.withLock {
      defer {
        handler = nil
        content = nil
      }
      guard let handler, let content else { return nil }
      return (handler, content, scope)
    }
  }
}

/// The push's Hum data, as `parsePushData` in packages/session/src/push-payload.ts reads it.
private struct Wake {
  let id: String
  let sealed: String?
  let scope: String?

  init?(_ userInfo: [AnyHashable: Any]) {
    guard let id = userInfo["hum_wake"] as? String,
      id.range(of: #"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"#, options: .regularExpression) != nil
    else { return nil }
    self.id = id
    let candidate = userInfo["hum_scope"] as? String
    scope = candidate.flatMap {
      $0.utf8.count == 64 && $0.range(of: #"^[0-9a-f]{64}$"#, options: .regularExpression) != nil ? $0 : nil
    }
    switch userInfo["hum_sealed"] {
    case nil, is NSNull:
      sealed = nil
    case let text as String where text.range(of: #"^[A-Za-z0-9_-]{1,3072}$"#, options: .regularExpression) != nil && text.utf8.count % 4 != 1:
      sealed = text
    default:
      return nil
    }
  }
}

/// What the push shows: the server's text and the record it opens, with the
/// record's site (a tap switches there first) and code when Hum sent them,
/// and the approval a waiting one's push opens (#1488).
private struct WakeText {
  let title: String
  let body: String
  let recordTable: String
  let recordId: String
  let siteId: String?
  let code: String?
  let approvalId: String?

  /// The authenticated plaintext repeats the packet's scope. It names an
  /// `approval_id` only for an approval that waits.
  init?(sealed data: Data, scope: String) {
    guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      json["scope"] as? String == scope
    else { return nil }
    self.init(text: json, record: json, approvalId: json["approval_id"])
  }

  /// `GET /api/push/wakes/:wakeId`: `{ wake_id, text: { title, body }, notification: { record_table, record_id, site_id, code, kind, approval_id, … } }`,
  /// only when it is for this wake. Every approval kind names its approval
  /// here; only one that waits opens it, and the others open the work order.
  init?(fetched data: Data, wakeId: String) {
    guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      json["wake_id"] as? String == wakeId,
      let text = json["text"] as? [String: Any],
      let record = json["notification"] as? [String: Any]
    else { return nil }
    self.init(
      text: text, record: record,
      approvalId: record["kind"] as? String == "approval_waiting" ? record["approval_id"] : nil)
  }

  /// A blank body or record is no text, as `decide` in src/push/receive.ts
  /// reads it; a missing or blank site, code or approval is none.
  private init?(text: [String: Any], record: [String: Any], approvalId: Any?) {
    guard let title = text["title"] as? String, let body = text["body"] as? String,
      let recordTable = record["record_table"] as? String, let recordId = record["record_id"] as? String,
      ![body, recordTable, recordId].contains(where: { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty })
    else { return nil }
    self.title = title
    self.body = body
    self.recordTable = recordTable
    self.recordId = recordId
    siteId = filled(record["site_id"])
    code = filled(record["code"])
    self.approvalId = filled(approvalId)
  }
}

private func filled(_ value: Any?) -> String? {
  guard let text = value as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
  return text
}

extension String {
  fileprivate var trimmingTrailingSlashes: String {
    var out = self
    while out.hasSuffix("/") { out.removeLast() }
    return out
  }
}
