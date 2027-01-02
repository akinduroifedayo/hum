import assert from "node:assert/strict";
import { it } from "node:test";
import {
  checkSessionStatus,
  observeSession,
  SESSION_CHECK_MS,
  SESSION_LABOUR_HEADER,
  type SessionLoss,
  type SessionStatus,
} from "../src/session-status.ts";

it("keeps the shell through an outage and signs out on the next idle background check", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const replies: SessionStatus[] = ["active", "unreachable", "session_ended"];
  const losses: SessionLoss[] = [];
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
  const losses: SessionLoss[] = [];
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

it("reports the server unreachable through an outage and reachable once a check answers", async (t) => {
  const replies: Array<(answer: SessionStatus) => void> = [];
  const reach: boolean[] = [];
  const losses: SessionLoss[] = [];
  const observer = observeSession({
    canCheck: () => true,
    check: () => new Promise((resolve) => replies.push(resolve)),
    onLost: (reason) => losses.push(reason),
    onReachability: (reachable) => reach.push(reachable),
  });
  t.after(observer.stop);
  replies[0]?.("unreachable");
  await Promise.resolve();
  observer.wake();
  replies[1]?.("unreachable");
  await Promise.resolve();
  assert.deepEqual(reach, [false, false]);
  observer.wake();
  replies[2]?.("active");
  await Promise.resolve();
  assert.deepEqual(reach, [false, false, true]);
  observer.wake();
  replies[3]?.("session_ended");
  await Promise.resolve();
  assert.deepEqual(reach, [false, false, true]);
  assert.deepEqual(losses, ["session_ended"]);
});

it("counts a check that runs out of time as unreachable", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const reach: boolean[] = [];
  const observer = observeSession({
    canCheck: () => true,
    check: (signal) =>
      new Promise((resolve) =>
        signal.addEventListener("abort", () => resolve("active")),
      ),
    onLost: () => {},
    onReachability: (reachable) => reach.push(reachable),
  });
  t.mock.timers.tick(SESSION_CHECK_MS);
  await Promise.resolve();
  assert.deepEqual(reach, [false]);
  observer.stop();
});

it("reports nothing from a check that answers after the screen closes", async () => {
  const replies: Array<(answer: SessionStatus) => void> = [];
  const reach: boolean[] = [];
  const observer = observeSession({
    canCheck: () => true,
    check: () => new Promise((resolve) => replies.push(resolve)),
    onLost: () => {},
    onReachability: (reachable) => reach.push(reachable),
  });
  observer.stop();
  replies[0]?.("unreachable");
  await Promise.resolve();
  assert.deepEqual(reach, []);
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
  assert.equal(
    await checkSessionStatus(
      async () => new Response("bad gateway", { status: 502 }),
    ),
    "unreachable",
  );
});

it("reads a guest's ended access with its reason, and nothing else from the answer (#176)", async () => {
  const answer = (body: unknown) => () =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 401 }));
  assert.deepEqual(
    await checkSessionStatus(
      answer({ error: "guest_access_ended", reason: "last_work_closed" }),
    ),
    { guest_access_ended: "last_work_closed" },
  );
  assert.equal(
    await checkSessionStatus(
      answer({ error: "guest_access_ended", reason: "a work order title" }),
    ),
    "unreachable",
  );
});

it("takes an answer that also says something of labour as it always did (#1730)", async () => {
  assert.equal(
    await checkSessionStatus(
      async () =>
        new Response(null, {
          status: 204,
          headers: { [SESSION_LABOUR_HEADER]: "none" },
        }),
    ),
    "active",
  );
});
