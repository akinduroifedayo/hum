import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  openMailPassword,
  openMailPayload,
  sealMailPassword,
  sealMailPayload,
} from "../src/mail-setup-secret.ts";
import { openValue, sealValue } from "../src/sealed-value.ts";

const KEY = randomBytes(32);

/** Mail's stored format, written out apart from the code under test. */
function stored(boundTo: string, value: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, nonce);
  cipher.setAAD(Buffer.from(boundTo));
  const sealed =
    cipher.update(value, "utf8", "base64") + cipher.final("base64");
  return `v1:${nonce.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${sealed}`;
}

function read(boundTo: string, value: string): string {
  const [version, nonce = "", tag = "", sealed = ""] = value.split(":");
  assert.equal(version, "v1");
  const open = createDecipheriv(
    "aes-256-gcm",
    KEY,
    Buffer.from(nonce, "base64"),
  );
  open.setAAD(Buffer.from(boundTo));
  open.setAuthTag(Buffer.from(tag, "base64"));
  return open.update(sealed, "base64", "utf8") + open.final("utf8");
}

test("mail opens what it stored before the cipher was shared, and writes the same format", () => {
  assert.equal(
    openMailPassword(KEY, "site", stored("hum-mail:site", "pässword")),
    "pässword",
  );
  assert.equal(
    openMailPayload(
      KEY,
      "site",
      "d1",
      stored("hum-mail:site:delivery:d1", "x"),
    ),
    "x",
  );
  assert.equal(
    read("hum-mail:site", sealMailPassword(KEY, "site", "pässword")),
    "pässword",
  );
  assert.equal(
    read("hum-mail:site:delivery:d1", sealMailPayload(KEY, "site", "d1", "x")),
    "x",
  );
});

test("a sealed value opens only with its key, in its place, unchanged", () => {
  const sealed = sealValue(KEY, "here", "value");
  assert.equal(openValue(KEY, "here", sealed), "value");
  assert.throws(() => openValue(KEY, "elsewhere", sealed));
  assert.throws(() => openValue(randomBytes(32), "here", sealed));
  assert.throws(() => openValue(KEY, "here", sealed.replace(/^v1/, "v2")));
  const parts = sealed.split(":");
  const shortTag = Buffer.from(parts[2] ?? "", "base64").subarray(0, 4);
  parts[2] = shortTag.toString("base64");
  assert.throws(() => openValue(KEY, "here", parts.join(":")));
});
