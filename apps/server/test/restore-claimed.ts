import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { createRestoreUploads, newUploadToken } from "../src/restore-upload.ts";

// Only for the small synthetic ZIP fixtures. The volume run streams from disk.
export async function sendExport(pool: Pool, path: string) {
  const partBytes = 1024 ** 2;
  const uploads = createRestoreUploads({
    pool,
    limits: {
      partBytes,
      uploads: 8,
      quotaBytes: 64 * partBytes,
      freeBytes: async () => 64 * partBytes,
    },
  });
  const token = newUploadToken();
  const bytes = await readFile(path);
  assert.ok((await uploads.start(token, bytes.length)).ok);
  for (let at = 0; at < bytes.length; at += partBytes)
    assert.ok(
      (await uploads.append(token, at, bytes.subarray(at, at + partBytes))).ok,
    );
  async function claim() {
    const answer = await uploads.claim(token);
    assert.ok(answer.ok);
    return answer.claimId;
  }
  return { uploads, token, claim };
}
