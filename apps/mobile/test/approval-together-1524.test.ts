import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApprovalItem } from "@hum/session";
import {
  decide,
  notificationRequest,
  TAP_DATA_KEYS,
  tapTarget,
} from "../src/push/receive.ts";
import {
  at,
  decided,
  evidence,
  item,
  lines,
  listed,
  off,
  priced,
  settle,
  unlaboured,
} from "./approvals-scene.ts";
import {
  approverPhone,
  CEDAR,
  MAPLE,
  type Now,
  openings,
  type Phone,
} from "./approver-phone.ts";
import { screen as read, words } from "./inbox-screen.ts";

// #1523's counts, openings and waiting push with #1524's evidence, brief and
// labour, over the phone in `approver-phone.ts`.

const sent = (id: string, site: string | null | undefined) => ({
  title: "WO-30 Repair pump",
  body: "Waiting for your approval.",
  record_table: "work_order",
  record_id: `job-${id}`,
  site_id: site,
  code: "WO-30",
  approval_id: id,
});
/** The tap a phone gives back for the push that says `id` waits at `site`. */
function pushOf(id: string, ...at: (string | null | undefined)[]) {
  const site = at.length > 0 ? at[0] : MAPLE.id;
  const shown = decide(
    { wakeId: "w1", sealed: null },
    JSON.stringify({ ...sent(id, site), notification_id: "n1" }),
    null,
  );
  return tapTarget(notificationRequest(shown, "w1", false).content.data);
}
/**
 * The same from an iPhone, where the extension writes the record under `body`.
 * Swift doesn't run here: these are the keys approval-push-1523.test.ts reads
 * in its source.
 */
function iphonePushOf(id: string, approval: boolean, site = MAPLE.id) {
  const words = sent(id, site);
  return tapTarget({
    hum_wake: "w1",
    hum_scope: "scope",
    body: {
      [TAP_DATA_KEYS.table]: words.record_table,
      [TAP_DATA_KEYS.id]: words.record_id,
      [TAP_DATA_KEYS.site]: site,
      [TAP_DATA_KEYS.code]: words.code,
      ...(approval && { [TAP_DATA_KEYS.approval]: id }),
    },
  });
}
/** A tap that a fetched wake of this kind leads to. */
function wokenOf(id: string, kind: string) {
  const { title, body, ...record } = sent(id, MAPLE.id);
  const shown = decide({ wakeId: "w1", sealed: null }, null, {
    wake_id: "w1",
    text: { title, body },
    notification: { ...record, id: "n1", kind },
  });
  return tapTarget({
    body: notificationRequest(shown, "w1", false).content.data,
  });
}

const same = (count: number | undefined) => ({
  row: count,
  badge: count || undefined,
  queue: count,
});

test("a push and an Inbox row each open the approval with its evidence and brief, as one opening", async (t) => {
  for (const from of ["push", "row"]) {
    await t.test(from, async (t) => {
      const p = approverPhone(t);
      await p.show();
      p.asked();
      if (from === "push") await p.press(pushOf("a"));
      else await p.pick("a");
      const { item, evidence } = p.store().state();
      assert.equal(item?.approval_id, "a");
      assert.deepEqual(p.nav.at, { siteId: MAPLE.id, id: "a" });
      assert.ok(evidence);
      words(p.page(), "The seal drips.");
      words(p.page(), "Brief");
      words(p.page(), "Similar past fixes 1");
      const opened = p.asked();
      assert.deepEqual(openings(opened), ["a"]);
      assert.ok(!opened.some(({ path }) => path.includes("opened=1")));
      for (let i = 0; i < 3; i += 1) await p.refresh();
      await p.show({ syncedAt: 2 });
      await p.show({ online: false });
      await p.show({ online: true });
      const later = p.asked().filter(({ path }) => /approvals/.test(path));
      assert.ok(later.filter(({ path }) => path.endsWith("/a")).length >= 5);
      assert.deepEqual(
        later.filter(({ automatic }) => !automatic),
        [],
        "only a person's own press is one",
      );
    });
  }
});

test("rereads after refused evidence, and after labour closes, are never an opening", async (t) => {
  const p = approverPhone(t);
  await p.show();
  await p.pick("a");
  p.asked();
  p.hum.evidence = (id) => evidence(id, { facts_version: "newer" });
  await p.refresh();
  p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
  p.synced(2, false);
  await p.show();
  const reads = p.asked().filter(({ path }) => /approvals/.test(path));
  assert.ok(reads.filter(({ path }) => path.endsWith("/a")).length >= 2);
  assert.ok(reads.some(({ path }) => path.endsWith("/evidence")));
  assert.deepEqual(
    reads.filter(({ automatic }) => !automatic),
    [],
  );
  // What the person presses is theirs.
  const pressed = () =>
    p
      .asked()
      .filter(({ automatic }) => !automatic)
      .map(({ path }) => path.split("/").at(-1));
  p.store().retrySimilar();
  await settle();
  assert.ok(pressed().includes("evidence"));
  await p.store().load(true);
  await settle();
  assert.ok(pressed().includes("a"));
});

test("an approval opened with no signal is no opening, then or once signal is back", async (t) => {
  const p = approverPhone(t);
  await p.show();
  await p.pick("a");
  await p.show({ online: false });
  p.asked();
  await p.press(pushOf("a"));
  assert.equal(p.store().state().item?.approval_id, "a");
  assert.match(p.held(), priced, "kept, and still theirs to see");
  assert.deepEqual(p.asked(), []);
  await p.show({ online: true });
  assert.deepEqual(openings(p.asked()), []);
});

test("a push whose approval answers late lands in no other site, role or account", async (t) => {
  const changes: [string, Partial<Now>][] = [
    ["site", { siteId: CEDAR.id }],
    ["role lost", { held: ["Technician"] }],
    ["role that sees no labour", { held: ["Supervisor"] }],
    ["account", { token: "other", personId: "you" }],
    ["server", { server: "https://other.invalid" }],
  ];
  for (const [what, change] of changes)
    for (const late of ["item", "evidence", "brief"])
      await t.test(`${what}, late ${late}`, async (t) => {
        const p = approverPhone(t, { held: ["Manager"] });
        p.synced(2, false);
        await p.show();
        p.asked();
        p.hum.hold = (path) =>
          late === "item" ? path.endsWith("/a") : path.endsWith(`a/${late}`);
        await p.press(pushOf("a"));
        const before = p.store();
        assert.equal(before.state().id, "a");
        assert.deepEqual(openings(p.asked()), ["a"]);
        // From here Hum answers as the new scope may see it.
        p.hum.hold = () => false;
        p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
        p.hum.brief = () => off;
        const gone = what === "role lost";
        p.hum.refuses = gone;
        const { siteId } = { siteId: MAPLE.id, ...change };
        await p.show({ ...change, syncedAt: 2 });
        const steady = JSON.stringify(p.store().state());
        await p.release();
        assert.equal(JSON.stringify(p.store().state()), steady, "no change");
        assert.doesNotMatch(p.held(), priced);
        const { id, item } = p.store().state();
        if (what === "role that sees no labour") {
          assert.equal(item?.approval_id, "a", "still theirs to decide");
          assert.deepEqual(listed(p.store().state()), ["WO-1"]);
        } else {
          assert.equal(item, null);
          assert.equal(id, gone ? "a" : null);
          assert.equal(p.store() === before, gone);
        }
        assert.deepEqual(openings(p.asked()), [], "no opening moves over");
        assert.deepEqual(
          p.counts(),
          gone
            ? { row: undefined, badge: undefined, queue: undefined }
            : same(siteId === CEDAR.id ? 1 : 2),
        );
        await p.show({ online: false });
        for (const store of new Set([before, p.store()])) {
          store.open("a");
          assert.doesNotMatch(JSON.stringify(store.state()), priced);
          if (what !== "role that sees no labour")
            assert.equal(store.state().item, null);
        }
      });
});

test("a push for another site opens there, and nothing of the site left behind", async (t) => {
  const p = approverPhone(t);
  await p.show();
  await p.pick("a");
  p.asked();
  await p.press(pushOf("c", CEDAR.id));
  assert.deepEqual(p.nav.at, { siteId: CEDAR.id, id: "c" });
  assert.equal(p.store().state().item?.approval_id, "c");
  assert.deepEqual(openings(p.asked()), ["c"]);
  assert.equal(p.stores[0]?.state().item, null);
  assert.deepEqual(p.counts(), same(1));
});

test("a push pressed before the site's approvals are ready opens once they are, unless they left", async (t) => {
  for (const leaves of [false, true])
    await t.test(leaves ? "left" : "stayed", async (t) => {
      const p = approverPhone(t);
      p.ready(false);
      await p.show();
      p.asked();
      await p.press(pushOf("a"));
      assert.equal(p.nav.at, null);
      if (leaves) await p.show({ siteId: CEDAR.id });
      p.ready(true);
      await p.show();
      assert.equal(p.store().state().id, leaves ? null : "a");
      assert.deepEqual(openings(p.asked()), leaves ? [] : ["a"]);
      if (leaves) return;
      // Once taken, the tap is spent.
      p.store().open(null);
      p.nav.at = null;
      await p.show({ siteId: CEDAR.id });
      await p.show({ siteId: MAPLE.id });
      assert.equal(p.nav.at, null);
      assert.equal(p.store().state().id, null);
    });
});

test("a push for an approval kept with labour shows none of it once the site closed", async (t) => {
  for (const online of [true, false])
    await t.test(online ? "while Hum is slow" : "with no signal", async (t) => {
      const p = approverPhone(t);
      await p.show();
      await p.pick("a");
      assert.match(p.held(), priced);
      p.store().open(null);
      p.nav.at = null;
      p.synced(2, false);
      await p.show({ syncedAt: 2, online });
      p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
      p.hum.brief = () => off;
      p.hum.hold = (path) => path.endsWith("/a") || path.endsWith("a/evidence");
      await p.press(pushOf("a"));
      assert.doesNotMatch(p.held(), priced);
      assert.equal(lines(p.store().state()), null);
      if (online) {
        assert.equal(p.store().state().item, null);
        await p.release();
        await p.release();
        assert.deepEqual(listed(p.store().state()), ["WO-1"]);
        words(p.page(), "3 h 20 min, $186 in parts");
      } else {
        assert.equal(p.store().state().item?.approval_id, "a");
        assert.equal(listed(p.store().state()), "missing");
        assert.ok(!read(p.page()).some((line) => priced.test(line)));
      }
    });
});

test("labour that closes while the pushed approval loads leaves it open, and nothing priced lands", async (t) => {
  for (const late of ["item", "evidence", "brief"])
    await t.test(late, async (t) => {
      const p = approverPhone(t);
      await p.show();
      p.hum.hold = (path) =>
        late === "item" ? path.endsWith("/a") : path.endsWith(`a/${late}`);
      await p.press(pushOf("a"));
      p.hum.hold = () => false;
      p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
      p.hum.brief = () => off;
      const [counts, times] = [p.counts(), p.refreshed()];
      p.asked();
      p.synced(2, false);
      await p.show();
      await p.release();
      const { item, id } = p.store().state();
      assert.equal(id, "a");
      assert.equal(item?.approval_id, "a");
      assert.deepEqual(listed(p.store().state()), ["WO-1"]);
      assert.doesNotMatch(p.held(), priced);
      assert.deepEqual(p.counts(), counts, "a count isn't labour");
      assert.equal(p.refreshed(), times);
      assert.ok(!p.asked().some(({ path }) => path.includes("waiting")));
    });
});

test("the Inbox row, the badge and the queue agree after a decision, a refusal and a site switch", async (t) => {
  const p = approverPhone(t);
  await p.show();
  assert.deepEqual(p.counts(), same(2));
  await p.press(pushOf("a"));
  const open = p.store().state().item as ApprovalItem;
  assert.equal(await p.store().send(open, { kind: "approve" }), true);
  await p.show();
  assert.deepEqual(p.counts(), same(1));
  p.hum.waits[CEDAR.id] = ["c", "d", "e"];
  await p.show({ siteId: CEDAR.id });
  assert.equal(
    p.firstDrawn()?.row,
    undefined,
    "not the last site's, even at first",
  );
  assert.deepEqual(p.counts(), same(3));
  p.hum.waits[CEDAR.id] = [];
  await p.show({ syncedAt: 2 });
  assert.deepEqual(p.counts(), same(0));
  await p.show({ siteId: MAPLE.id });
  assert.deepEqual(p.counts(), same(1));
  // Hum refuses before this phone hears of the role.
  p.hum.refuses = true;
  await p.store().queue();
  await p.show();
  assert.deepEqual(p.counts(), {
    row: undefined,
    badge: undefined,
    queue: undefined,
  });
});

test("a role change is counted again at once, without waiting for a sync", async (t) => {
  const p = approverPhone(t);
  await p.show();
  assert.deepEqual(p.counts(), same(2));
  p.hum.refuses = true;
  await p.show({ held: ["Technician"] });
  assert.deepEqual(p.counts(), {
    row: undefined,
    badge: undefined,
    queue: undefined,
  });
});

test("a push for an approval answered or ended meanwhile says so, with no brief and no way to answer", async (t) => {
  const answers: [string, Partial<ApprovalItem>, string][] = [
    ["decided", { state: "rejected", decided }, "Sky Reed"],
    [
      "ended",
      {
        state: "ended",
        ended: { cause: "cancelled", at, by: { id: "b", name: "Sky Reed" } },
      } as Partial<ApprovalItem>,
      "Sky Reed",
    ],
  ];
  for (const [what, over, said] of answers)
    await t.test(what, async (t) => {
      const p = approverPhone(t);
      await p.show();
      await p.pick("a");
      p.store().open(null);
      p.nav.at = null;
      p.hum.item = (id) => ({
        ...item(id),
        waits_for: null,
        backup: null,
        waits_for_me: false,
        ...over,
      });
      await p.show();
      p.asked();
      await p.press(pushOf("a"));
      assert.equal(p.store().state().item?.state, over.state);
      const page = read(p.page());
      assert.ok(page.join("\n").includes(said), page.join("\n"));
      for (const gone of ["[Approve]", "[Reject…]", "Brief"])
        assert.ok(!page.includes(gone), gone);
      const asked = p.asked();
      assert.deepEqual(openings(asked), ["a"]);
      assert.ok(!asked.some(({ path }) => path.endsWith("/brief")));
    });
});

test("an iPhone's tap opens the approval that waits, and the work order for any other push", async (t) => {
  for (const [from, tap] of [
    ["sealed", iphonePushOf("a", true)],
    ["fetched", wokenOf("a", "approval_waiting")],
  ] as const)
    await t.test(from, async (t) => {
      const p = approverPhone(t);
      await p.show();
      p.asked();
      await p.press(tap);
      assert.deepEqual(p.nav.at, { siteId: MAPLE.id, id: "a" });
      assert.deepEqual(listed(p.store().state()), ["WO-1"]);
      words(p.page(), "Brief");
      assert.deepEqual(openings(p.asked()), ["a"]);
    });
  for (const [from, tap] of [
    ["sealed", iphonePushOf("a", false)],
    ["decided", wokenOf("a", "approval_approved")],
    ["rejected", wokenOf("a", "approval_rejected")],
    ["assigned", wokenOf("a", "assigned")],
  ] as const)
    await t.test(`other, ${from}`, async (t) => {
      const p = approverPhone(t);
      await p.show();
      p.asked();
      await p.press(tap);
      const landed = p.landed();
      assert.ok(landed && landed !== "top" && landed.kind === "open");
      assert.deepEqual([landed.table, landed.id], ["work_order", "job-a"]);
      assert.equal(p.store().state().id, null);
      assert.deepEqual(openings(p.asked()), []);
    });
});

/** No approval was read, nor shown, nor counted as opened. */
function nothingOf(p: Phone) {
  const asked = p.asked().map(({ path }) => path);
  assert.deepEqual(
    asked.filter((path) => /approvals\/\w+(\/|$)/.test(path)),
    [],
  );
  assert.equal(p.nav.at, null);
  assert.equal(p.store().state().id, null);
  assert.equal(p.store().state().item, null);
  assert.equal(p.store().state().evidence, null);
  return asked;
}

test("a push for a site that isn't known to be theirs opens the top of the Inbox, and nothing of the approval", async (t) => {
  for (const site of ["site-9", null, undefined, " ", CEDAR.id])
    for (const online of [true, false])
      await t.test(`${site}, ${online ? "online" : "offline"}`, async (t) => {
        const p = approverPhone(t);
        await p.show();
        // This phone still holds it, from when it was theirs to read.
        await p.pick("a");
        p.store().open(null);
        p.nav.at = null;
        p.sites([MAPLE]);
        await p.show({ online });
        p.asked();
        await p.press(pushOf("a", site));
        assert.equal(p.landed(), "top");
        const asked = nothingOf(p);
        assert.equal(
          asked.filter((path) => path.includes("opened=1")).length,
          online ? 1 : 0,
          "the feed is what they opened",
        );
      });
});

test("a tap still waiting for its site's approvals is dropped once the site goes, or another push takes over", async (t) => {
  for (const by of ["access ended", "going elsewhere", "a push to the top"])
    await t.test(by, async (t) => {
      const p = approverPhone(t);
      p.ready(false);
      await p.show();
      p.asked();
      await p.press(pushOf("a"));
      if (by === "access ended") {
        p.sites([CEDAR]);
        await p.show({ siteId: CEDAR.id });
        // Given back later, with approvals ready this time.
        p.sites([MAPLE, CEDAR]);
        await p.show({ siteId: MAPLE.id });
      } else if (by === "going elsewhere") {
        p.nav.at = { siteId: MAPLE.id, id: "b" };
        await p.show();
        p.nav.at = null;
        await p.show();
      } else await p.press(pushOf("a", "site-9"));
      p.ready(true);
      await p.show();
      nothingOf(p);
    });
});

test("a pushed approval asks before it takes a half-written rejection's place", async (t) => {
  for (const next of [pushOf("b"), pushOf("c", CEDAR.id), pushOf("a", null)])
    await t.test(
      `${next.kind === "record" && `${next.approvalId} at ${next.siteId}`}`,
      async (t) => {
        const p = approverPhone(t);
        await p.show();
        await p.pick("a");
        const typed = "Check the seal first";
        p.store().draft("a", typed);
        await p.show();
        const first = p.store();
        p.asked();
        await p.press(next);
        assert.equal(p.asks.length, 1);
        assert.equal(p.landed(), null, "nothing opens while it asks");
        await p.answer("stay");
        assert.equal(p.store(), first);
        assert.equal(first.state().item?.approval_id, "a");
        assert.equal(first.state().reason, typed);
        assert.deepEqual(p.nav.at, { siteId: MAPLE.id, id: "a" });
        words(p.page(), typed);
        assert.deepEqual(openings(p.asked()), []);

        await p.press(next);
        await p.answer("leave");
        assert.ok(p.landed());
        assert.equal(p.store().state().reason, "");
        assert.ok(!JSON.stringify(p.store().state()).includes(typed));
      },
    );
});

test("across a role change only their own words stay, and only on that approval", async (t) => {
  for (const online of [true, false])
    await t.test(online ? "online" : "offline", async (t) => {
      const p = approverPhone(t, { held: ["Manager"] });
      p.synced(2, false);
      await p.show();
      await p.pick("a");
      const typed = "Check the seal first";
      p.store().draft("a", typed);
      await p.show({ online });
      p.hum.hold = (path) => /approvals/.test(path);
      p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
      p.hum.brief = () => off;
      await p.show({ held: ["Supervisor"] });
      const { item, evidence: seen, queue: rows, reason } = p.store().state();
      assert.deepEqual([item, seen, rows, reason], [null, null, null, typed]);
      assert.deepEqual(
        read(p.page()).filter((line) => line !== typed),
        [
          "This approval is no longer available.",
          "What you typed",
          "[Copy what I typed]",
        ],
      );
      await p.release();
      await p.release();
      assert.equal(p.store().state().reason, typed);
      assert.doesNotMatch(p.held(), priced);
      if (online) assert.equal(p.store().state().item?.approval_id, "a");
      const store = p.store();
      store.open("b");
      assert.equal(store.state().reason, "", "another approval");
      store.open("a");
      store.draft("a", typed);
      await p.show({ siteId: CEDAR.id });
      assert.equal(p.store().state().reason, "", "another site");
      await p.show({ siteId: MAPLE.id, token: "other", personId: "you" });
      p.store().open("a");
      assert.equal(p.store().state().reason, "", "another account");
    });
});

test("labour that closes as they type leaves the words and the approval", async (t) => {
  for (const online of [true, false])
    await t.test(online ? "online" : "offline", async (t) => {
      const p = approverPhone(t);
      await p.show();
      await p.pick("a");
      const typed = "Check the seal first";
      p.store().draft("a", typed);
      await p.show({ online });
      assert.match(p.held(), priced);
      p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
      p.hum.brief = () => off;
      p.synced(2, false);
      await p.show();
      assert.equal(p.store().state().reason, typed);
      assert.equal(p.store().state().item?.approval_id, "a");
      words(p.page(), typed);
      assert.doesNotMatch(p.held(), priced);
      assert.ok(!read(p.page()).some((line) => priced.test(line)));
    });
});

test("a role or labour lost while a tap waits, or its approval loads, leaves nothing of before", async (t) => {
  // A Technician can still be named an approver, so Hum is asked and refuses.
  for (const lost of [
    "role",
    "their name",
    "labour by role",
    "labour at the site",
  ])
    for (const when of ["waiting", "loading"])
      for (const online of [true, false])
        await t.test(
          `${lost}, ${when}, ${online ? "online" : "offline"}`,
          async (t) => {
            const p = approverPhone(t, {
              held: [lost === "labour by role" ? "Manager" : "Supervisor"],
            });
            if (lost === "labour by role") p.synced(2, false);
            await p.show();
            await p.pick("a");
            assert.match(p.held(), priced);
            p.store().open(null);
            p.nav.at = null;
            p.ready(when !== "waiting");
            await p.show();
            p.hum.hold = (path) => path.endsWith("/a");
            p.asked();
            await p.press(pushOf("a"));
            if (!online) await p.show({ online });
            p.hum.hold = () => false;
            const gone = lost === "role" || lost === "their name";
            p.hum.refuses = gone;
            p.hum.evidence = (id) => evidence(id, { similar: [unlaboured(1)] });
            p.hum.brief = () => off;
            if (lost === "labour at the site") p.synced(3, false);
            await p.show({
              held: [
                lost === "role" ? "Viewer" : gone ? "Technician" : "Supervisor",
              ],
            });
            p.ready(true);
            await p.show();
            await p.release();
            const { item } = p.store().state();
            assert.doesNotMatch(JSON.stringify(p.store().state()), priced);
            assert.ok(!read(p.page()).some((line) => priced.test(line)));
            assert.equal(lines(p.store().state()), null);
            if (gone) assert.equal(item, null);
            else if (online)
              assert.deepEqual(listed(p.store().state()), ["WO-1"]);
            const opened = openings(p.asked()).length;
            assert.ok(opened <= 1);
            if (when === "waiting" && (!online || lost === "role"))
              assert.equal(opened, 0);
          },
        );
});
