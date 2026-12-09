import Foundation

// Drives modules/hum-push/ios/SealedBox.swift for push-sealed-box.test.ts:
//   keygen                         prints "<public key> <private key bytes, base64url>"
//   open <private> <wake> <sealed> prints the text; exits 1 when it doesn't open
let args = CommandLine.arguments
do {
  switch args.dropFirst().first {
  case "keygen":
    let key = SealedBox.makeKey()
    print(SealedBox.publicKey(key), SealedBox.base64url(SealedBox.keyBytes(key)))
  case "open" where args.count == 5:
    guard let bytes = SealedBox.data(base64url: args[2]) else { exit(2) }
    let text = try SealedBox.open(args[4], wakeId: args[3], with: SealedBox.restoreKey(bytes))
    FileHandle.standardOutput.write(Data(text.utf8))
  default:
    exit(2)
  }
} catch {
  exit(1)
}
