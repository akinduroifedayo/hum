import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import {
  type ApprovalItem,
  NOTIFICATION_EVENTS,
  type NotificationEntry,
  type NotificationView,
  notificationWhat,
  parseApprovalItem,
  type Role,
} from "@hum/session";
import { approvalApi } from "../src/approvals/api.ts";
import * as approvalWords from "../src/approvals/copy.ts";
import { approvalStore, canAnswer } from "../src/approvals/store.ts";
import * as notifications from "../src/inbox/notifications.ts";
import {
  decide,
  notificationRequest,
  TAP_DATA_KEYS,
  type TapTarget,
  tapTarget,
} from "../src/push/receive.ts";
import { tapPlan } from "../src/push/tap.ts";
import { stage } from "./draw-part.ts";
import { NOW, ZONE } from "./inbox-1352.ts";
import { said, slot, texts } from "./inbox-screen.ts";
import { device } from "./phone-screen.ts";
import { files, stands } from "./proposals-1352.ts";
import { h, mount } from "./render-bar.ts";

// A tapped push for an approval that waits, and the words of the ones that
// were answered (#1488, #1523).

const MAPLE = { id: "site-1", code: "MAP01" };
const CEDAR = { id: "site-2", code: "CED02" };
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
};
const sent = (over: object = {}) => ({
  title: "WO-30 Repair pump",
  body: "Waiting for your approval. Asked by Ola Berg.",
  notification_id: "n1",
  record_table: "work_order",
  record_id: "job",
  site_id: MAPLE.id,
  code: "WO-30",
  ...over,
});
/** The tap an Android phone gives back for the push it posted. */
function tapOf(opened: object | null, fetched: object | null = null) {
  const shown = decide(
    { wakeId: "w1", sealed: null },
    opened && JSON.stringify(opened),
    fetched,
  );
  return tapTarget(notificationRequest(shown, "w1", false).content.data);
}
const place = (siteId = MAPLE.id) => ({
  siteId,
  sites: [MAPLE, CEDAR],
  rows: [],
  onPhone: () => true,
});

it("opens the approval a waiting one's push names, sealed or fetched, at its own site", () => {
  const { title, body, ...record } = sent({ approval_id: "approval" });
  const taps = [
    tapOf({ title, body, ...record }),
    tapOf(null, {
      wake_id: "w1",
      text: { title, body },
      notification: { ...record, id: "n1", kind: "approval_waiting" },
    }),
  ];
  for (const tap of taps) {
    assert.deepEqual(tapPlan(tap, place()).open, {
      kind: "approval",
      id: "approval",
    });
    // Another site opens first, and nothing of it before.
    assert.deepEqual(tapPlan(tap, place(CEDAR.id)), {
      switchSite: MAPLE.code,
      tab: "inbox",
      scrollToTop: false,
      open: null,
    });
  }
});

it("opens the work order for every other approval push, and for one with no approval in it", () => {
  const { title, body, ...record } = sent({ approval_id: "approval" });
  const taps: TapTarget[] = [
    "approval_approved",
    "approval_rejected",
    "approval_reassigned",
  ].map((kind) =>
    tapOf(null, {
      wake_id: "w1",
      text: { title, body },
      notification: { ...record, id: "n1", kind },
    }),
  );
  // An older Hum, and one that names no approval a phone can read.
  taps.push(tapOf(sent()), tapOf(sent({ approval_id: 7 })));
  for (const tap of taps) {
    const { open } = tapPlan(tap, place());
    assert.ok(open?.kind === "open" && open.table === "work_order");
    assert.equal(open.id, "job");
  }
});

it("opens nothing of an approval whose site isn't known to be open or theirs", () => {
  const top = {
    switchSite: null,
    tab: "inbox",
    scrollToTop: true,
    open: null,
  };
  // Access just given or just ended, and a push that names no site.
  for (const site_id of ["site-9", null, undefined, " "]) {
    const tap = tapOf(sent({ approval_id: "approval", site_id }));
    assert.deepEqual(tapPlan(tap, place()), top, String(site_id));
    // A record still opens at the open site.
    const record = tapPlan(tapOf(sent({ site_id })), place());
    assert.equal(record.open?.kind, "open", String(site_id));
  }
});

// Only a Mac compiles the extension, so its source is held to receive.ts here.
it("passes the same tap data on from the iPhone's extension, by the same rule", () => {
  const swift = readFileSync(
    new URL(
      "../modules/hum-push/extension/NotificationService.swift",
      import.meta.url,
    ),
    "utf8",
  )
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s+/g, " ");
  const show = swift.slice(
    swift.indexOf("var tap = ["),
    swift.indexOf('content.userInfo["body"] = tap'),
  );
  // The extension leaves the notification's own ID out.
  const { notification: _, ...keys } = TAP_DATA_KEYS;
  assert.deepEqual(
    [...show.matchAll(/"(hum_\w+)"/g)].map(([, key]) => key).sort(),
    Object.values(keys).sort(),
  );
  assert.ok(
    show.includes(
      `if let approvalId = text.approvalId { tap["${TAP_DATA_KEYS.approval}"] = approvalId }`,
    ),
  );
  assert.ok(swift.includes("self.approvalId = filled(approvalId)"));
  // Sealed text says it as sent; a fetched wake only for the one kind.
  assert.ok(
    swift.includes(
      'self.init(text: json, record: json, approvalId: json["approval_id"])',
    ),
  );
  const kind =
    /self\.init\( ?text: text, record: record, approvalId: record\["kind"\] as\? String == "(\w+)" \? record\["approval_id"\] : nil\)/.exec(
      swift,
    )?.[1];
  const { title, body, ...record } = sent({ approval_id: "approval" });
  const carries = Object.keys(NOTIFICATION_EVENTS).filter((each) => {
    const tap = tapOf(null, {
      wake_id: "w1",
      text: { title, body },
      notification: { ...record, id: "n1", kind: each },
    });
    return tap.kind === "record" && tap.approvalId === "approval";
  });
  assert.deepEqual(carries, [kind]);
});

const SECRET = "Fix the hidden pump";
const item = (over: object = {}): ApprovalItem =>
  parseApprovalItem({
    approval_id: "approval",
    work_order: { id: "job", title: SECRET, code: "WO-30" },
    asset: null,
    location: null,
    estimated_cost: 98765,
    currency: "USD",
    asked_by: { kind: "person", id: "ola", name: "Ola Berg" },
    asked_at: new Date(NOW - 3600000).toISOString(),
    started: null,
    emergency: false,
    state: "waiting",
    waits_for: { kind: "person", id: "me", name: "Kit Moss" },
    backup: { id: "sky", name: "Sky Reed" },
    asked: {
      approver: {
        kind: "person",
        id: "me",
        name: "Kit Moss",
        can_decide: true,
      },
      backup: { id: "sky", name: "Sky Reed", can_decide: true },
    },
    waits_for_me: true,
    version: 1,
    facts_version: "facts",
    rule: { id: "rule", name: "Large repairs" },
    matched: null,
    you: {
      as: "approver",
      may_decide: true,
      own_request: false,
      barred_own_request: false,
    },
    facts: {
      description: null,
      work_type: "corrective",
      priority: 2,
      urgency: "normal",
      finish_by: new Date(NOW).toISOString(),
      labour_hours: {
        estimated_hours: 2,
        planned_headcount: 1,
        labour_hours_override: null,
      },
      estimated_cost: 98765,
      reserved_parts: { lines: [], amount: null, unpriced: 0 },
    },
    readiness: [],
    decided: null,
    ended: null,
    history: [],
    reassign: null,
    ...over,
  });

/** The page the tap lands on, for whoever holds `token`. */
async function land(answer: () => Response, roles: Role[] = ["Supervisor"]) {
  const store = approvalStore(
    approvalApi("https://plant.invalid", "key", {
      fetch: async (url) =>
        url.includes("?")
          ? Response.json({ error: "role_refused" }, { status: 403 })
          : answer(),
    }),
    MAPLE.id,
    "me",
  );
  store.setRoles(roles);
  store.activate();
  store.connect(true);
  store.open("approval");
  await flush();
  const draw = stage("approvals/ApprovalScreen.tsx", "ApprovalScreen", {
    more: [...files, "approvals/ApprovalEvidence.tsx"],
    extra: {
      ...stands,
      ...approvalWords,
      LargeTitle: () => null,
      FlatList: device.FlatList,
      useTapGuard: () => false,
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
      canAnswer,
      Clipboard: { setString: () => {} },
      PinnedActionBar: slot(),
    },
  });
  const show = () =>
    texts(
      draw({
        phone: { store, queue: null },
        id: "approval",
        zone: ZONE,
        siteName: "Maple Works",
        onOpen: () => {},
        onChanged: () => {},
        leave: (move: () => void) => move(),
        onDone: () => {},
        onOrder: () => {},
      }),
    ).map(said);
  return { store, lines: show() };
}

it("lands on the approval while it waits, and says so when it isn't theirs any more", async () => {
  const waiting = await land(() => Response.json(item()));
  assert.ok(waiting.lines.join("\n").includes(SECRET));

  const refusals: [string, number, string, Role[]][] = [
    // Reassigned, never theirs, or tapped after another person signed in.
    ["approval_not_asked", 403, "a Supervisor", ["Supervisor"]],
    ["role_refused", 403, "no longer a Supervisor", ["Supervisor"]],
    ["not_found", 404, "gone, or another site's", ["Supervisor"]],
    ["not_found", 404, "a role that decides nothing", ["Technician"]],
  ];
  for (const [error, status, who, roles] of refusals) {
    const { lines, store } = await land(
      () => Response.json({ error, title: SECRET }, { status }),
      roles,
    );
    assert.deepEqual(lines, ["This approval is no longer available."], who);
    assert.equal(store.state().item, null, who);
  }
});

it("says a decided approval has its answer, and gives no way to answer it again", async () => {
  const { store, lines } = await land(() =>
    Response.json(
      item({
        state: "approved",
        waits_for: null,
        backup: null,
        waits_for_me: false,
        decided: {
          approval_id: "approval",
          work_order_id: "job",
          decision: "approved",
          reason: null,
          by: { id: "sky", name: "Sky Reed" },
          decided_as: "backup",
          at: new Date(NOW).toISOString(),
          rule: { id: "rule", name: "Large repairs" },
          estimated_cost: 98765,
          own_request: false,
          started_before: false,
        },
      }),
    ),
  );
  assert.equal(store.state().item?.state, "approved");
  assert.ok(lines.join("\n").includes("Sky Reed"));
  for (const gone of ["Approve", "Reject…"]) assert.ok(!lines.includes(gone));
});

it("asks before a tap leaves a half-written rejection, and keeps it", async () => {
  const { store } = await land(() => Response.json(item()));
  store.draft("approval", "Check the seal");
  const asks: { leave: () => void; stay: () => void }[] = [];
  let dropped = 0;
  let clear: unknown = null;
  const page = mount(
    {
      platform: "android",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    "approvals/ApprovalScreen.tsx",
    "Pair",
    {
      showDiscardSheet: (_: string, leave: () => void, stay: () => void) =>
        void asks.push({ leave, stay }),
    },
    ["shell/window-leave.ts"],
  );
  const press = (tap: object | null) =>
    page.show((named) => ({
      children: h(() => {
        type Hook = (...given: unknown[]) => unknown;
        (named("useLeaveForm") as Hook)(!!store.state().reason, null);
        clear = (named("useTapInTheClear") as Hook)(
          tap,
          { current: null },
          () => void dropped++,
        );
        return null;
      }),
    }));
  press(null);
  const tap = tapOf(sent({ approval_id: "another" }));
  press(tap);
  assert.equal(asks.length, 1);
  assert.equal(clear, null, "nothing opens while it asks");
  asks[0]?.stay();
  press(null);
  assert.equal(dropped, 1);
  assert.equal(store.state().reason, "Check the seal");
  press(tap);
  asks[1]?.leave();
  press(tap);
  assert.equal(clear, tap, "only once they choose to leave");
});

const grace = { name: "Grace Hall", role: "Supervisor" };
const ola = { name: "Ola Berg", role: "Planner" };
const entry = (
  kind: NotificationEntry["what"]["kind"],
  actor: NotificationEntry["actor"],
  params: NotificationEntry["what"]["params"] = {},
  at = "2026-12-02T20:10:00Z",
): NotificationEntry => ({
  what: { kind, key: kind, params },
  actor,
  at,
  comment_id: null,
});
const rowOf = (...items: NotificationEntry[]): NotificationView => {
  const [latest] = items;
  assert.ok(latest);
  return {
    ...latest,
    id: "n1",
    site_id: MAPLE.id,
    kind: latest.what.kind,
    record_table: "work_order",
    record_id: "job",
    code: "WO-30",
    title: "Repair pump",
    first_at: items.at(-1)?.at ?? latest.at,
    unread: true,
    update_count: items.length,
    items: items.length > 1 ? items : [],
  };
};
const read = (row: NotificationView) =>
  notifications.rowText(row, new Date(NOW), "UTC");
const rejected = { by: grace.name, reason: "Check the seal" };

it("names whoever answered once, in Hum's own words", () => {
  for (const [kind, params] of [
    ["approval_approved", { by: grace.name, can_start: true }],
    ["approval_rejected", rejected],
    ["approval_reassigned", { by: grace.name, to: "Sky Reed" }],
  ] as const) {
    const text = read(rowOf(entry(kind, grace, params)));
    assert.equal(text.what, notificationWhat(kind, params));
    assert.equal(text.what.split(grace.name).length, 2, kind);
    assert.equal(text.who, null);
  }
  // With nobody in the words, and for every other kind, the name stays.
  const bare = read(rowOf(entry("approval_rejected", grace)));
  assert.equal(bare.who, "Grace Hall, Supervisor");
  assert.equal(
    read(rowOf(entry("work_assigned", ola))).who,
    "Ola Berg, Planner",
  );
  assert.equal(read(rowOf(entry("work_due", null))).who, "Hum");
});

it("names nobody twice where a rejection and another update share a row", () => {
  const earlier = "2026-12-02T20:09:00Z";
  const no = entry("approval_rejected", grace, rejected);
  const cases: [string, NotificationView, string | null][] = [
    [
      "another person's",
      rowOf(no, entry("work_commented", ola, {}, earlier)),
      ola.name,
    ],
    ["their own", rowOf(no, entry("work_commented", grace, {}, earlier)), null],
    ["Hum's own", rowOf(no, entry("work_due", null, {}, earlier)), "Hum"],
    [
      "the rejection first",
      rowOf(entry("work_commented", ola), { ...no, at: earlier }),
      ola.name,
    ],
  ];
  for (const [what, row, who] of cases) {
    const text = read(row);
    assert.equal(text.who, who, what);
    const opened = row.items.map(
      (e) => notifications.entryText(e, new Date(NOW), "UTC").what,
    );
    const all = [text.who, ...opened].join("\n");
    assert.equal(all.split(grace.name).length, 2, what);
    // One row for both, and one count.
    assert.equal(row.update_count, 2);
    assert.match(text.what, /^2 updates · latest: /);
  }
});
