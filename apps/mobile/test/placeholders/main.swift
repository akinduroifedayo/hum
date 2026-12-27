import Foundation

let wake = "96400c0d-7651-4ca6-b46e-b06a3ab39fbe"
let a = String(repeating: "a", count: 64)
let b = String(repeating: "b", count: 64)
let server = "https://hum-a.example.test"
let access = HumPushKeychain.WakeAccess(server: server, token: "session-a", scope: a)
let newAccess = HumPushKeychain.WakeAccess(server: server, token: "session-new", scope: a)
let otherAccess = HumPushKeychain.WakeAccess(server: "https://hum-b.example.test", token: "session-b", scope: b)
let record = ["record_table": "work_order", "record_id": "row", "site_id": "site", "code": "WO-1234"]
let words = ["title": "WO-1234 Bearing check", "body": "Assigned to you"]
let data = try JSONSerialization.data(withJSONObject: [
  "wake_id": wake, "text": words, "notification": record,
])
let response = HTTPURLResponse(url: URL(string: server)!, statusCode: 200, httpVersion: nil, headerFields: nil)
func sealed(_ scope: String) throws -> String {
  var plaintext = words.merging(record) { first, _ in first }
  plaintext["scope"] = scope
  return String(decoding: try JSONSerialization.data(withJSONObject: plaintext), as: UTF8.self)
}

func request(_ id: String, scope: String? = nil, isSealed: Bool = false, isPlaceholder: Bool = false) -> UNNotificationRequest {
  let content = UNMutableNotificationContent()
  content.userInfo["hum_wake"] = wake
  content.userInfo["hum_scope"] = scope
  if isSealed { content.userInfo["hum_sealed"] = "c2VhbA" }
  if isPlaceholder { content.userInfo["hum_placeholder"] = scope }
  return UNNotificationRequest(identifier: id, content: content)
}

let center = UNUserNotificationCenter.current()
var shown: [UNNotificationContent] = []

func start(_ scope: String?, isSealed: Bool = false) -> NotificationService {
  URLSession.complete = nil
  center.removed = []
  shown = []
  let service = NotificationService()
  service.didReceive(request("new", scope: scope, isSealed: isSealed)) { shown.append($0) }
  return service
}

func generic() {
  precondition(shown.count == 1 && shown[0].title == "Hum" && shown[0].userInfo["body"] == nil)
}

switch CommandLine.arguments[1] {
case "fetch":
  HumPushKeychain.access = access
  _ = start(a)
  precondition(shown.isEmpty && URLSession.complete != nil)
  URLSession.complete?(data, response, nil)
  precondition(shown.count == 1 && shown[0].title == words["title"])
  precondition((shown[0].userInfo["body"] as? [String: String])?["hum_record_code"] == "WO-1234")
case "approval":
  // Only a waiting approval's push opens the approval. A fetched wake names it
  // for every approval kind; sealed text names it only for one that waits.
  HumPushKeychain.access = access
  HumPushKeychain.key = "test key"
  let plain = [
    "hum_record_table": "work_order", "hum_record_id": "row", "hum_site_id": "site", "hum_record_code": "WO-1234",
  ]
  let opens = plain.merging(["hum_approval_id": "approval"]) { first, _ in first }
  func check(_ expected: [String: String], _ what: String) {
    precondition(shown.count == 1 && shown[0].title == words["title"] && shown[0].body == words["body"], what)
    let tap = shown[0].userInfo["body"] as? [String: String]
    precondition(tap == expected, "\(what): \(String(describing: tap))")
  }
  let cases: [(kind: String?, approval: Any?, fetched: [String: String], sealed: [String: String])] = [
    ("approval_waiting", "approval", opens, opens),
    ("approval_waiting", nil, plain, plain),
    ("approval_waiting", " ", plain, plain),
    ("approval_waiting", 7, plain, plain),
    ("approval_waiting", NSNull(), plain, plain),
    ("approval_approved", "approval", plain, opens),
    ("approval_rejected", "approval", plain, opens),
    ("approval_reassigned", "approval", plain, opens),
    ("work_assigned", nil, plain, plain),
    (nil, nil, plain, plain),
  ]
  for (kind, approval, fetched, opened) in cases {
    let what = "\(kind ?? "no kind"), \(String(describing: approval))"
    var named: [String: Any] = record
    named["approval_id"] = approval
    var notification = named
    notification["kind"] = kind
    _ = start(a)
    URLSession.complete?(
      try JSONSerialization.data(withJSONObject: ["wake_id": wake, "text": words, "notification": notification]),
      response, nil)
    check(fetched, "fetched \(what)")
    // Sealed text carries no kind, so whatever approval it names is the one to open.
    let plaintext = named.merging(words) { first, _ in first }.merging(["scope": a]) { first, _ in first }
    SealedBox.decode = {
      String(decoding: try JSONSerialization.data(withJSONObject: plaintext), as: UTF8.self)
    }
    _ = start(a, isSealed: true)
    precondition(URLSession.complete == nil)
    check(opened, "sealed \(what)")
  }
case "fetch-session-change":
  for ending in [nil, newAccess, otherAccess] {
    HumPushKeychain.access = access
    _ = start(a)
    precondition(shown.isEmpty && URLSession.complete != nil)
    HumPushKeychain.access = ending
    URLSession.complete?(data, response, nil)
    generic()
  }
case "sealed":
  HumPushKeychain.access = access
  HumPushKeychain.key = "test key"
  SealedBox.decode = { try sealed(a) }
  _ = start(a, isSealed: true)
  precondition(URLSession.complete == nil && shown.count == 1 && shown[0].title == words["title"])
  SealedBox.decode = { try sealed(b) }
  _ = start(a, isSealed: true)
  precondition(shown.isEmpty && URLSession.complete != nil)
  URLSession.complete?(nil, nil, nil)
  generic()
  SealedBox.decode = {
    HumPushKeychain.access = nil
    return try sealed(a)
  }
  _ = start(a, isSealed: true)
  generic()
case "delayed-origin":
  HumPushKeychain.access = otherAccess
  center.delivered = [
    request("old-a", scope: a, isPlaceholder: true),
    request("current-b", scope: b, isPlaceholder: true),
    request("fetched-a", scope: a),
    request("sealed-a", scope: a, isSealed: true),
    request("legacy"),
  ].map { Delivered(request: $0) }
  _ = start(a, isSealed: true)
  generic()
  precondition(URLSession.complete == nil && center.removed == ["old-a"])
  precondition(shown[0].userInfo["hum_placeholder"] as? String == a && shown[0].sound == nil)
  for unknown in [nil, "https://hum-a.example.test", ""] {
    _ = start(unknown, isSealed: true)
    generic()
    precondition(URLSession.complete == nil && center.removed.isEmpty)
    precondition(shown[0].userInfo["hum_placeholder"] == nil && shown[0].sound == "default")
  }
case "expiry":
  HumPushKeychain.access = access
  let service = start(a)
  service.serviceExtensionTimeWillExpire()
  URLSession.complete?(data, response, nil)
  generic()
default:
  fatalError("unknown scenario")
}
