import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { isSealedKey, sealText } from "../../server/src/push-sealed.ts";

// The phone's sealed box (#414) on both platforms against the server's real
// sealText: Swift (CryptoKit, as the app and its notification service
// extension compile it) and Java (as Android runs it), each from a CLI harness.

const mobile = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const harnesses = path.join(mobile, "test/sealed-box");
const module = path.join(mobile, "modules/hum-push");

const onPath = (tool: string) =>
  spawnSync("/usr/bin/which", [tool]).status === 0;
const skip =
  process.platform !== "darwin"
    ? "needs macOS for CryptoKit"
    : !onPath("swiftc") || !onPath("javac") || !onPath("java")
      ? "needs swiftc, javac and java on PATH"
      : false;

const wakeId = "5b0e2c4a-9d1f-4e3b-8a6c-2f7d9e1b3c40";
const text = JSON.stringify({
  title: "WO-0142 Bearing noise — Línea 3",
  body: "Assigned to you · Priority 1",
  notification_id: "0c6f1d2e-3a4b-4c5d-9e8f-7a6b5c4d3e2f",
  record_table: "work_order",
  record_id: "8e7d6c5b-4a39-4281-b7c6-d5e4f3a2b1c0",
});

type Command = (args: string[]) => [string, ...string[]];

describe("sealed push text opens on the phone (#414)", { skip }, () => {
  let dir = "";
  const sides: Record<string, Command> = {
    Swift: (args) => [path.join(dir, "sealed-box"), ...args],
    Java: (args) => [
      "java",
      "-cp",
      dir,
      "com.hum.push.SealedBoxHarness",
      ...args,
    ],
  };

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-sealed-box-"));
    execFileSync("swiftc", [
      path.join(module, "ios/SealedBox.swift"),
      path.join(harnesses, "main.swift"),
      "-o",
      path.join(dir, "sealed-box"),
    ]);
    execFileSync("javac", [
      "-d",
      dir,
      path.join(module, "android/src/main/java/com/hum/push/SealedBox.java"),
      path.join(harnesses, "SealedBoxHarness.java"),
    ]);
  });

  after(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const call = (side: Command, args: string[]) => {
    const [command, ...rest] = side(args);
    return spawnSync(command, rest, { encoding: "utf8" });
  };
  const keygen = (side: Command) => {
    const out = call(side, ["keygen"]);
    assert.equal(out.status, 0, out.stderr);
    const [publicKey, privateKey] = out.stdout.trim().split(" ") as [
      string,
      string,
    ];
    return { publicKey, privateKey };
  };

  for (const [name, side] of Object.entries(sides)) {
    it(`${name}: makes a public key the server registers`, () => {
      const { publicKey } = keygen(side);
      assert.ok(isSealedKey(publicKey), publicKey);
      assert.notEqual(keygen(side).publicKey, publicKey);
    });

    it(`${name}: opens the server's sealed text with the kept key`, () => {
      const { publicKey, privateKey } = keygen(side);
      const out = call(side, [
        "open",
        privateKey,
        wakeId,
        sealText(publicKey, wakeId, text),
      ]);
      assert.equal(out.status, 0, out.stderr);
      assert.equal(out.stdout, text);
    });

    it(`${name}: refuses another wake, a changed byte and another key`, () => {
      const { publicKey, privateKey } = keygen(side);
      const sealed = sealText(publicKey, wakeId, text);
      const otherWake = wakeId.replace(/0$/, "1");
      assert.equal(
        call(side, ["open", privateKey, otherWake, sealed]).status,
        1,
      );

      const bytes = Buffer.from(sealed, "base64url");
      for (const at of [10, 70, 80, bytes.length - 1]) {
        const flipped = Buffer.from(bytes);
        flipped[at] = (flipped[at] as number) ^ 0x01;
        const out = call(side, [
          "open",
          privateKey,
          wakeId,
          flipped.toString("base64url"),
        ]);
        assert.equal(out.status, 1, `byte ${at}`);
      }

      const other = keygen(side);
      assert.equal(
        call(side, ["open", other.privateKey, wakeId, sealed]).status,
        1,
      );
    });
  }
});
