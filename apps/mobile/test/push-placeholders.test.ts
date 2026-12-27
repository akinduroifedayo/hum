import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// iOS placeholders never pile up (#414, DESIGN.md "Placeholders never pile
// up", design lead decision A on #615): a new placeholder replaces only the
// same server's earlier marked placeholders, never a row with text and never
// another server's.

const mobile = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const skip =
  process.platform !== "darwin" ||
  spawnSync("/usr/bin/which", ["swiftc"]).status !== 0
    ? "needs swiftc on macOS"
    : false;

const extension = path.join(mobile, "modules/hum-push/extension");
const fixtures = path.join(mobile, "test/placeholders");

describe("iOS push attribution and publication (#414)", { skip }, () => {
  let dir = "";
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-placeholders-"));
    const source = path.join(dir, "NotificationService.swift");
    // Compile the real extension against the controlled notification, network
    // and keychain boundaries. It uses Foundation's real request and JSON types.
    fs.writeFileSync(
      source,
      fs
        .readFileSync(path.join(extension, "NotificationService.swift"), "utf8")
        .replace("import UserNotifications", "import Foundation"),
    );
    execFileSync("swiftc", [
      source,
      path.join(extension, "Placeholders.swift"),
      path.join(fixtures, "NotificationMocks.swift"),
      path.join(fixtures, "main.swift"),
      "-o",
      path.join(dir, "placeholders"),
    ]);
  });
  after(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const scenarios = {
    fetch: "publishes fetched text and tap data for the same session",
    approval:
      "passes a waiting approval's ID to the tap, and changes no other push",
    "fetch-session-change": "falls back when access changes during fetch",
    sealed: "rechecks access before publishing opened text",
    "delayed-origin": "uses the wake's origin and leaves unknown wakes generic",
    expiry: "publishes a placeholder only once if the fetch outlives expiry",
  };
  for (const [scenario, name] of Object.entries(scenarios)) {
    it(name, () => {
      execFileSync(path.join(dir, "placeholders"), [scenario]);
    });
  }
});
