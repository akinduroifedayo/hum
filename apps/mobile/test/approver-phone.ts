import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  type Action,
  type ApprovalItem,
  AUTOMATIC_READ_HEADER,
  can,
  GUEST_WORK_ACTIONS,
  type Role,
} from "@hum/session";
import type { SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { approvalApi } from "../src/approvals/api.ts";
import { heldSimilar } from "../src/approvals/held-similar.ts";
import { labourSeen } from "../src/approvals/labour.ts";
import { approvalStore } from "../src/approvals/store.ts";
import type { useApprovals } from "../src/approvals/useApprovals.ts";
import type { useTappedApproval } from "../src/approvals/useTappedApproval.ts";
import * as feedModel from "../src/inbox/notification-feed.ts";
import * as notifications from "../src/inbox/notifications.ts";
import { notificationsTransport } from "../src/inbox/notifications-api.ts";
import { createPhoneInbox } from "../src/inbox/phone-inbox.ts";
import * as upgrades from "../src/inbox/upgrade-orders.ts";
import type { useFeedOpening } from "../src/inbox/useFeedOpening.ts";
import type { useNotifications } from "../src/inbox/useNotifications.ts";
import type { TapTarget } from "../src/push/receive.ts";
import { tapPlan } from "../src/push/tap.ts";
import type { useTapInTheClear } from "../src/shell/window-leave.ts";
import type { PhoneCloseOut } from "../src/work-orders/CloseOutSheet.tsx";
import { completionDates } from "../src/work-orders/similar-fixes.ts";
import {
  closeOutShown,
  timeSheetOf,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import {
  at,
  brief,
  decided,
  evidence,
  item,
  queue,
  screen,
  settle,
  work,
} from "./approvals-scene.ts";
import { emptyInbox, NOW } from "./inbox-1352.ts";
import { h, mount } from "./render-bar.ts";

// An approver's phone for the tests of #1524: the shipped hooks, stores, phone
// database and APIs. Only Hum is a stand-in, and the little of the shell that
// carries a tap from `tapPlan` to the hook.

export const MAPLE = {
  id: "00000000-0000-4000-8000-0000000000f1",
  code: "MAP01",
};
export const CEDAR = {
  id: "00000000-0000-4000-8000-0000000000f2",
  code: "CED02",
};

const first = {
  server: "https://plant.invalid",
  token: "key",
  personId: "me",
  siteId: MAPLE.id,
  held: ["Supervisor"] as readonly Role[],
  online: true,
  guest: false,
  syncedAt: 1,
};
export type Now = typeof first;

/** An approver's phone over the shipped hooks, stores, database and APIs. */
export function approverPhone(t: TestContext, start: Partial<Now> = {}) {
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
  const answer = (path: string): Response => {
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
        items: waiting.map((id) => hum.item(id)),
      });
    const [, id = "", what] =
      /approvals\/(\w+)(?:\/([\w-]+))?$/.exec(path) ?? assert.fail(path);

    if (what === "similar-fixes") return Response.json(hum.evidence(id));
    if (what === "brief") return Response.json(hum.brief(id, `facts-${id}`));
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
    const response = answer(path);
    if (hum.hold(path)) await new Promise<void>((go) => held.push(go));
    return response;
  };

  /** Each account's own database, opened when it first signs in. */
  const phones = new Map<string, ReturnType<typeof database>>();
  function database() {
    const db = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
    t.after(() => db.close());
    return { db, device: { confirmedRecords: db.confirmedRecords.bind(db) } };
  }
  function own() {
    const mine = phones.get(now.personId) ?? database();
    phones.set(now.personId, mine);
    return mine;
  }
  let cursor = 0;
  /** What a finished sync brings this account from a site. */
  function pull(rows: SyncedRow[], site = MAPLE.id) {
    cursor += 1;
    own().db.applyPull({
      sites: [MAPLE.id, CEDAR.id],
      pages: [{ site_id: site, cursor: String(cursor), more: false, rows }],
    });
  }
  let revision = 0;
  /** A finished sync that says whether Maple's labour cost is open. */
  const synced = (version: number, open: boolean) =>
    pull([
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
    ]);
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
      ...upgrades,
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
          mayPreparePurchases: now.held.some((role) =>
            can(role, "preparePurchases"),
          ),
          maySetUpWebhooks: now.held.some((role) => can(role, "setUpWebhooks")),
          mayBuildRules: now.held.some((role) =>
            can(role, "buildAutomationRules"),
          ),
        });
        got.feed = feed;
        const approvals = (named("useApprovals") as typeof useApprovals)({
          ...now,
          notifications: feed,
          refreshOrders,
          device: own().device,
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
  /** The work orders this phone may read, as SignedIn hands them over. */
  function readable(): Parameters<typeof heldSimilar>[0] {
    const { db } = own();
    const may = (action: Action) =>
      now.guest
        ? GUEST_WORK_ACTIONS.includes(action)
        : now.held.some((role) => can(role, action));
    if (!may("readSiteRecords")) return undefined;
    const me = { id: now.personId, name: "Mei", role: now.held[0] ?? null };
    const { orders, pending, holds } = workOrdersOf(db, now.siteId, me, []);
    return {
      orders,
      guest: now.guest,
      personId: now.personId,
      may,
      closeOut: { shown: (id) => closeOutShown(db, id) } as PhoneCloseOut,
      timeSheetOf: (id, at) => timeSheetOf(db, id, holds, at),
      similar: {
        reader: () => assert.fail("only a work order's own page asks this"),
        completions: () => completionDates(db, pending),
      },
    };
  }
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
    page: (
      platform: "ios" | "android" = "ios",
      over: Record<string, unknown> = {},
    ) =>
      screen(store(), platform, [], [], {
        heldSimilar: (item: ApprovalItem) =>
          heldSimilar(readable(), item, new Date(NOW).toISOString()),
        ...over,
      })(),
    pull,
    held: () => JSON.stringify(store().state().evidence),
  };
}
export type Phone = ReturnType<typeof approverPhone>;

/** The reads of an approval itself that say a person asked. */
export const openings = (asked: ReturnType<Phone["asked"]>) =>
  asked
    .filter(({ path, automatic }) => /approvals\/\w+$/.test(path) && !automatic)
    .map(({ path }) => path.split("/").at(-1));
