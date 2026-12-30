import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ApprovalDecision,
  type ApprovalItem,
  type ApprovalQueue,
  approvalPaths,
  parseApprovalItem,
  parseApprovalQueue,
} from "@hum/session";
import { approvalApi } from "../src/approvals/api.ts";
import * as approvalWords from "../src/approvals/copy.ts";
import {
  backFromReview,
  type ReviewOrigin,
  reviewFromOrder,
} from "../src/approvals/review.ts";
import { approvalStore, canAnswer } from "../src/approvals/store.ts";
import { inboxBadge, waitingRows } from "../src/inbox/notifications.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { stage } from "./draw-part.ts";
import { emptyInbox, NOW, ZONE } from "./inbox-1352.ts";
import {
  all,
  around,
  button,
  fieldNamed,
  has,
  inside,
  isTarget,
  paint,
  pressable,
  said,
  slot,
  tap,
  texts,
  words,
  write,
} from "./inbox-screen.ts";
import { device } from "./phone-screen.ts";
import { files, stands } from "./proposals-1352.ts";
import { frame } from "./yoga-style.ts";

test("only my approvals add to the neutral Inbox total", () => {
  const input = { unread: 1, requestsWaiting: 2, approvals: 4, needsReview: 0 };
  assert.deepEqual(inboxBadge(input), { count: 7, tone: "neutral" });
  assert.deepEqual(inboxBadge({ ...input, needsReview: 1 }), {
    count: 1,
    tone: "crimson",
  });
});

/** Every word and button a page shows. */
const spoken = (page: Parameters<typeof texts>[0]) => [
  ...texts(page).map(said),
  ...pressable(page).map((p) => p.props.label),
];
const at = new Date(NOW - 3600000).toISOString();
const backup = { id: "b", name: "Sky Reed" };
const rule = { id: "rule", name: "Large repairs" };
const role = { kind: "role" as const, role: "Supervisor" as const };
function item(id = "a", over: Record<string, unknown> = {}): ApprovalItem {
  return parseApprovalItem({
    approval_id: id,
    work_order: { id: `job-${id}`, title: `Repair pump ${id}`, code: "WO-30" },
    asset: { id: "pump", code: "P-1", name: "Cooling pump" },
    location: { id: "west", name: "West room" },
    asked_at: at,
    asked_by: { kind: "person", id: "p", name: "Rio Bell" },
    estimated_cost: 0,
    currency: "USD",
    started: null,
    emergency: false,
    ...asks(role, true, true),
    waits_for_me: true,
    version: 7,
    facts_version: `facts-${id}`,
    matched: null,
    readiness: [],
    state: "waiting",
    facts: {
      description: "The seal drips.",
      work_type: "corrective",
      priority: 2,
      urgency: "normal",
      finish_by: at,
      labour_hours: {
        estimated_hours: 2,
        planned_headcount: 1,
        labour_hours_override: null,
      },
      estimated_cost: 0,
      reserved_parts: { lines: [], amount: null, unpriced: 0 },
    },
    rule,
    you: {
      may_decide: true,
      as: "approver",
      own_request: false,
      barred_own_request: false,
    },
    reassign: null,
    decided: null,
    ended: null,
    history: [],
    ...over,
  });
}
type Approver = typeof role | { kind: "person"; id: string; name: string };
/** `asked`, and the `waits_for` and `backup` the server sends with it. */
function asks(approver: Approver, able: boolean, backupAble: boolean) {
  return {
    asked: {
      approver: { ...approver, can_decide: able },
      backup: { ...backup, can_decide: backupAble },
    },
    waits_for: able
      ? approver
      : backupAble
        ? { kind: "person", ...backup }
        : { kind: "nobody" },
    backup: able && backupAble ? backup : null,
  };
}
const decided: ApprovalDecision = {
  approval_id: "a",
  work_order_id: "job-a",
  decision: "rejected",
  reason: "Check seal size",
  by: backup,
  decided_as: "backup",
  at,
  rule,
  estimated_cost: 0,
  own_request: false,
  started_before: false,
};
const queue: ApprovalQueue = parseApprovalQueue({
  scope: "me",
  available: true,
  may_see_everyone: false,
  count: 2,
  oldest_asked_at: at,
  items: ["a", "b"].map((id) => item(id)),
});
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function setup(admin = false, refresh?: () => void) {
  const calls: { path: string; body: unknown }[] = [];
  const server = {
    get: (id: string): unknown => item(id),
    post: async () => Response.json({ decided }),
    list: (): unknown => ({ ...queue, may_see_everyone: admin }),
    refuse: false,
  };
  const api = approvalApi("https://plant.invalid", "key", {
    fetch: async (url, init) => {
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer key",
      );
      const path = url.slice("https://plant.invalid".length);
      if (path.endsWith("/similar-fixes"))
        return Response.json({
          currency: "USD",
          excludes_labour: true,
          asset_type: null,
          fixes: [],
        });
      if (path.endsWith("/brief"))
        return Response.json({ ai_on: false, ready: false, brief: null });
      calls.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      if (init.method === "POST") return server.post();
      if (path.includes("?"))
        return server.refuse
          ? Response.json({ error: "role_refused" }, { status: 403 })
          : Response.json(server.list());
      const result = server.get(path.split("/").at(-1) ?? "");
      return result instanceof Response ? result : Response.json(result);
    },
  });
  const store = approvalStore(api, "site", "me", refresh);
  store.setRoles([admin ? "Admin" : "Supervisor"]);
  const close = store.activate();
  store.connect(true);
  return { store, close, calls, server };
}
test("Approvals comes first, remains empty without a count and disappears without access", () => {
  const input = {
    held: ["Supervisor" as const],
    inbox: emptyInbox,
    requests: null,
    now: NOW,
  };
  const waits = { count: 2, oldest_at: at, oldest_age_seconds: 3600 };
  const rows = waitingRows({ ...input, approvals: waits });
  assert.equal(rows[0]?.id, "approvals");
  assert.equal(rows[0]?.tone, "neutral");
  assert.match(rows[0]?.sub ?? "", /2 waiting.*1 h/);
  const nothing = { count: 0, oldest_at: null, oldest_age_seconds: null };
  assert.equal(
    waitingRows({ ...input, approvals: nothing })[0]?.sub,
    "Nothing is waiting for your approval",
  );
  for (const approvals of [null, undefined])
    assert.ok(
      !waitingRows({ ...input, approvals }).some((r) => r.id === "approvals"),
    );
});
test("a stale answer reloads without replay, retaining the exact reason and the changed fields", async () => {
  const { store, calls, server } = setup();
  await store.queue();
  store.open("a");
  await tick();
  const before = store.state().item;
  assert.ok(before);
  const reason = "  Check the flange.\n🧰  ";
  store.draft("a", reason);
  server.get = () => ({
    ...before,
    estimated_cost: 5200,
    facts: { ...before.facts, estimated_cost: 5200 },
    facts_version: "new",
  });
  server.post = async () =>
    Response.json(
      {
        error: "approval_work_changed",
        changes: [{ field: "estimated_cost", by: backup, at }],
      },
      { status: 409 },
    );
  await store.send(before, { kind: "reject", reason });
  await tick();
  assert.equal(store.state().changes[0]?.field, "estimated_cost");
  assert.equal(store.state().item?.facts_version, "new");
  assert.equal(store.state().reason, reason);
  for (const platform of ["android", "ios"] as const) {
    const page = screen(store, platform)();
    const notice = texts(page).filter((part) =>
      said(part).includes("Sky Reed changed the estimated cost to $5,200"),
    );
    assert.equal(notice.length, 1);
    const line = notice[0];
    assert.ok(line);
    const regions = page.parts.filter(
      (part) => part.props.accessibilityLiveRegion === "polite",
    );
    assert.equal(regions.length, 1);
    assert.ok(regions[0] && has(regions[0], line));
    const reject = button(page, "Reject…");
    const approve = button(page, "Approve");
    const footer = around(page, reject, (part) => part.props.inset === 0);
    assert.ok(has(footer, line) && has(footer, approve));
    const box = frame(line.node);
    assert.ok(box.height > 0);
    assert.ok(box.y + box.height <= frame(reject.node).y);
    assert.ok(frame(reject.node).y < frame(approve.node).y);
    inside(page);
  }
  await store.send(before, { kind: "approve" });
  assert.deepEqual(
    calls.filter((c) => c.body),
    [
      {
        path: approvalPaths.decision("a"),
        body: {
          facts_version: "facts-a",
          decision: "rejected",
          reason: reason.trim(),
        },
      },
    ],
  );
  assert.equal(calls[0]?.path, approvalPaths.queue("site"));
});
test("a lost reply needs a read, never a second POST, and the first decision stands", async () => {
  const { store, calls, server } = setup();
  store.open("a");
  await tick();
  const before = store.state().item;
  assert.ok(before);
  server.post = async () => {
    throw new Error("connection lost");
  };
  const reason = "check";
  store.draft("a", reason);
  await Promise.all([
    store.send(before, { kind: "reject", reason }),
    store.send(before, { kind: "approve" }),
  ]);
  assert.ok(store.state().uncertain);
  server.get = () => ({
    ...item(),
    state: "rejected",
    decided,
    waits_for_me: false,
  });
  await store.load();
  assert.ok(store.state().uncertain);
  await store.load(true);
  assert.equal(store.state().item?.decided?.by.id, "b");
  assert.equal(store.state().reason, reason);
  assert.equal(calls.filter((c) => c.body).length, 1);
});
test("navigation and loss of permission invalidate late replies and cached items", async () => {
  const { store, server, calls, close } = setup();
  const slow = Promise.withResolvers<Response>();
  store.open("a");
  await tick();
  const first = store.state().item;
  assert.ok(first);
  server.post = () => slow.promise;
  const sent = store.send(first, { kind: "approve" });
  store.open("b");
  await tick();
  slow.resolve(Response.json({ decided }));
  assert.equal(await sent, false);
  assert.equal(store.state().item?.approval_id, "b");
  assert.deepEqual(calls[1]?.body, {
    decision: "approved",
    facts_version: "facts-a",
  });
  store.connect(false);
  store.open("b");
  assert.equal(store.state().item?.approval_id, "b");
  const offline = store.state().item;
  assert.ok(offline);
  await store.send(offline, { kind: "approve" });
  assert.equal(calls.length, 4);
  assert.equal(calls.at(-1)?.path, approvalPaths.queue("site"));
  store.connect(true);
  server.get = () => Response.json({ error: "role_refused" }, { status: 403 });
  await store.load();
  assert.equal(store.state().item, null);
  store.connect(false);
  store.open("b");
  assert.equal(store.state().item, null);
  close();
  assert.equal(store.state().id, null);
});
test("admin can reassign only a listed person using the approval version; barred people cannot decide", async () => {
  const { store, server, calls } = setup(true);
  server.get = () => ({
    ...item(),
    you: { ...item().you, barred_own_request: true },
    reassign: { people: [{ id: "new", name: "Mel Brook" }], rule: null },
  });
  server.post = async () =>
    Response.json({
      reassigned: {
        approval_id: "a",
        work_order_id: "job-a",
        version: 8,
        approver: { id: "new", name: "Mel Brook" },
      },
    });
  store.open("a");
  await tick();
  const row = store.state().item;
  assert.ok(row);
  await store.send(row, { kind: "approve" });
  await store.send(row, { kind: "reassign", person: "b" });
  await store.send(row, { kind: "reassign", person: "new" });
  assert.deepEqual(
    calls.filter((c) => c.body),
    [
      {
        path: approvalPaths.reassign("a"),
        body: { version: 7, approver_person_id: "new" },
      },
    ],
  );
});
function screen(
  store: ReturnType<typeof approvalStore>,
  platform: "ios" | "android" = "ios",
  copied: string[] = [],
  done: string[] = [],
  over: Record<string, unknown> = {},
) {
  const titles: string[] = [];
  const draw = stage("approvals/ApprovalScreen.tsx", "ApprovalScreen", {
    platform,
    fontScale: 2,
    more: [...files, "approvals/ApprovalEvidence.tsx"],
    extra: {
      ...stands,
      ...approvalWords,
      LargeTitle: ({ text }: { text: string }) => {
        titles.push(text);
        return null;
      },
      FlatList: device.FlatList,
      useTapGuard: () => false,
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
      canAnswer,
      filterOptions,
      Clipboard: { setString: (text: string) => copied.push(text) },
      PinnedActionBar: slot(),
    },
  });
  return () => {
    titles.length = 0;
    const view = draw({
      phone: { store, queue: store.state().queue },
      id: store.state().id,
      zone: ZONE,
      onOpen: () => {},
      onChanged: () => {},
      leave: (move: () => void) => move(),
      siteName: "Maple Works",
      onDone: (message: string) => done.push(message),
      onOrder: () => {},
      ...over,
    });
    if (!store.state().id)
      assert.deepEqual(titles, platform === "ios" ? ["Approvals"] : []);
    return view;
  };
}
for (const platform of ["ios", "android"] as const)
  test(
    platform +
      " queue and detail at 200%, reject and copy after the backup decides",
    async () => {
      const { store, server, calls } = setup();
      const copied: string[] = [];
      const done: string[] = [];
      const show = screen(store, platform, copied, done);
      await store.queue();
      const list = show();
      inside(list);
      const row = pressable(list).find((p) =>
        String(p.props.label).includes("Repair pump a"),
      );
      assert.ok(row);
      tap(row);
      await tick();
      const page = show();
      words(page, "The seal drips.");
      words(page, "Nobody can start this until you or Sky Reed approve it.");
      inside(page);
      for (const label of ["Approve", "Reject…", "Open work order"])
        isTarget(button(page, label), platform);
      store.connect(false);
      const offline = show();
      words(offline, "No signal");
      assert.ok(
        !pressable(offline).some(
          (p) => p.props.label === "Approve" || p.props.label === "Reject…",
        ),
      );
      tap(button(page, "Approve"));
      assert.equal(calls.filter((c) => c.body).length, 0);
      store.connect(true);
      assert.ok(!pressable(show()).some((p) => p.props.label === "Approve"));
      await store.load();
      tap(button(show(), "Reject…"));
      words(
        show(),
        "It goes back to the planners with your reason. It can’t start until someone changes it and you or Sky Reed approve it.",
      );
      tap(button(show(), "Reject"));
      words(show(), "Write a reason to reject.");
      const draft = `  ${"🧰".repeat(501)}\n`;
      write(fieldNamed(show(), "Reason"), draft);
      tap(button(show(), "Reject"));
      assert.equal(calls.filter((c) => c.body).length, 0);
      server.get = () => ({
        ...item(),
        state: "rejected",
        decided,
        waits_for_me: false,
      });
      await store.load();
      const lost = show();
      words(lost, "Sky Reed decided first");
      words(
        lost,
        "What you typed wasn’t sent. You can copy it before you go on.",
      );
      tap(button(lost, "Copy what I typed"));
      assert.deepEqual(copied, [draft]);
      assert.ok(!pressable(lost).some((p) => p.props.label === "Approve"));
      server.get = (id) => item(id);
      tap(button(lost, "Next approval"));
      await tick();
      assert.equal(store.state().id, "b");
      assert.equal(store.state().reason, "");
      server.post = async () =>
        Response.json({
          decided: {
            ...decided,
            approval_id: "b",
            work_order_id: "job-b",
            decision: "approved",
            reason: null,
          },
        });
      const approve = button(show(), "Approve");
      tap(approve);
      tap(approve);
      await tick();
      assert.deepEqual(done, ["Approved"]);
      assert.equal(calls.filter((c) => c.body).length, 1);
    },
  );

test("an Admin's full site list counts only their own and stranded approvals", async () => {
  const { store, server, calls } = setup(true);
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    ...item(String(i)),
    waits_for_me: i === 999,
    waits_for:
      i === 998
        ? { kind: "nobody" as const }
        : { kind: "person" as const, ...backup },
  }));
  server.list = () => ({
    scope: "everyone",
    available: true,
    may_see_everyone: true,
    count: 2,
    oldest_asked_at: at,
    items: rows,
  });
  await store.queue("everyone");
  assert.equal(calls[0]?.path, approvalPaths.queue("site", "everyone"));
  assert.equal(store.state().queue?.items.length, 1000);
  assert.equal(store.state().queue?.count, 2);
  store.open("999");
  await tick();
  const row = store.state().item;
  assert.ok(row);
  server.post = async () =>
    Response.json(
      {
        error: "approval_decided",
        decided: { ...decided, approval_id: "999", work_order_id: "job-999" },
      },
      { status: 409 },
    );
  await store.send(row, { kind: "approve" });
  assert.equal(store.state().item?.state, "rejected");
  assert.equal(store.state().item?.decided?.reason, "Check seal size");
});
test("a discarded session cannot bring back a pending read, a draft or offline facts", async () => {
  const { store, close } = setup();
  store.open("a");
  await tick();
  store.draft("a", "Do not carry across");
  const prior = store.state().item;
  assert.ok(prior);
  const reading = store.load();
  close();
  await reading;
  assert.equal(store.state().item, null);
  assert.equal(store.state().reason, "");
  assert.equal(await store.send(prior, { kind: "approve" }), false);
  store.activate();
  store.open("a");
  assert.equal(store.state().item, null);
});

test("losing the role mid-rejection keeps only the writer's words and drops older reads", async () => {
  const { store, calls } = setup();
  await store.queue();
  store.open("a");
  await tick();
  const before = store.state().item;
  assert.ok(before);
  const reason = "\n Check  size 🧰  ";
  store.draft("a", reason);
  const late = [store.queue(), store.load()];
  store.setRoles(["Viewer"]);
  await Promise.all(late);
  assert.equal(store.state().item, null);
  assert.equal(store.state().queue, null);
  assert.equal(store.state().reason, reason);
  assert.equal(await store.send(before, { kind: "reject", reason }), false);
  assert.equal(calls.filter((call) => call.body).length, 0);
});

test("Check again identifies my recorded rejection and retires just its draft", async () => {
  const { store, server } = setup();
  store.open("a");
  await tick();
  const row = store.state().item;
  assert.ok(row);
  const reason = "  Seal kit wrong  ";
  store.draft("a", reason);
  server.post = async () => new Response(null, { status: 503 });
  await store.send(row, { kind: "reject", reason });
  server.get = () => ({
    ...item(),
    state: "rejected",
    waits_for_me: false,
    decided: {
      ...decided,
      by: { id: "me", name: "Ari West" },
      reason: reason.trim(),
    },
  });
  await store.load(true);
  const page = screen(store)();
  words(page, "Rejected");
  assert.equal(store.state().reason, "");
  assert.ok(
    !pressable(page).some((p) => p.props.label === "Copy what I typed"),
  );
});
test("closing Reject keeps the Inbox dirty and Next waits for permission to discard", async () => {
  const { store } = setup();
  await store.queue();
  store.open("a");
  await tick();
  let changed = false;
  const moves: (() => void)[] = [];
  const show = screen(store, "ios", [], [], {
    onChanged: (value: boolean) => {
      changed = value;
    },
    leave: (move: () => void) => moves.push(move),
  });
  tap(button(show(), "Reject…"));
  write(fieldNamed(show(), "Reason"), "Still writing");
  tap(button(show(), "Go back"));
  tap(button(show(), "Next approval"));
  assert.equal(changed, true);
  assert.equal(store.state().id, "a");
  assert.equal(store.state().reason, "Still writing");
  assert.equal(moves.length, 1);
  moves[0]?.();
  assert.equal(store.state().id, "b");
});
test("a refused cursor only resets the affected site, preserves the draft and reloads", async () => {
  const { store, server } = setup();
  await store.queue();
  store.open("a");
  await tick();
  const before = store.state().item;
  store.draft("a", "Reason");
  store.refusedCursors(["other"]);
  assert.equal(store.state().item, before);
  server.get = () => ({ ...item(), version: 12 });
  store.refusedCursors(["site"]);
  assert.equal(store.state().item, null);
  assert.equal(store.state().queue, null);
  assert.equal(store.state().id, "a");
  assert.equal(store.state().reason, "Reason");
  await tick();
  assert.equal(store.state().item?.version, 12);
  assert.ok(store.state().queue);
});
test("an Admin outside the personal queue keeps seeing the item throughout refresh", async () => {
  const { store, server } = setup(true);
  server.get = () => ({
    ...item(),
    waits_for_me: false,
    you: { ...item().you, may_decide: false, as: null },
  });
  store.open("a");
  await tick();
  server.list = () => ({
    ...queue,
    may_see_everyone: true,
    items: [],
    count: 0,
  });
  const seen: (string | undefined)[] = [];
  store.subscribe(() => seen.push(store.state().item?.approval_id));
  await store.queue();
  await tick();
  assert.ok(seen.length > 0 && seen.every((id) => id === "a"));
});
test("a failed poll leaves Reject open, a failed reconnect still prevents deciding", async () => {
  const { store, server } = setup();
  store.open("a");
  await tick();
  const show = screen(store);
  tap(button(show(), "Reject…"));
  write(fieldNamed(show(), "Reason"), "In progress");
  server.get = () => new Response(null, { status: 503 });
  await store.load();
  assert.equal(store.state().failed, false);
  assert.equal(fieldNamed(show(), "Reason").props.value, "In progress");
  store.connect(false);
  store.connect(true);
  await store.load();
  assert.ok(store.state().failed);
});
test("a reply after Back re-reads the list without changing the open item", async () => {
  const { store, server } = setup();
  await store.queue();
  store.open("a");
  await tick();
  const row = store.state().item;
  assert.ok(row);
  const pending = Promise.withResolvers<Response>();
  server.post = () => pending.promise;
  const sent = store.send(row, { kind: "approve" });
  store.open(null);
  server.list = () => ({ ...queue, count: 1, items: queue.items.slice(1) });
  pending.resolve(
    Response.json({
      decided: { ...decided, decision: "approved", reason: null },
    }),
  );
  await sent;
  await tick();
  assert.equal(store.state().id, null);
  assert.equal(store.state().queue?.count, 1);
});
test("429 is a retryable read or an uncertain decision, never a revocation", async () => {
  const { store, server } = setup();
  await store.queue();
  store.open("a");
  await tick();
  const row = store.state().item;
  assert.ok(row);
  const limited = () =>
    Response.json({ error: "rate_limited" }, { status: 429 });
  server.get = limited;
  await store.load();
  assert.equal(store.state().denied, false);
  assert.equal(store.state().item, row);
  server.post = async () => limited();
  await store.send(row, { kind: "approve" });
  assert.ok(store.state().uncertain);
  assert.ok(store.state().queue);
});

test("changes show the refreshed amount and endings use site dates with or without an actor", () => {
  const row = item();
  row.facts.estimated_cost = 5200;
  const event = { at: "2026-12-23T14:40:00.000Z", by: backup };
  const { approvalChange, approvalEnd } = approvalWords;
  assert.equal(
    approvalChange({ ...event, field: "estimated_cost" }, row, "UTC"),
    "Sky Reed changed the estimated cost to $5,200 at 14:40.",
  );
  assert.equal(
    approvalEnd(
      { ...event, cause: "rule_off" },
      rule.name,
      "UTC",
      new Date(event.at),
    ),
    "Sky Reed switched off the rule “Large repairs” today, 14:40.",
  );
  assert.equal(
    approvalEnd(
      { ...event, cause: "cancelled", by: null },
      rule.name,
      "UTC",
      new Date("2026-12-24"),
    ),
    "The work order was cancelled on Wed 23 Dec, 14:40.",
  );
});

test("Review comes from this exact queue row, never a barred requester's role", async () => {
  const { store } = setup();
  await store.queue();
  assert.equal(store.review("job-a", "a"), "review");
  assert.equal(store.review("job-a", "b"), null);
  for (const admin of [false, true]) {
    const viewed = setup(admin);
    viewed.server.list = () => ({
      ...queue,
      may_see_everyone: admin,
      count: 0,
      items: queue.items.map((row) => ({ ...row, waits_for_me: false })),
    });
    await viewed.store.queue();
    assert.equal(viewed.store.review("job-a", "a"), admin ? "reassign" : null);
  }
});
test("why and readiness are on the saved approval", async () => {
  const { store, server } = setup();
  server.get = () => ({
    ...item(),
    readiness: [{ check: "parts_kitted", met: false }],
    matched: {
      work_type: null,
      place: null,
      cost_over: 5000,
      work: {
        estimated_cost: 5200,
        work_type: "corrective",
        asset: null,
        location: null,
      },
    },
  });
  store.open("a");
  await tick();
  store.connect(false);
  const page = screen(store)();
  words(page, "Why you’re asked");
  words(page, "Before it can start");
  words(page, "Parts kitted · Not met");
  words(page, "$5,200 was over $5,000.");
});

test("a saved match describes only the rule and work at the time, even for emergency urgency", () => {
  const row = item();
  row.facts.urgency = "emergency";
  assert.equal(
    approvalWords.decisionText(row, "me").foot,
    "Nobody can start this until you or Sky Reed approve it.",
  );
  assert.equal(approvalWords.matchedText(row), null);
  row.matched = {
    cost_over: 5000,
    place: null,
    work_type: null,
    work: {
      estimated_cost: 5200,
      asset: null,
      location: null,
      work_type: "corrective",
    },
  };
  assert.equal(approvalWords.matchedText(row), "$5,200 was over $5,000.");
});

for (const platform of ["ios", "android"] as const)
  test(
    platform +
      " Review, signal loss, guarded Back and return to the record offset",
    async () => {
      const { store, calls } = setup();
      await store.queue();
      const visits: ReviewOrigin[] = [];
      const review = reviewFromOrder(
        store,
        { kind: "page", id: "job-a", toPickList: true },
        "work",
        (move) => move(),
        (id, origin) => {
          assert.equal(id, "a");
          visits.push(origin);
        },
      );
      review.open("job-a", "a", "WO-30", 294);
      await tick();
      const origin = visits[0];
      assert.ok(origin);
      const show = screen(store, platform);
      const page = show();
      const approve = button(page, "Approve");
      store.connect(false);
      tap(approve);
      words(show(), "No signal");
      assert.ok(!calls.some((c) => c.body));
      store.connect(true);
      await store.load();
      tap(button(show(), "Reject…"));
      write(fieldNamed(show(), "Reason"), "Wrong seal");
      tap(button(show(), "Go back"));
      const pending: (() => void)[] = [];
      const returned: unknown[] = [];
      const bar = stage("shell/PhoneShell.tsx", "InboxBar", {
        platform,
        fontScale: 2,
      })({
        back: origin.code,
        title: "Approvals",
        background: "white",
        onBack: () =>
          pending.push(() =>
            backFromReview(origin, (page, tab) => returned.push(page, tab)),
          ),
      });
      const back = all(bar, "BackControl")[0];
      assert.ok(back);
      tap(back);
      assert.equal(store.state().reason, "Wrong seal");
      assert.equal(returned.length, 0);
      pending[0]?.();
      assert.deepEqual(returned, [
        { kind: "page", id: "job-a", offset: 294 },
        "work",
      ]);
      assert.equal(store.state().id, null);
      review.open("job-a", "a", "WO-30", 0);
      await tick();
      tap(button(show(), "Next approval"));
      backFromReview(origin, () => assert.fail("moved to another item"));
      assert.equal(store.state().id, "b");
    },
  );
test("decisions, refusals and a changed item reread work order approvals", async () => {
  for (const refusal of [false, true]) {
    let reads = 0;
    const { store, server } = setup(false, () => reads++);
    store.open("a");
    await tick();
    const row = store.state().item;
    assert.ok(row);
    if (refusal)
      server.post = async () =>
        Response.json({ error: "approval_reassigned" }, { status: 409 });
    await store.send(row, { kind: "reject", reason: "Check seal size" });
    assert.ok(reads > 0);
  }
  let reads = 0;
  const { store, server } = setup(false, () => reads++);
  store.open("a");
  await tick();
  server.get = () => ({ ...item(), version: 8 });
  await store.load();
  assert.equal(reads, 1);
});

const rio = { kind: "person" as const, id: "r", name: "Rio Bell" };
const bossRule = { ...rule, approver: { ...rio, can_decide: true } };
const as = (who: "approver" | "backup" | null, over = {}) => ({
  waits_for_me: who !== null,
  you: {
    may_decide: who !== null,
    as: who,
    own_request: false,
    barred_own_request: false,
    ...over,
  },
});
const rejectedLate =
  "The work carries on. Your reason goes on its record, and the planners are told.";
const rejectedHeld =
  "It goes back to the planners with your reason. It can’t start until someone changes it and you or Sky Reed approve it.";

test("only Hum's own emergency mark frees a start, and only while it waits", () => {
  const say = (over: Record<string, unknown>) =>
    approvalWords.decisionText(item("a", over), "me");
  assert.deepEqual(say({ emergency: false }), {
    foot: "Nobody can start this until you or Sky Reed approve it.",
    reject: rejectedHeld,
  });
  assert.deepEqual(say({ emergency: true }), {
    foot: "Emergency work doesn’t wait. You or Sky Reed decide this one.",
    reject: rejectedHeld,
  });
  assert.doesNotMatch(
    say({ emergency: true, state: "rejected" }).foot,
    /doesn’t wait/,
  );
  for (const [emergency, started] of [
    [false, "started"],
    [true, "emergency"],
  ])
    assert.deepEqual(say({ emergency, started }), {
      foot: "Work has started and carries on. Your answer goes on the record.",
      reject: rejectedLate,
    });
});

test("a rejection shows what it stops, for emergency and ordinary work", async () => {
  for (const emergency of [false, true])
    for (const started_before of [false, true]) {
      const { store, server } = setup();
      server.get = () =>
        item("a", {
          emergency,
          started: started_before
            ? emergency
              ? "emergency"
              : "started"
            : null,
          state: "rejected",
          ...as(null),
          waits_for: null,
          backup: null,
          decided: { ...decided, started_before },
        });
      store.open("a");
      await tick();
      const page = screen(store)();
      words(
        page,
        started_before
          ? "Work had already started, so it carries on."
          : "A planner changes it and submits it again on the web.",
      );
      assert.ok(!pressable(page).some((p) => p.props.label === "Approve"));
      assert.doesNotMatch(JSON.stringify(spoken(page)), /doesn’t wait/);
    }
});

test("only someone who can decide now is named as able to", () => {
  const { decisionText } = approvalWords;
  const pair = (other: string) =>
    `Nobody can start this until you or ${other} approve it.`;
  const alone = "Nobody can start this until you approve it.";
  for (const [approver, name] of [
    [rio, "Rio Bell"],
    [role, "any Supervisor"],
  ] as const) {
    const foot = (
      who: "approver" | "backup",
      able: boolean,
      backupAble: boolean,
    ) =>
      decisionText(
        item("a", { ...asks(approver, able, backupAble), ...as(who) }),
        who === "backup" ? "b" : "r",
      );
    assert.equal(foot("approver", true, true).foot, pair("Sky Reed"));
    assert.equal(foot("approver", true, false).foot, alone);
    assert.doesNotMatch(foot("approver", true, false).reject, /Sky Reed/);
    assert.equal(foot("backup", true, true).foot, pair(name));
    assert.equal(foot("backup", false, true).foot, alone);
  }
});

test("Why you’re asked keeps both names whoever can decide, and never says why not", async () => {
  for (const [approver, name] of [
    [rio, "Rio Bell"],
    [role, "Any Supervisor"],
  ] as const)
    for (const [able, backupAble] of [
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ] as const) {
      const { store, server } = setup(true);
      server.get = () =>
        item("a", {
          ...asks(approver, able, backupAble),
          ...as(null),
          reassign: { people: [], rule: null },
        });
      store.open("a");
      await tick();
      const show = screen(store);
      const page = show();
      const rows = all(page, "InfoRow");
      const detail = (label: string) =>
        rows.find((r) => r.props.label === label)?.props.detail;
      assert.equal(detail("Approver"), name);
      assert.equal(detail("Backup"), "Sky Reed");
      words(
        page,
        able
          ? `${name}${backupAble ? " or Sky Reed" : ""} decides this one.`
          : backupAble
            ? "Sky Reed decides this one."
            : "Nobody can decide this one. An Admin has to reassign it.",
      );
      tap(button(page, "Reassign…"));
      const sheet = JSON.stringify(spoken(show()));
      assert.equal(sheet.includes("Sky Reed stays the backup."), backupAble);
      assert.equal(sheet.includes("Sky Reed can already decide"), backupAble);
    }
});

test("someone barred by their own request reads who else decides", async () => {
  for (const [approver, able, who, line] of [
    [rio, false, "approver", "Sky Reed decides."],
    [rio, true, "backup", "Rio Bell decides."],
    [role, true, "approver", "another Supervisor or Sky Reed decides."],
  ] as const) {
    const { store, server } = setup();
    server.get = () =>
      item("a", {
        ...asks(approver, able, who === "approver"),
        ...as(null, { as: who, own_request: true, barred_own_request: true }),
      });
    store.open("a");
    await tick();
    const page = screen(store)();
    words(page, `You asked for this, so ${line}`);
    assert.ok(!pressable(page).some((p) => p.props.label === "Approve"));
  }
});

test("reassigning names who this one asks, and the rule as it is now", () => {
  const say = (over: Record<string, unknown>) =>
    approvalWords.reassignmentText(
      item("a", { ...as(null), ...over }),
      "Maple Works",
    );
  const people = [{ id: "new", name: "Mel Brook" }];
  const same = say({
    ...asks(rio, true, true),
    reassign: { people, rule: bossRule },
  });
  assert.equal(same.keep, "Rio Bell");
  assert.match(same.notice, /^Rio Bell is no longer asked\./);
  assert.equal(
    same.next,
    "Sky Reed stays the backup. The rule “Large repairs” doesn’t change, so the next one still goes to Rio Bell.",
  );
  // Nobody able, and the rule edited since it asked.
  const edited = say({
    ...asks(rio, false, false),
    reassign: {
      people,
      rule: {
        id: "rule",
        name: "Costly repairs",
        approver: { ...role, holders: 2 },
      },
    },
  });
  assert.equal(edited.keep, "Rio Bell");
  assert.equal(
    edited.next,
    "The rule “Costly repairs” doesn’t change, so the next one still goes to any Supervisor.",
  );
  const group = say({
    ...asks(role, true, true),
    reassign: { people, rule: null },
  });
  assert.equal(group.keep, "Supervisors");
  assert.match(
    group.notice,
    /^Supervisors at Maple Works are no longer asked\./,
  );
  assert.equal(group.next, "Sky Reed stays the backup.");
  assert.equal(
    say({ ...asks(rio, true, false), reassign: { people, rule: null } }).next,
    "",
  );
});

test("the facts keep the rule's name from when it asked", async () => {
  const { store, server } = setup(true);
  server.get = () =>
    item("a", {
      ...as(null),
      reassign: { people: [], rule: { ...bossRule, name: "Costly repairs" } },
    });
  store.open("a");
  await tick();
  const show = screen(store);
  const rows = all(show(), "InfoRow");
  assert.equal(
    rows.find((r) => r.props.label === "Rule")?.props.detail,
    "Large repairs",
  );
  tap(button(show(), "Reassign…"));
  words(
    show(),
    "Sky Reed stays the backup. The rule “Costly repairs” doesn’t change, so the next one still goes to Rio Bell.",
  );
});

test("access that ends leaves nothing of the approval on screen or in memory", async () => {
  const gone = [
    // Refused on the item, refused on the list, and the list no longer theirs.
    (s: ReturnType<typeof setup>) => {
      s.server.get = () =>
        Response.json({ error: "role_refused" }, { status: 403 });
      return s.store.load();
    },
    (s: ReturnType<typeof setup>) => {
      s.server.refuse = true;
      return s.store.queue();
    },
    (s: ReturnType<typeof setup>) => {
      s.server.get = () =>
        Response.json({ error: "role_refused" }, { status: 403 });
      s.server.list = () => ({
        ...queue,
        available: false,
        count: 0,
        oldest_asked_at: null,
        items: [],
      });
      return s.store.queue();
    },
    async (s: ReturnType<typeof setup>) => s.store.setRoles(["Technician"]),
  ];
  for (const end of gone) {
    const s = setup();
    const { store, server } = s;
    const secret = () =>
      item("a", {
        estimated_cost: 98765,
        history: [{ ...decided, reason: "Too dear for Sky" }],
      });
    server.get = secret;
    await store.queue();
    store.open("a");
    await tick();
    const row = store.state().item;
    assert.ok(row);
    // Leaves a change with its author's name in the state too.
    server.post = async () =>
      Response.json(
        {
          error: "approval_work_changed",
          changes: [{ field: "title", by: backup, at }],
        },
        { status: 409 },
      );
    store.draft("a", "My own words");
    await store.send(row, { kind: "reject", reason: "My own words" });
    await tick();
    assert.match(JSON.stringify(store.state()), /Sky Reed/);
    const show = screen(store);
    words(show(), "Repair pump a");
    const ending = end(s);
    // The very state the list's answer leaves, before any later read.
    const seen: string[] = [];
    store.subscribe(() => seen.push(JSON.stringify(store.state())));
    await ending;
    if (seen.length)
      assert.doesNotMatch(seen[0] ?? "", /Repair|Sky|Rio|Cooling|98765|dear/);
    await tick();
    const held = JSON.stringify(store.state());
    assert.doesNotMatch(held, /Repair|Sky|Rio|Cooling|98765|dear/);
    assert.equal(store.state().reason, "My own words");
    const page = JSON.stringify(spoken(show()));
    assert.match(page, /This approval is no longer available\./);
    assert.doesNotMatch(page, /Repair|Sky|Rio|Cooling|98,765|dear/);
    store.connect(false);
    store.open("a");
    assert.equal(store.state().item, null, "nothing kept to read offline");
  }
});

test("signal lost before or during an answer sends nothing more, then or after reconnecting", async () => {
  for (const during of [false, true]) {
    const { store, server, calls } = setup();
    await store.queue();
    store.open("a");
    await tick();
    const row = store.state().item;
    assert.ok(row);
    store.draft("a", "Wrong seal");
    const reply = Promise.withResolvers<Response>();
    server.post = () => reply.promise;
    const action = { kind: "reject", reason: "Wrong seal" } as const;
    if (!during) store.connect(false);
    const sent = store.send(row, action);
    if (during) store.connect(false);
    if (during) reply.reject(new Error("no signal"));
    assert.equal(await sent, false);
    const posts = () => calls.filter((c) => c.body).length;
    assert.equal(posts(), during ? 1 : 0);
    store.connect(true);
    // What the phone runs by itself when signal returns.
    await Promise.all([store.queue(), store.load()]);
    await tick();
    assert.equal(posts(), during ? 1 : 0);
    assert.equal(store.state().uncertain, during);
    assert.equal(store.state().reason, "Wrong seal");
    const page = screen(store)();
    if (during) {
      words(page, "Not sent. Hum doesn’t know if this was recorded.");
      assert.ok(!pressable(page).some((p) => p.props.label === "Approve"));
      tap(button(page, "Check again"));
      await tick();
      assert.equal(posts(), 1);
      assert.equal(store.state().reason, "Wrong seal");
    } else button(page, "Approve");
  }
});

test("the first decision stands, and my own repeated answer is no clash", async () => {
  for (const mine of [false, true]) {
    const { store, server, calls } = setup();
    await store.queue();
    store.open("a");
    await tick();
    const row = store.state().item;
    assert.ok(row);
    const reason = mine ? "Check seal size" : "Order the other seal";
    store.draft("a", reason);
    server.post = async () =>
      Response.json(
        {
          error: "approval_decided",
          decided: mine
            ? {
                ...decided,
                by: { id: "me", name: "Ari West" },
                decided_as: "approver",
              }
            : decided,
        },
        { status: 409 },
      );
    await store.send(row, { kind: "reject", reason });
    await tick();
    const copied: string[] = [];
    const page = screen(store, "ios", copied)();
    const text = JSON.stringify(spoken(page));
    assert.equal(text.includes("Sky Reed decided first"), !mine);
    assert.equal(text.includes("decided first"), !mine);
    assert.equal(text.includes("wasn’t sent"), !mine);
    if (!mine) {
      tap(button(page, "Copy what I typed"));
      assert.deepEqual(copied, [reason]);
    }
    assert.equal(calls.filter((c) => c.body).length, 1);
  }
});

for (const platform of ["android", "ios"] as const)
  for (const action of ["Approve", "Reject", "Reassign"] as const)
    test(`${platform} shows only ${action} as busy until its reply`, async () => {
      const { store, server, calls } = setup(true);
      server.get = () =>
        item("a", {
          reassign: { people: [{ id: "new", name: "Mel Brook" }], rule: null },
        });
      server.post = async () => {
        throw new Error("lost reply");
      };
      store.open("a");
      await tick();
      const show = screen(store, platform);
      if (action === "Reject") {
        tap(button(show(), "Reject…"));
        write(fieldNamed(show(), "Reason"), "Check the flange.");
      } else if (action === "Reassign") {
        tap(button(show(), "More"));
        tap(button(show(), "Reassign…"));
        tap(button(show(), "Mel Brook"));
      }
      const submit = button(show(), action);
      tap(submit);
      tap(submit);
      const pending = show();
      if (action !== "Approve") {
        const title =
          action === "Reject"
            ? "Reject this work order?"
            : "Reassign this approval?";
        const headings = texts(pending).filter((p) => said(p) === title);
        assert.equal(headings.length, 1);
        assert.equal(headings[0]?.props.accessibilityRole, "header");
      }
      assert.deepEqual(
        pressable(pending)
          .filter(
            (p) => (p.props.state as { busy?: boolean } | undefined)?.busy,
          )
          .map((p) => p.props.label),
        [action],
      );
      assert.equal(paint(pending, action, "light"), "filled");
      if (action !== "Approve")
        assert.notEqual(paint(pending, "Approve", "light"), "filled");
      for (const label of ["Approve", "Reject…", "More", action])
        assert.equal(button(pending, label).props.onPress, undefined);
      await tick();
      assert.equal(calls.filter((c) => c.body).length, 1);
      assert.ok(store.state().uncertain);
      assert.equal(store.state().pending, null);
      tap(button(show(), "Check again"));
      await tick();
      if (action === "Reassign") {
        tap(button(show(), "More"));
        tap(button(show(), "Reassign…"));
        assert.ok(button(show(), "Reassign").props.onPress);
      } else if (action === "Reject") {
        tap(button(show(), "Reject…"));
        assert.equal(
          fieldNamed(show(), "Reason").props.value,
          "Check the flange.",
        );
      }
      assert.equal(calls.filter((c) => c.body).length, 1);
    });

test("the queue and the item name the program whose words the work order keeps (#1475)", async () => {
  const LINE = { agent_name: "Line Watch", kind: "integration" };
  const { store, server } = setup();
  const theirs = item("a");
  const named = {
    ...theirs,
    work_order: { ...theirs.work_order, title_by: LINE },
    facts: { ...theirs.facts, description_by: LINE },
  };
  server.list = () => ({ ...queue, items: [named, item("b")] });
  server.get = (id) => (id === "a" ? named : item(id));
  await store.queue();
  const show = screen(store);
  const labels = pressable(show()).map((p) => String(p.props.label));
  assert.ok(
    labels.some((l) =>
      l.startsWith("Repair pump a · by Integration Line Watch, "),
    ),
    labels.join(" | "),
  );
  assert.ok(labels.some((l) => l.startsWith("Repair pump b, ")));
  assert.equal(texts(show()).filter((p) => said(p) === "Line Watch").length, 1);
  store.open("a");
  await tick();
  assert.equal(texts(show()).filter((p) => said(p) === "Line Watch").length, 2);
  store.open("b");
  await tick();
  assert.ok(!texts(show()).some((p) => said(p) === "Line Watch"));
});
