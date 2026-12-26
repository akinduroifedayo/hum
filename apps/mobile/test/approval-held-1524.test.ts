import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import type { Json, SyncedRow } from "@hum/sync";
import {
  evidence,
  item,
  listed,
  off,
  unlaboured,
  work,
} from "./approvals-scene.ts";
import { approverPhone, CEDAR, MAPLE, type Phone } from "./approver-phone.ts";
import { platforms } from "./draw-part.ts";
import {
  all,
  has,
  pressable,
  screen as read,
  said,
  words,
} from "./inbox-screen.ts";
import type { Drawn } from "./render-bar.ts";

// Similar past fixes on an approval, from the phone's own records (#1524 over
// #1516's lookup): the shipped lookup over a real phone database, drawn by the
// shipped screen. Only what Hum answers is a stand-in.

const NOTHING =
  "No similar work was fetched to this phone. Hum looks again when you’re back.";
const NONE_HELD =
  "No earlier work on this asset is on this phone. Hum looks again when you’re back.";
const HELD = "Showing earlier work on this asset that this phone holds.";
/** Every amount in what Hum sends here, and every way it is said. */
const money = /["$](412|226|186)\b|in all|in parts|excluding labour|\$[1-9]/;

const NAMES = [
  ...["pump", "fan", "west", "east", "me", "job-a", "job-b", "job-c"],
  ...["wo-1", "wo-2", "wo-3", "wo-4", "wo-9", "cedar-1", "time-1"],
];
const ID = (name: string) => {
  const at = NAMES.indexOf(name);
  assert.ok(at >= 0, name);
  return `00000000-0000-4000-8000-0000000001${String(at).padStart(2, "0")}`;
};
/** The approval as Hum sends it, for the work order of that name. */
const waiting = (id: string, over: Record<string, unknown> = {}) =>
  item(id, {
    work_order: {
      id: ID(`job-${id}`),
      title: `Repair pump ${id}`,
      code: "WO-30",
    },
    asset: { id: ID("pump"), code: "P-1", name: "Cooling pump" },
    location: { id: ID("west"), name: "West room" },
    ...over,
  });
/** An approver whose Hum has approvals for the work orders below. */
function phone(t: TestContext, start?: Parameters<typeof approverPhone>[1]) {
  const p = approverPhone(t, start);
  p.hum.item = (id) => waiting(id);
  return p;
}

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});
const job = (name: string, over: Record<string, Json> = {}) =>
  row("work_order", {
    id: ID(name),
    site_id: MAPLE.id,
    code: name.toUpperCase(),
    asset_id: ID("pump"),
    location_id: ID("west"),
    title: `Held ${name}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "closed",
    status_since: "2026-08-12T15:00:00.000Z",
    urgency: "normal",
    priority: 2,
    priority_overridden: false,
    target_from: "2026-08-10T07:00:00.000Z",
    finish_by: "2026-08-16T07:00:00.000Z",
    created_by: "p",
    created_at: "2026-08-10T07:00:00.000Z",
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    ...over,
  });
/** The work order an approval waits on. */
const open = (id: string, over: Record<string, Json> = {}) =>
  job(`job-${id}`, { status: "approved", ...over });

const panel = (d: Drawn) =>
  all(d, "Panel").find((p) =>
    all(d, "HumText").some(
      (words) => has(p, words) && /^Similar past fixes/.test(said(words)),
    ),
  ) ?? assert.fail("no similar work");
/** The past fixes drawn, as a screen reader meets them. */
const fixes = (d: Drawn) => {
  const box = panel(d);
  return pressable(d)
    .filter((p) => has(box, p))
    .map((p) => String(p.props.label));
};
const heldCodes = (d: Drawn) =>
  fixes(d).map((label) => /Held ([\w-]+)/.exec(label)?.[1]);
/** The panel's own heading, with its count if it has one. */
const heading = (d: Drawn) =>
  read(d).find((line) => line.startsWith("Similar past fixes"));
/** No amount or brief is drawn, nor kept anywhere in the store. */
function noMoney(p: Phone, d = p.page()) {
  assert.deepEqual(
    read(d).filter((line) => money.test(line) || line === "Brief"),
    [],
  );
  assert.doesNotMatch(JSON.stringify(p.store().state()), money);
  for (const label of fixes(d)) assert.doesNotMatch(label, money);
}
/** Nothing of the lookup is kept: it is read as it is drawn. */
const notKept = (p: Phone) =>
  assert.doesNotMatch(JSON.stringify(p.store().state()), /Held /);

/** An approval opened with no signal, whose evidence never came. */
async function unread(
  t: TestContext,
  rows: SyncedRow[],
  start: Parameters<typeof approverPhone>[1] = {},
) {
  const p = phone(t, start);
  p.pull(rows);
  p.hum.hold = (path) => /evidence|brief/.test(path);
  await p.show();
  await p.pick("a");
  await p.show({ online: false });
  assert.equal(listed(p.store().state()), "missing");
  return p;
}

test("with no signal and nothing fetched, the phone's own earlier work shows, and says its limit", async (t) => {
  const p = await unread(t, [
    open("a"),
    job("wo-1"),
    job("wo-2", { status_since: "2026-08-13T15:00:00.000Z" }),
    job("wo-3", { asset_id: ID("fan") }),
    job("wo-4", { status: "in_progress" }),
    row("work_order_time", {
      id: ID("time-1"),
      site_id: MAPLE.id,
      work_order_id: ID("wo-1"),
      person_id: ID("me"),
      kind: "manual",
      started_at: "2026-08-12T10:00:00.000Z",
      ended_at: "2026-08-12T13:20:00.000Z",
      hold_id: null,
      created_by: "p",
      created_at: "2026-08-12T13:20:00.000Z",
    }),
    row("work_order_closeout", {
      id: ID("wo-1"),
      site_id: MAPLE.id,
      problem: { key: "leaking", text: "Held wo-1 leaking" },
      cause: { key: "worn", text: "Worn seal" },
      remedy: { key: "replaced", text: "Seal replaced" },
      parts_used: [{ name: "Shaft seal", quantity: 1 }],
      confirmed_at: null,
      confirmed_by: null,
    }),
  ]);
  const page = p.page();
  assert.deepEqual(heldCodes(page), ["wo-2", "wo-1"]);
  words(page, "Similar past fixes 2");
  words(page, HELD);
  words(page, "Closed without notes");
  words(page, "Worn seal");
  words(page, "1 × Shaft seal");
  words(page, "3 h 20 min");
  assert.ok(!read(page).includes(NOTHING));
  noMoney(p, page);
  notKept(p);

  // Named by its type, others like it are said to need signal.
  words(
    p.page("ios", { typeName: () => "Conveyor" }),
    "Showing earlier work on this conveyor that this phone holds. Work on others like it needs a connection.",
  );
});

test("each past fix opens its own record, and the same approval is there on Back", async (t) => {
  const p = await unread(t, [open("a"), job("wo-1"), job("wo-2")]);
  const opened: string[][] = [];
  const page = p.page("ios", {
    onOrder: (...order: string[]) => opened.push(order),
  });
  const box = panel(page);
  for (const part of pressable(page).filter((x) => has(box, x)))
    (part.props.onPress as () => void)();
  assert.deepEqual(opened, [
    [ID("wo-2"), "WO-2"],
    [ID("wo-1"), "WO-1"],
  ]);
  await p.show();
  assert.deepEqual(p.nav.at, { siteId: MAPLE.id, id: "a" });
  assert.equal(p.store().state().item?.approval_id, "a");
  assert.deepEqual(heldCodes(p.page()), ["wo-2", "wo-1"]);
});

test("what this phone can't say, it doesn't: no record, nothing held, or another machine", async (t) => {
  for (const [name, rows, said] of [
    ["the work order isn't here", [job("wo-1")], NOTHING],
    ["nothing earlier is here", [open("a")], NONE_HELD],
    [
      "it moved to another machine",
      [
        open("a", { asset_id: ID("fan") }),
        job("wo-1", { asset_id: ID("fan") }),
      ],
      NOTHING,
    ],
  ] as const)
    await t.test(name, async (t) => {
      const p = await unread(t, [...rows]);
      const page = p.page();
      assert.deepEqual(fixes(page), []);
      words(page, said);
      words(page, "Similar past fixes");
      assert.ok(
        !read(page).some((line) => /finished yet|Nothing complete/.test(line)),
      );
    });
  await t.test("work at a place", async (t) => {
    const p = phone(t);
    p.hum.item = (id) => waiting(id, { asset: null });
    p.pull([
      open("a", { asset_id: null }),
      job("wo-1", { asset_id: null }),
      job("wo-2", { asset_id: null, location_id: ID("east") }),
      job("wo-3"),
    ]);
    p.hum.hold = (path) => /evidence|brief/.test(path);
    await p.show();
    await p.pick("a");
    await p.show({ online: false });
    assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
    words(
      p.page(),
      "Showing earlier work on this location that this phone holds.",
    );
  });
});

test("fetched evidence wins, and with signal nothing changes", async (t) => {
  const rows = [open("a"), job("wo-1")];
  await t.test("fetched", async (t) => {
    const p = phone(t);
    p.pull(rows);
    await p.show();
    await p.pick("a");
    await p.show({ online: false });
    assert.deepEqual(listed(p.store().state()), ["WO-1"]);
    const page = p.page();
    assert.equal(fixes(page).length, 1);
    assert.match(fixes(page)[0] ?? "", /^Seal leak 1/);
    assert.ok(read(page).some((line) => /412/.test(line)));
  });
  await t.test("fetched, and there was none", async (t) => {
    const p = phone(t);
    p.pull(rows);
    p.hum.evidence = (id) => evidence(id);
    p.hum.brief = () => off;
    await p.show();
    await p.pick("a");
    await p.show({ online: false });
    assert.deepEqual(fixes(p.page()), []);
    words(p.page(), "No similar work finished yet");
  });
  await t.test("loading, then failed", async (t) => {
    const p = phone(t);
    p.pull(rows);
    p.hum.hold = (path) => path.endsWith("/evidence");
    // An answer about other facts, twice, is one Hum couldn't give.
    p.hum.evidence = (id) => evidence(id, { facts_version: "newer" });
    await p.show();
    await p.pick("a");
    assert.equal(listed(p.store().state()), "loading");
    assert.deepEqual(fixes(p.page()), []);
    assert.equal(heading(p.page()), "Similar past fixes");
    await p.release();
    await p.show();
    assert.equal(listed(p.store().state()), "failed");
    const page = p.page();
    assert.deepEqual(fixes(page), ["Try again"]);
    words(page, "Couldn’t look for similar work");
    assert.equal(heading(page), "Similar past fixes");
    assert.ok(!read(page).some((line) => /Held|this phone/.test(line)));
  });
});

test("a late answer never mixes with the lookup", async (t) => {
  const rows = [open("a"), job("wo-1")];
  await t.test("after the signal goes", async (t) => {
    const p = await unread(t, rows);
    await p.release();
    assert.equal(listed(p.store().state()), "missing");
    assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
    noMoney(p);
  });
  await t.test("back, with the approval itself still being read", async (t) => {
    const p = await unread(t, rows);
    p.hum.hold = (path) => path.endsWith("/a");
    await p.show({ online: true });
    assert.equal(listed(p.store().state()), "missing");
    assert.deepEqual(fixes(p.page()), []);
    assert.equal(heading(p.page()), "Similar past fixes");
  });
  await t.test("after it comes back", async (t) => {
    const p = await unread(t, rows);
    await p.show({ online: true });
    assert.equal(listed(p.store().state()), "loading");
    assert.deepEqual(fixes(p.page()), []);
    assert.ok(!read(p.page()).some((line) => /this phone/.test(line)));
    await p.release();
    assert.deepEqual(listed(p.store().state()), ["WO-1"]);
    assert.ok(!read(p.page()).some((line) => /Held/.test(line)));
    await p.show({ online: false });
    assert.match(fixes(p.page()).join(), /^Seal leak 1/);
  });
  await t.test("after the site changes", async (t) => {
    const p = await unread(t, rows);
    p.pull(
      [open("c", { site_id: CEDAR.id }), job("cedar-1", { site_id: CEDAR.id })],
      CEDAR.id,
    );
    await p.show({ online: true, siteId: CEDAR.id });
    p.hum.hold = (path) => path.endsWith("/c/evidence");
    await p.pick("c");
    await p.show({ online: false });
    await p.release();
    assert.deepEqual(heldCodes(p.page()), ["cedar-1"]);
    noMoney(p);
  });
});

test("the lookup stays within the site and the account, with the same machine and work orders in both", async (t) => {
  const p = await unread(t, [
    open("a"),
    job("wo-1"),
    // The same machine's id at Cedar.
    job("cedar-1", { site_id: CEDAR.id }),
  ]);
  assert.deepEqual(heldCodes(p.page()), ["wo-1"]);

  p.hum.hold = (path) => /evidence|brief/.test(path);
  await p.show({ online: true, token: "other", personId: "you" });
  p.pull([
    open("a"),
    job("wo-1", { title: "Held yours" }),
    job("wo-9", { asset_id: ID("fan") }),
  ]);
  await p.pick("a");
  await p.show({ online: false });
  assert.deepEqual(heldCodes(p.page()), ["yours"]);

  await p.show({ online: true, token: "key", personId: "me" });
  await p.pick("a");
  await p.show({ online: false });
  assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
});

test("a lost role takes the lookup with it, and closed labour doesn't", async (t) => {
  await t.test("site reading ends", async (t) => {
    const p = await unread(t, [open("a"), job("wo-1")]);
    assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
    await p.show({ held: ["Requester"] });
    assert.ok(!read(p.page()).some((line) => /Held|this phone/.test(line)));
  });
  await t.test("the role changes, still reading the site", async (t) => {
    const p = await unread(t, [open("a"), job("wo-1")], { held: ["Manager"] });
    await p.show({ held: ["Supervisor"] });
    // The approval itself went with the role, so nothing is beside it.
    assert.ok(!read(p.page()).some((line) => /Held/.test(line)));
    noMoneyKept(p);
  });
  for (const held of ["Supervisor", "Manager"] as const)
    await t.test(`${held} on a closed site`, async (t) => {
      const p = phone(t, { held: [held] });
      p.synced(2, false);
      p.pull([open("a"), job("wo-1")]);
      p.hum.hold = (path) => /evidence|brief/.test(path);
      await p.show();
      await p.pick("a");
      await p.show({ online: false });
      assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
      noMoney(p);
    });
});
const noMoneyKept = (p: Phone) =>
  assert.doesNotMatch(JSON.stringify(p.store().state()), money);

test("a kept approval that loses its labour evidence falls back to the lookup", async (t) => {
  for (const when of ["open", "opened after"])
    await t.test(when, async (t) => {
      const p = phone(t);
      p.pull([open("a"), open("b"), job("wo-1", { code: "WO-31" })]);
      await p.show();
      await p.pick("a");
      const before = p.page();
      assert.ok(read(before).some((line) => /412/.test(line)));
      words(before, "Brief");
      if (when === "opened after") await p.pick("b");
      await p.show({ online: false });
      p.synced(2, false);
      await p.show();
      if (when === "opened after") await p.pick("a");
      assert.equal(p.store().state().item?.approval_id, "a");
      const page = p.page();
      assert.deepEqual(heldCodes(page), ["wo-1"]);
      words(page, HELD);
      noMoney(p, page);
      assert.ok(!read(page).some((line) => /Seal leak/.test(line)));
    });
  await t.test("work that never had labour in it stays", async (t) => {
    const p = phone(t);
    p.pull([open("a"), job("wo-1", { code: "WO-31" })]);
    p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
    p.hum.brief = () => off;
    await p.show();
    await p.pick("a");
    await p.show({ online: false });
    p.synced(2, false);
    await p.show();
    assert.deepEqual(listed(p.store().state()), [work(1).code]);
    assert.match(fixes(p.page()).join(), /^Seal leak 1/);
  });
});

test("a guest sees only work given to them, and only under an approval of theirs", async (t) => {
  const mine = { assignee_ids: [ID("me")] };
  const p = await unread(t, [open("a", mine), job("wo-1", mine), job("wo-2")], {
    guest: true,
    personId: ID("me"),
  });
  assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
  noMoney(p);
  p.pull([open("a", { version: 2 })]);
  await p.show();
  assert.deepEqual(fixes(p.page()), []);
  words(p.page(), NOTHING);
});

test("a deleted or reassigned work order leaves the list at the next draw", async (t) => {
  const p = await unread(
    t,
    [open("a"), job("wo-1"), job("wo-2"), job("wo-3")],
    {},
  );
  assert.deepEqual(heldCodes(p.page()), ["wo-3", "wo-2", "wo-1"]);
  p.pull([
    job("wo-3", { version: 2, deleted_at: "2026-08-20T07:00:00.000Z" }),
    job("wo-2", { version: 2, asset_id: ID("fan") }),
  ]);
  await p.show();
  assert.deepEqual(heldCodes(p.page()), ["wo-1"]);
  notKept(p);
});

test("a past fix is one button, with its whole text at 200%, on both platforms", async (t) => {
  const p = await unread(t, [open("a"), job("wo-1")]);
  for (const platform of platforms) {
    const page = p.page(platform);
    const box = panel(page);
    const [fix, ...more] = pressable(page).filter((x) => has(box, x));
    assert.ok(fix);
    assert.deepEqual(more, []);
    assert.equal(
      fix.props.label,
      "Held wo-1. WO-1. This asset. 12 Aug 2026. Closed without notes",
    );
    const inside = all(page, "HumText").filter((x) => has(box, x));
    assert.ok(inside.length > 5);
    for (const text of inside) {
      assert.equal(text.props.numberOfLines, undefined);
      assert.equal(text.props.maxFontSizeMultiplier, undefined);
    }
  }
});

// PhoneShell doesn't run under Node, so its own line is read.
test("PhoneShell looks in the work orders this person may read, as it draws", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.equal(
    shell.split(
      "heldSimilar={(item) => heldSimilar(workOrders, item, new Date().toISOString()) }",
    ).length,
    2,
  );
});
