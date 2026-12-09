import Foundation

// Drives modules/hum-push/extension/Placeholders.swift for push-placeholders.test.ts.
// Reads {"server": String, "delivered": [{"id": String, "userInfo": {...}}]} on stdin,
// prints the ids a new placeholder from that server replaces, then the marked
// userInfo of the new placeholder, as JSON.
let input = try! JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()) as! [String: Any]
let server = input["server"] as! String
let delivered = (input["delivered"] as! [[String: Any]]).map {
  (id: $0["id"] as! String, userInfo: $0["userInfo"] as! [AnyHashable: Any])
}
var marked: [AnyHashable: Any] = ["hum_wake": "w"]
Placeholders.mark(&marked, server: server)
let out: [String: Any] = [
  "replace": Placeholders.toReplace(delivered, server: server),
  "marked": Dictionary(uniqueKeysWithValues: marked.map { ("\($0.key)", $0.value) }),
]
FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: out, options: .sortedKeys))
