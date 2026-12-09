import Foundation

class UNNotificationContent {
  var userInfo: [AnyHashable: Any] = [:]
  var title = "Hum"
  var body = "New activity in Hum"
  var sound: String? = "default"
  func mutableCopy() -> Any {
    let copy = UNMutableNotificationContent()
    copy.userInfo = userInfo
    copy.title = title
    copy.body = body
    copy.sound = sound
    return copy
  }
}
class UNMutableNotificationContent: UNNotificationContent {}
struct UNNotificationRequest {
  var identifier: String
  var content: UNNotificationContent
}
struct Delivered { var request: UNNotificationRequest }
class UNNotificationServiceExtension {
  func didReceive(_ request: UNNotificationRequest, withContentHandler: @escaping (UNNotificationContent) -> Void) {}
  func serviceExtensionTimeWillExpire() {}
}
class UNUserNotificationCenter {
  static let center = UNUserNotificationCenter()
  var delivered: [Delivered] = []
  var removed: [String] = []
  static func current() -> UNUserNotificationCenter { center }
  func getDeliveredNotifications(completion: ([Delivered]) -> Void) { completion(delivered) }
  func removeDeliveredNotifications(withIdentifiers ids: [String]) { removed = ids }
}
enum HumPushKeychain {
  struct WakeAccess: Equatable { let server: String; let token: String; let scope: String }
  static var access: WakeAccess?
  static var key: String?
  static func wakeAccess() -> WakeAccess? { access }
  static func sealedKey() -> String? { key }
}
class URLSessionConfiguration {
  static var ephemeral: URLSessionConfiguration { URLSessionConfiguration() }
  var timeoutIntervalForResource = 0.0
}
class URLSession {
  static var complete: ((Data?, URLResponse?, Error?) -> Void)?
  init(configuration: URLSessionConfiguration) {}
  func invalidateAndCancel() {}
  func dataTask(with request: URLRequest, completionHandler: @escaping (Data?, URLResponse?, Error?) -> Void) -> MockTask {
    URLSession.complete = completionHandler
    return MockTask()
  }
}
class MockTask { func resume() {} }

enum SealedBox {
  static var decode: (() throws -> String)?
  static func open(_ sealed: String, wakeId: String, with key: String) throws -> String {
    try decode!()
  }
}
