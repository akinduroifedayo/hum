import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { AuditAnswer } from "../src/audit/api.ts";
import {
  type AwayNotice,
  JOB_POLL_MS,
  watchAwayExport,
} from "../src/audit/away.ts";
import type { AuditExport } from "../src/audit/types.ts";

const job: AuditExport = {
  state: "preparing",
  id: "6f1c1a52-2b8e-4c39-9a64-1f6c7a0e5d11",
  count: 12_480,
  startedAt: "2026-12-03T09:40:00Z",
  finishedAt: null,
};
const site = "0d4f6f8e-9a51-4b1e-8c0a-3c2b7f1e9a22";

function watch(answers: AuditAnswer<AuditExport | null>[]) {
  const seen = {
    notices: [] as AwayNotice[],
    lost: [] as string[],
    done: 0,
    asks: 0,
  };
  const stop = watchAwayExport(
    {
      latestExport: async () => {
        seen.asks += 1;
        return answers.shift() ?? { kind: "unreachable" };
      },
    },
    { job, siteId: site },
    {
      notice: (n) => seen.notices.push(n),
      lost: (e) => seen.lost.push(e),
      done: () => {
        seen.done += 1;
      },
    },
  );
  return { seen, stop };
}

async function tick() {
  mock.timers.tick(JOB_POLL_MS);
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("audit export followed away from the trail (#74)", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setInterval"] }));
  afterEach(() => mock.timers.reset());

  it("asks at the trail's cadence and tells once when the same job is ready, with its site", async () => {
    const ready = {
      ...job,
      state: "ready" as const,
      finishedAt: "2026-12-03T09:46:00Z",
    };
    const { seen } = watch([
      { kind: "ok", value: job },
      { kind: "unreachable" },
      { kind: "ok", value: ready },
    ]);
    mock.timers.tick(JOB_POLL_MS - 1);
    await Promise.resolve();
    assert.equal(seen.asks, 0);
    await tick();
    await tick();
    assert.deepEqual(seen.notices, []);
    await tick();
    assert.deepEqual(seen.notices, [
      { kind: "ready", job: ready, siteId: site },
    ]);
    await tick();
    assert.equal(seen.asks, 3, "stops asking once told");
  });

  it("tells when the job couldn't be prepared", async () => {
    const failed = { ...job, state: "failed" as const };
    const { seen } = watch([{ kind: "ok", value: failed }]);
    await tick();
    assert.deepEqual(seen.notices, [
      { kind: "failed", job: failed, siteId: site },
    ]);
  });

  it("ends quietly for another job, an expired one, none, or a refusal", async () => {
    for (const answer of [
      { kind: "ok", value: { ...job, id: "other" } },
      { kind: "ok", value: { ...job, state: "expired" } },
      { kind: "ok", value: null },
      { kind: "refused", error: { error: "not_allowed" } },
    ] as AuditAnswer<AuditExport | null>[]) {
      const { seen } = watch([answer]);
      await tick();
      assert.deepEqual(seen.notices, []);
      assert.equal(seen.done, 1);
    }
  });

  it("hands a signed-out session to lost", async () => {
    const { seen } = watch([
      { kind: "refused", error: { error: "session_ended" } },
    ]);
    await tick();
    assert.deepEqual(seen.lost, ["session_ended"]);
    assert.equal(seen.done, 0);
  });

  it("stops when its owner stops it", async () => {
    const { seen, stop } = watch([]);
    stop();
    await tick();
    assert.equal(seen.asks, 0);
  });

  it("hands a preparing job to SignedIn when the trail closes, and SignedIn downloads through shareAuditCsv", () => {
    const screen = readFileSync(
      new URL("../src/audit/AuditTrailScreen.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      screen,
      /left\?\.state === "preparing"\) hand\(\{ job: left, siteId \}\)/,
    );
    const signedIn = readFileSync(
      new URL("../src/SignedIn.tsx", import.meta.url),
      "utf8",
    );
    assert.match(signedIn, /onAway=\{setAwayExport\}/);
    assert.match(signedIn, /\.download\(notice\.job\.id\)/);
    assert.match(signedIn, /await shareAuditCsv\(answer\.value\)/);
  });
});
