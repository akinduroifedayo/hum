import assert from "node:assert/strict";
import { it } from "node:test";
import {
  checkSessionStatus,
  observeSession,
  SESSION_CHECK_MS,
  type SessionStatus,
} from "../src/session-status.ts";

it("keeps the shell through an outage and signs out on the next idle background check", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const replies: SessionStatus[] = ["active", "unreachable", "session_ended"];
  const losses: string[] = [];
  const observer = observeSession({
    canCheck: () => true,
    check: async () => replies.shift() ?? "active",
    onLost: (reason) => losses.push(reason),
  });
  await Promise.resolve();
  t.mock.timers.tick(SESSION_CHECK_MS);
  await Promise.resolve();
  assert.deepEqual(losses, []);
  t.mock.timers.tick(SESSION_CHECK_MS);
  await Promise.resolve();
  assert.deepEqual(losses, ["session_ended"]);
  observer.stop();
});

it("rechecks on reconnect and discards a late reply after the screen closes", async () => {
  const replies: Array<(answer: SessionStatus) => void> = [];
  const losses: string[] = [];
  const observer = observeSession({
    canCheck: () => true,
    check: () => new Promise((resolve) => replies.push(resolve)),
    onLost: (reason) => losses.push(reason),
  });
  observer.wake();
  observer.wake();
  assert.equal(replies.length, 1);
  replies[0]?.("unreachable");
  await Promise.resolve();
  assert.equal(replies.length, 2);
  observer.stop();
  replies[1]?.("signed_out");
  await Promise.resolve();
  assert.deepEqual(losses, []);
});

it("requires an explicit session rejection to leave the shell", async () => {
  for (const error of ["signed_out", "session_ended"] as const) {
    assert.equal(
      await checkSessionStatus(async () =>
        Response.json({ error }, { status: 401 }),
      ),
      error,
    );
  }
  assert.equal(
    await checkSessionStatus(async () => new Response(null, { status: 204 })),
    "active",
  );
  assert.equal(
    await checkSessionStatus(
      async () => new Response("gateway", { status: 401 }),
    ),
    "unreachable",
  );
});
