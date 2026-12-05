import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { mediaDigest, sha256, sha256Hex } from "../src/sha256.ts";

const nodeHex = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

describe("sha256 (#160)", () => {
  it("matches the FIPS 180-4 examples", () => {
    const text = (s: string) => new TextEncoder().encode(s);
    assert.equal(
      sha256Hex(text("")),
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    assert.equal(
      sha256Hex(text("abc")),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    assert.equal(
      sha256Hex(
        text("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
      ),
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("matches node:crypto at every padding boundary", () => {
    for (let n = 0; n <= 200; n++) {
      const data = randomBytes(n);
      assert.equal(sha256Hex(data), nodeHex(data), `length ${n}`);
    }
  });

  it("matches node:crypto on multi-megabyte input", () => {
    const data = randomBytes(5 * 1024 * 1024 + 17);
    assert.equal(sha256Hex(data), nodeHex(data));
  });

  it("digests a file as the hash of its parts' hashes, in order", () => {
    const parts = [randomBytes(1024), randomBytes(1024), randomBytes(5)];
    const expected = nodeHex(
      Buffer.concat(parts.map((p) => createHash("sha256").update(p).digest())),
    );
    assert.equal(mediaDigest(parts.map((p) => sha256(p))), expected);
    assert.notEqual(
      mediaDigest(parts.reverse().map((p) => sha256(p))),
      expected,
    );
  });
});
