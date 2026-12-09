import assert from "node:assert/strict";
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

const server = "https://hum.example.test";
const placeholder = (id: string, from: string) => ({
  id,
  userInfo: { hum_wake: id, hum_placeholder: from },
});
const withText = (id: string) => ({
  id,
  userInfo: {
    hum_wake: id,
    body: { hum_record_table: "work_order", hum_record_id: "r1" },
  },
});

describe("an iOS placeholder replaces only its server's placeholders (#414)", { skip }, () => {
  let dir = "";
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-placeholders-"));
    execFileSync("swiftc", [
      path.join(mobile, "modules/hum-push/extension/Placeholders.swift"),
      path.join(mobile, "test/placeholders/main.swift"),
      "-o",
      path.join(dir, "placeholders"),
    ]);
  });
  after(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const run = (from: string, delivered: object[]) =>
    JSON.parse(
      execFileSync(path.join(dir, "placeholders"), {
        input: JSON.stringify({ server: from, delivered }),
        encoding: "utf8",
      }),
    ) as { replace: string[]; marked: Record<string, unknown> };

  it("marks the new placeholder with its server", () => {
    assert.equal(run(server, []).marked.hum_placeholder, server);
  });

  it("replaces the same server's earlier placeholders", () => {
    assert.deepEqual(
      run(server, [placeholder("a", server), placeholder("b", server)]).replace,
      ["a", "b"],
    );
  });

  it("keeps fetched or sealed rows and other servers' placeholders", () => {
    const delivered = [
      withText("t"),
      placeholder("other", "https://other.example.test"),
      { id: "unmarked", userInfo: { hum_wake: "unmarked" } },
      placeholder("mine", server),
    ];
    assert.deepEqual(run(server, delivered).replace, ["mine"]);
  });
});
