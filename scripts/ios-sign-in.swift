import CoreML
import Foundation
import Vision

guard CommandLine.arguments.count == 3,
      let expected = try? JSONDecoder().decode([String].self, from: Data(CommandLine.arguments[2].utf8)),
      !expected.isEmpty else {
  print("Usage: ios-sign-in <screenshot.png> <JSON array of expected phrases>")
  exit(2)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["en-US"]

do {
  // Hosted runners are virtual machines, so don't depend on their GPU.
  for (stage, devices) in try request.supportedComputeStageDevices {
    let cpu = devices.first { if case .cpu = $0 { true } else { false } }
    if let cpu { request.setComputeDevice(cpu, for: stage) }
  }
  let screenshot = URL(fileURLWithPath: CommandLine.arguments[1])
  try VNImageRequestHandler(url: screenshot).perform([request])
} catch {
  print("Couldn't read the screenshot: \(error)")
  exit(2)
}

let lines = (request.results ?? []).compactMap {
  $0.topCandidates(1).first?.string
}
let text = lines.joined(separator: " ")
let missing = expected.filter { !text.localizedCaseInsensitiveContains($0) }
if missing.isEmpty {
  print("The sign-in screen is showing.")
} else {
  print("Missing: \(missing.joined(separator: " | "))")
  print("On screen: \(text)")
  exit(1)
}
