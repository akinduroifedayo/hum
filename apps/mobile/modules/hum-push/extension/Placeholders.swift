import Foundation

/// iOS placeholders never pile up (#414, DESIGN.md "Placeholders never pile
/// up", design lead decision A on #615). There is no apns-collapse-id, since
/// it would also replace pushes that got their text. Instead the extension marks
/// each placeholder it finalises with the server it came from, and replaces
/// only that server's earlier marked placeholders, never a fetched or sealed
/// row and never another server's.
enum Placeholders {
  static let key = "hum_placeholder"

  /// Marks a placeholder's userInfo with its server ("" when the phone has no wake access).
  static func mark(_ userInfo: inout [AnyHashable: Any], server: String) {
    userInfo[key] = server
  }

  /// The delivered notifications a new placeholder from `server` replaces.
  static func toReplace(_ delivered: [(id: String, userInfo: [AnyHashable: Any])], server: String) -> [String] {
    delivered.filter { ($0.userInfo[key] as? String) == server }.map(\.id)
  }
}
