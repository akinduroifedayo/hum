import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveApiBaseUrl } from "../src/config.ts";

describe("resolveApiBaseUrl", () => {
  it("uses 127.0.0.1 on iOS", () => {
    assert.equal(resolveApiBaseUrl("ios", undefined), "http://127.0.0.1:4000");
  });

  it("uses the emulator host alias on Android", () => {
    assert.equal(
      resolveApiBaseUrl("android", undefined),
      "http://10.0.2.2:4000",
    );
  });

  it("prefers EXPO_PUBLIC_API_URL and drops a trailing slash", () => {
    assert.equal(
      resolveApiBaseUrl("android", "http://192.168.1.20:4000/"),
      "http://192.168.1.20:4000",
    );
  });
});
