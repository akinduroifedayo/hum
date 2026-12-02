import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PLACEHOLDER_HEADERS } from "@hum/sync";
import { identityFromEnv, placeholderIdentity } from "../src/identity.ts";

const serverEntry = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "index.ts",
);

describe("placeholder identity (PLACEHOLDER, #64 removes)", () => {
  it("the server refuses to start with it in production", () => {
    const run = spawnSync(process.execPath, [serverEntry], {
      env: {
        ...process.env,
        HUM_PLACEHOLDER_IDENTITY: "1",
        NODE_ENV: "production",
        PORT: "0",
      },
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /HUM_PLACEHOLDER_IDENTITY=1 .* refusing to start/);
    assert.doesNotMatch(run.stdout, /listening/);
  });

  it("is off unless HUM_PLACEHOLDER_IDENTITY=1", () => {
    assert.equal(identityFromEnv({ NODE_ENV: "development" }), undefined);
    assert.equal(
      identityFromEnv({ HUM_PLACEHOLDER_IDENTITY: "1", NODE_ENV: "test" }),
      placeholderIdentity,
    );
  });

  it("reads the person and device from its headers, and nothing without both", () => {
    const headers = new Headers({
      [PLACEHOLDER_HEADERS.person]: "person:ada-tech",
      [PLACEHOLDER_HEADERS.device]: "phone-1",
    });
    assert.deepEqual(placeholderIdentity(headers), {
      person_id: "person:ada-tech",
      device_id: "phone-1",
    });
    headers.delete(PLACEHOLDER_HEADERS.device);
    assert.equal(placeholderIdentity(headers), null);
  });
});
