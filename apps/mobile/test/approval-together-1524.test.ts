import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  type ApprovalItem,
  AUTOMATIC_READ_HEADER,
  can,
  type Role,
} from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { approvalApi } from "../src/approvals/api.ts";
import { labourSeen } from "../src/approvals/labour.ts";
import { approvalStore } from "../src/approvals/store.ts";
import type { useApprovals } from "../src/approvals/useApprovals.ts";
import type { useTappedApproval } from "../src/approvals/useTappedApproval.ts";
import * as feedModel from "../src/inbox/notification-feed.ts";
import * as notifications from "../src/inbox/notifications.ts";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";
import { createPhoneInbox } from "../src/inbox/phone-inbox.ts";
import type { useFeedOpening } from "../src/inbox/useFeedOpening.ts";
import type { useNotifications } from "../src/inbox/useNotifications.ts";
import {
  decide,
  notificationRequest,
  TAP_DATA_KEYS,
  type TapTarget,
  tapTarget,
} from "../src/push/receive.ts";
import { tapPlan } from "../src/push/tap.ts";
import type { useTapInTheClear } from "../src/shell/window-leave.ts";
import {
  at,
  brief,
  decided,
  evidence,
  item,
  lines,
  listed,
  off,
  queue,
  screen,
  settle,
  unlaboured,
  work,
} from "./approvals-scene.ts";
import { emptyInbox, NOW } from "./inbox-1352.ts";
import { screen as read, words } from "./inbox-screen.ts";
import { h, mount } from "./render-bar.ts";

// #1523's counts, openings and waiting push with #1524's evidence, brief and
// labour, over the shipped hooks, stores and APIs. Only Hum is a stand-in, and
// the little of the shell that carries a tap from `tapPlan` to the hook.

const MAPLE = { id: "00000000-0000-4000-8000-0000000000f1", code: "MAP01" };
const CEDAR = { id: "00000000-0000-4000-8000-0000000000f2", code: "CED02" };
const priced = /412|226/;

const first = {
  server: "https://plant.invalid",
  token: "key",
  personId: "me",
  siteId: MAPLE.id,
  held: ["Supervisor"] as readonly Role[],
  online: true,
  syncedAt: 1,
};
type Now = typeof first;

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

function phone(t: TestContext, start: Partial<Now> = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const now = { ...first, ...start };
  /** What Hum answers. Each site has its own approvals waiting. */
  const hum = {
    waits: { [MAPLE.id]: ["a", "b"], [CEDAR.id]: ["c"] } as Record<
      string,
      string[]
    >,
    refuses: false,
    item: (id: string): object => item(id),
    evidence: (id: string): object => evidence(id, { similar: [work(1)] }),
    brief: (id: string, facts: string): object => brief(id, facts),
    /** Holds back an answer as it was when it was asked for. */
    hold: (_path: string) => false,
  };
  const held: (() => void)[] = [];
  const asked: { path: string; automatic: boolean }[] = [];
  const answer = (path: string, init: RequestInit): Response => {
    const refused = () =>
      Response.json({ error: "role_refused" }, { status: 403 });
    const site = /sites\/([^/]+)|[?&]site=([^&]+)/.exec(path);
    const waiting = hum.waits[site?.[1] ?? site?.[2] ?? ""] ?? [];
    if (path.startsWith("/api/notifications/waiting"))
      return Response.json({
        requests: { count: 0, oldest_at: null, oldest_age_seconds: null },
        conflicts: { count: 0, oldest_at: null, oldest_age_seconds: null },
        review: null,
        agent_proposals: null,
        approvals: hum.refuses
          ? null
          : {
              count: waiting.length,
              oldest_at: waiting.length ? at : null,
              oldest_age_seconds: waiting.length ? 60 : null,
            },
      });
    if (path.startsWith("/api/notifications"))
      return Response.json({ notifications: [], next: null });
    if (hum.refuses) return refused();
    if (path.includes("?"))
      return Response.json({
        ...queue,
        may_see_everyone: false,
        count: waiting.length,
        oldest_asked_at: waiting.length ? at : null,
        items: waiting.map((id) => item(id)),
      });
    const [, id = "", what] =
      /approvals\/(\w+)(?:\/(\w+))?$/.exec(path) ?? assert.fail(path);
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (what === "evidence") return Response.json(hum.evidence(id));
    if (what === "brief")
      return Response.json(hum.brief(id, body.facts_version));
    if (what === "decision") {
      for (const [at, ids] of Object.entries(hum.waits))
        hum.waits[at] = ids.filter((waits) => waits !== id);
      return Response.json({
        decided: {
          ...decided,
          approval_id: id,
          work_order_id: `job-${id}`,
          decision: "approved",
          reason: null,
        },
      });
    }
    return Response.json(hum.item(id));
  };
  const fetch = async (url: string, init: RequestInit) => {
    const { pathname, search } = new URL(url);
    const path = pathname + search;
    asked.push({
      path,
      automatic: new Headers(init.headers).get(AUTOMATIC_READ_HEADER) === "1",
    });
    const response = answer(path, init);
    if (hum.hold(path)) await new Promise<void>((go) => held.push(go));
    return response;
  };

  const db = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => db.close());
  const device = { confirmedRecords: db.confirmedRecords.bind(db) };
  let revision = 0;
  /** A finished sync that says whether Maple's labour cost is open. */
  const synced = (version: number, open: boolean) =>
    db.applyPull({
      sites: [MAPLE.id, CEDAR.id],
      pages: [
        {
          site_id: MAPLE.id,
          cursor: String(version),
          more: false,
          rows: [
            {
              table: "site_labour_setting",
              row: {
                id: "00000000-0000-4000-8000-0000000000f9",
                site_id: MAPLE.id,
                version,
                field_versions: {},
                deleted_at: null,
                categories: [],
                name_keys: {},
                labour_cost_open: open,
              },
            },
          ],
        },
      ],
    });
  synced(1, true);
  const wholeSites = [MAPLE.id, CEDAR.id];

  const stores: ReturnType<typeof approvalStore>[] = [];
  const got: {
    feed?: ReturnType<typeof useNotifications>;
    tapped?: ReturnType<typeof useTappedApproval>;
    opened?: ReturnType<typeof useFeedOpening>;
    phone?: ReturnType<typeof useApprovals>;
  } = {};
  const nav: { at: { siteId: string; id: string } | null } = { at: null };
  let refreshed = 0;
  let ready = true;
  /** The sites Hum last said they have. */
  let sites = [MAPLE, CEDAR];
  let pressed: TapTarget | null = null;
  let clear: TapTarget | null = null;
  const asks: { leave: () => void; stay: () => void }[] = [];
  let landed: ReturnType<typeof tapPlan>["open"] | "top" = null;
  // As SignedIn has it: what changes an approval makes Hum count again.
  const refreshOrders = () => {
    refreshed += 1;
    got.feed?.recount();
  };
  const mounted = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    "approvals/ApprovalScreen.tsx",
    "Pair",
    {
      ...feedModel,
      ...notifications,
      can,
      labourSeen,
      createPhoneInbox,
      notificationsTransport: (server: string, token: string) =>
        notificationsTransport(server, token, { fetch }),
      phoneNotificationShelf: () => ({ read: () => null, write: () => {} }),
      approvalApi: (server: string, token: string) =>
        approvalApi(server, token, { fetch }),
      approvalStore: (...given: Parameters<typeof approvalStore>) => {
        const store = approvalStore(...given);
        stores.push(store);
        return store;
      },
      showDiscardSheet: (_: string, leave: () => void, stay: () => void) =>
        void asks.push({ leave, stay }),
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
      AppState: {
        currentState: "active",
        addEventListener: () => ({ remove() {} }),
      },
    },
    [
      "inbox/useNotifications.ts",
      "inbox/useFeedOpening.ts",
      "approvals/useApprovals.ts",
      "approvals/useTappedApproval.ts",
      "shell/window-leave.ts",
    ],
  );
  t.after(() => mounted.unmount());
  const noWindow = { current: null };
  const draw = () =>
    mounted.show((named) => ({
      children: h(() => {
        const feed = (named("useNotifications") as typeof useNotifications)({
          ...now,
          enabled: true,
          mayReadPurchases: false,
        });
        got.feed = feed;
        const approvals = (named("useApprovals") as typeof useApprovals)({
          ...now,
          refreshOrders,
          device,
          revision,
          wholeSites,
        });
        got.phone = approvals;
        // As ApprovalScreen and PhoneShell have it: words not sent are a form.
        (named("useLeaveForm") as (lost: boolean, words: null) => void)(
          !!approvals?.store.state().reason,
          null,
        );
        clear = (
          named("useTapInTheClear") as typeof useTapInTheClear<TapTarget>
        )(pressed, noWindow, () => {
          pressed = null;
        });
        const atInbox = nav.at?.siteId !== now.siteId;
        got.tapped = (named("useTappedApproval") as typeof useTappedApproval)({
          store: ready ? approvals?.store : undefined,
          siteId: now.siteId,
          atInbox,
          show: (id) => {
            nav.at = { siteId: now.siteId, id };
          },
        });
        got.opened = (named("useFeedOpening") as typeof useFeedOpening)(
          feed,
          atInbox,
        );
        return null;
      }),
    }));
  /** The counts as the last change was first drawn. */
  let firstDrawn: ReturnType<typeof counts> | undefined;
  function counts() {
    const approvals = got.feed?.approvals;
    return {
      row: notifications
        .waitingRows({
          held: now.held,
          inbox: emptyInbox,
          requests: null,
          approvals,
          now: NOW,
        })
        .find(({ id }) => id === "approvals")?.count,
      badge: notifications.inboxBadge({
        needsReview: 0,
        unread: 0,
        requestsWaiting: 0,
        approvals: approvals?.count,
      })?.count,
      queue: stores.at(-1)?.state().queue?.count,
    };
  }
  const show = async (change: Partial<Now> = {}) => {
    Object.assign(now, change);
    revision += 1;
    draw();
    firstDrawn = counts();
    draw();
    await settle();
    draw();
    await settle();
  };
  const store = () => stores.at(-1) ?? assert.fail("no store");
  async function opens(tap: TapTarget) {
    const plan = () =>
      tapPlan(tap, {
        siteId: now.siteId,
        sites,
        rows: [],
        onPhone: () => true,
      });
    const { switchSite } = plan();
    if (switchSite)
      await show({ siteId: switchSite === MAPLE.code ? MAPLE.id : CEDAR.id });
    pressed = null;
    if (nav.at) store().open(null);
    nav.at = null;
    const { open, scrollToTop } = plan();
    landed = scrollToTop ? "top" : open;
    got.tapped?.(open?.kind === "approval" ? open.id : null);
    if (scrollToTop) got.opened?.();
    await show();
  }
  return {
    hum,
    show,
    store,
    stores,
    nav,
    synced,
    refreshed: () => refreshed,
    /** Whether the shell has the site's approvals yet. */
    ready(now: boolean) {
      ready = now;
    },
    /** Access given or ended, as the next session answer says it. */
    sites(now: typeof sites) {
      sites = now;
    },
    asks,
    landed: () => landed,
    /** Presses it: a form is asked about, another site opens, as in the shell. */
    async press(tap: TapTarget) {
      landed = null;
      pressed = tap;
      draw();
      draw();
      if (clear !== tap) return;
      await opens(tap);
    },
    /** What the person answers about the words they would lose. */
    async answer(choice: "leave" | "stay") {
      const tap = pressed;
      asks.shift()?.[choice]();
      draw();
      draw();
      if (choice === "leave" && tap && clear === tap) await opens(tap);
      else await show();
    },
    /** From the list, as its row does. */
    async pick(id: string) {
      store().open(id);
      nav.at = { siteId: now.siteId, id };
      await show();
    },
    /** The 15-second refresh. */
    async refresh() {
      t.mock.timers.tick(15_000);
      await show();
    },
    async release() {
      hum.hold = () => false;
      for (const go of held.splice(0)) go();
      await show();
    },
    /** What was asked since the last look. */
    asked: () => asked.splice(0),
    counts,
    firstDrawn: () => firstDrawn,
    page: () => screen(store())(),
    held: () => JSON.stringify(store().state().evidence),
  };
}
type Phone = ReturnType<typeof phone>;
/** The reads of an approval itself that say a person asked. */
const openings = (asked: ReturnType<Phone["asked"]>) =>
  asked
    .filter(({ path, automatic }) => /approvals\/\w+$/.test(path) && !automatic)
    .map(({ path }) => path.split("/").at(-1));
const same = (count: number | undefined) => ({
  row: count,
  badge: count || undefined,
  queue: count,
});

test("a push and an Inbox row each open the approval with its evidence and brief, as one opening", async (t) => {
  for (const from of ["push", "row"]) {
    await t.test(from, async (t) => {
      const p = phone(t);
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
  const p = phone(t);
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
  const p = phone(t);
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
        const p = phone(t, { held: ["Manager"] });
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
  const p = phone(t);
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
      const p = phone(t);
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
      const p = phone(t);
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
      const p = phone(t);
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
  const p = phone(t);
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
  const p = phone(t);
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
      const p = phone(t);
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
      const p = phone(t);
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
      const p = phone(t);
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
        const p = phone(t);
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
      const p = phone(t);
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
        const p = phone(t);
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
      const p = phone(t, { held: ["Manager"] });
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
      const p = phone(t);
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
            const p = phone(t, {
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
