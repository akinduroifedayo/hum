import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { isSealedKey } from "../../server/src/push-sealed.ts";

// Android's sealed-text key store (#414) on a desktop JVM: SealedKeyStore.java
// as the app builds it, with stand-ins for the Android classes it touches
// (test/sealed-key-store) and an in-memory AndroidKeyStore.

const mobile = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const harness = path.join(mobile, "test/sealed-key-store");
const sources = path.join(mobile, "modules/hum-push/android/src/main/java");

const onPath = (tool: string) =>
  spawnSync("/usr/bin/which", [tool]).status === 0;
const skip =
  !onPath("javac") || !onPath("java") ? "needs javac and java on PATH" : false;

function javaFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".java"))
    .map((file) => path.join(dir, file));
}

describe("Android forgets the sealed-text key at sign-out (#414)", {
  skip,
}, () => {
  let dir = "";

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-sealed-key-store-"));
    execFileSync("javac", [
      "-d",
      dir,
      path.join(sources, "com/hum/push/SealedKeyStore.java"),
      path.join(sources, "com/hum/push/SealedBox.java"),
      ...javaFiles(harness),
    ]);
  });

  after(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const run = (...commands: string[]) => {
    const out = spawnSync(
      "java",
      ["-cp", dir, "com.hum.push.SealedKeyStoreHarness", ...commands],
      { encoding: "utf8" },
    );
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.trim().split("\n");
  };

  it("keeps one key until sign-out", () => {
    const [first, again, left] = run("key", "key", "left");
    assert.ok(isSealedKey(first ?? ""), first);
    assert.equal(again, first);
    assert.equal(
      left,
      "prefs=[sealed_private_key, sealed_public_key] keystore=[hum.push.wrap]",
    );
  });

  it("leaves nothing behind once cleared", () => {
    const [, cleared, left] = run("key", "clear", "left");
    assert.equal(cleared, "cleared");
    assert.equal(left, "prefs=[] keystore=[]");
  });

  it("makes a new key after sign-out", () => {
    const [first, , second] = run("key", "clear", "key");
    assert.ok(isSealedKey(second ?? ""), second);
    assert.notEqual(second, first);
  });

  it("clears a phone that never made a key", () => {
    assert.deepEqual(run("clear", "left"), ["cleared", "prefs=[] keystore=[]"]);
  });
});
