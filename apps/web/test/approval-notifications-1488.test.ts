import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  type NotificationEntry,
  type NotificationKind,
  type NotificationView,
  type NotificationWhatParams,
  type WaitingCounts,
} from "@hum/session";
import { inboxBadge } from "../src/agent-proposals-model.ts";
import type { Fetch } from "../src/api-call.ts";
import type { Approvals } from "../src/conflicts/useApprovals.ts";
import type { Notifications } from "../src/notifications/useNotifications.ts";
import { createNotificationsApi } from "../src/notifications-api.ts";
import {
  kindIcon,
  recordTarget,
  waitingRows,
  whenText,
} from "../src/notifications-model.ts";
import type { WorkOrders } from "../src/work-orders/useWorkOrders.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import { decision, GRACE, item, queue } from "./approval-items.ts";
import { elements, mount, nameOf, one, unmountAll } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// What the web shows and asks for once approvals notify (#1488). All names are
// invented.
const { ApprovalsInbox } = await import("../src/conflicts/ApprovalsInbox.tsx");
const { useNotifications } = await import(
  "../src/notifications/useNotifications.ts"
);
const { NotificationList, Row } = await import(
  "../src/notifications/NotificationList.tsx"
);
const { NotificationSettingsPage } = await import(
  "../src/notifications/NotificationSettingsPage.tsx"
);
const { useWorkOrders } = await import("../src/work-orders/useWorkOrders.ts");
const { renderToStaticMarkup } = await import("react-dom/server");

const NOW = new Date("2026-12-23T20:30:00.000Z");
const page = globalThis as { document?: unknown; window?: unknown };
const had = { window: page.window };
let cameBack = () => {};
before(() => {
  page.document = {
    hidden: false,
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(kind: string, run: () => void) {
      if (kind === "visibilitychange") cameBack = run;
    },
    removeEventListener() {},
  };
  page.window = {
    setInterval: (run: () => void, ms: number) => setInterval(run, ms),
    clearInterval: (timer: NodeJS.Timeout) => clearInterval(timer),
    addEventListener() {},
    removeEventListener() {},
  };
});
afterEach(() => {
  unmountAll();
  mock.timers.reset();
});
after(() => {
  delete page.document;
  Object.assign(globalThis, had);
});

const waits = (count: number | null): WaitingCounts => ({
  requests: null,
  conflicts: null,
  review: null,
  approvals:
    count === null
      ? null
      : {
          count,
          oldest_at: count ? "2026-12-21T20:30:00.000Z" : null,
          oldest_age_seconds: count ? 172_800 : null,
        },
});

describe("the count of approvals that wait", () => {
  /** The shell's counts over a Hum that answers each ask when the test says. */
  async function shell() {
    const asked: {
      site: string | null;
      automatic: boolean;
      give: (count: number | null) => Promise<void>;
    }[] = [];
    const fetchImpl: Fetch = async (input, init) => {
      const url = new URL(String(input), "http://hum.test");
      if (!url.pathname.endsWith("/waiting"))
        return Response.json({ notifications: [], next: null });
      return new Promise((resolve) => {
        asked.push({
          site: url.searchParams.get("site"),
          automatic:
            new Headers(init?.headers).get(AUTOMATIC_READ_HEADER) === "1",
          give: async (count) => {
            resolve(Response.json(waits(count)));
            await settle();
          },
        });
      });
    };
    let hook!: Notifications;
    const props = {
      api: createNotificationsApi(fetchImpl),
      siteId: "s1",
      enabled: true,
      open: null,
      online: true,
      onSignedOut() {},
    };
    const drawn = mount((given) => {
      hook = useNotifications(given as never);
      return null;
    }, props);
    const now = () => {
      // The inbox lives outside React, so ask for a fresh render.
      drawn.update(props);
      drawn.tree();
      return hook;
    };
    now();
    now();
    await settle();
    return {
      asked,
      now,
      count: () => now().waiting?.approvals?.count,
      to: async (siteId: string) => {
        drawn.update(Object.assign(props, { siteId }));
        now();
        await settle();
      },
    };
  }

  it("drops at once with the person's own answer, and no older read raises it", async () => {
    const at = await shell();
    await at.asked[0]?.give(10);
    assert.equal(at.count(), 10);
    at.now().reloadCounts();
    await settle();
    const taken = at.now().answeringApproval();
    taken();
    assert.equal(at.count(), 9, "before anything is read again");
    await at.asked[1]?.give(10);
    assert.equal(at.count(), 9, "asked before the answer");
    at.now().reloadCounts();
    await settle();
    await at.asked[2]?.give(7);
    assert.equal(at.count(), 7, "Hum's own word settles it");
  });

  it("takes one off once, when a read during the answer already left it out", async () => {
    const at = await shell();
    await at.asked[0]?.give(10);
    const taken = at.now().answeringApproval();
    at.now().reloadCounts();
    await settle();
    await at.asked[1]?.give(9);
    taken();
    assert.equal(at.count(), 9);
  });

  it("keeps an answer at one site out of another's count, and shows neither's at the other", async () => {
    const at = await shell();
    await at.asked[0]?.give(3);
    const taken = at.now().answeringApproval();
    await at.to("s2");
    assert.equal(at.count(), undefined);
    await at.asked.at(-1)?.give(5);
    taken();
    assert.equal(at.count(), 5);
    assert.deepEqual(
      at.asked.map(({ site }) => site),
      ["s1", "s2"],
    );
  });

  it("counts for a timer only when a timer led to it", async () => {
    const at = await shell();
    at.now().reloadCounts();
    at.now().reloadCounts(true);
    await settle();
    assert.deepEqual(
      at.asked.map(({ automatic }) => automatic),
      [false, false, true],
    );
  });

  it("is told by the page that an answer goes, was taken, and is over", async () => {
    const said: string[] = [];
    let refuse = false;
    const approvals: Approvals = {
      queue: queue([item("a1"), item("a2")]),
      shown: true,
      known: true,
      failed: false,
      scope: "me",
      setScope() {},
      reload() {},
      answered() {},
      reasons: {},
      setReason() {},
      hold() {},
    };
    const inbox = mount(ApprovalsInbox as never, {
      api: {
        item: async (id: string) => ({ ok: true, value: item(id) }),
        pastWork: async () => ({
          ok: false,
          error: { error: "no_connection" },
        }),
        decide: async (id: string) => {
          said.push("sent");
          return refuse
            ? { ok: false, error: { error: "no_connection" } }
            : { ok: true, value: decision(id) };
        },
      },
      approvals,
      personId: GRACE.id,
      siteName: "Dallas Plant 02",
      timeZone: "America/Chicago",
      layout: "wide",
      online: true,
      segments: null,
      opening: null,
      onOpened() {},
      notify() {},
      onOpenOrder() {},
      counts: {
        reloadCounts: () => said.push("read again"),
        answeringApproval: () => {
          said.push("answering");
          return () => said.push("one less");
        },
      },
      onSignedOut() {},
    });
    const settled = async () => {
      for (let turn = 0; turn < 3; turn++) {
        inbox.tree();
        await settle();
      }
    };
    await settled();
    one(inbox.tree(), "ApprovalFoot").props.onApprove();
    await settled();
    assert.deepEqual(said.splice(0), [
      "answering",
      "sent",
      "one less",
      "read again",
    ]);
    refuse = true;
    one(inbox.tree(), "ApprovalFoot").props.onApprove();
    await settled();
    assert.deepEqual(said, ["answering", "sent"], "nobody knows if it counted");
  });

  it("is hidden when null, stays without a number at 0, and is never red", () => {
    const rowsAt = (count: number | null) =>
      waitingRows(waits(count), "Conflict Inbox", NOW);
    assert.deepEqual(rowsAt(null), []);
    assert.deepEqual(waitingRows(null, "Conflict Inbox", NOW), []);
    const [none] = rowsAt(0);
    assert.deepEqual(
      [none?.count, none?.sub],
      [0, "Nothing is waiting for your approval"],
    );
    const [four] = rowsAt(4);
    assert.deepEqual(
      [four?.key, four?.sub, four?.tone],
      ["approvals", "4 waiting · oldest 2 d", "neutral"],
    );
    assert.deepEqual(inboxBadge(0, 4), { count: 4, alert: false });
    assert.deepEqual(inboxBadge(2, 4), { count: 2, alert: true });
  });
});

const entry = (
  kind: NotificationKind,
  params: NotificationWhatParams,
  name: string | null,
): NotificationEntry => ({
  what: { kind, key: "k", params },
  actor: name === null ? null : { name, role: "Manager" },
  at: "2026-12-23T15:41:00Z",
  comment_id: null,
});
const row = (
  entries: NotificationEntry[],
  over: Partial<NotificationView> = {},
): NotificationView => {
  const [latest] = entries;
  assert.ok(latest);
  return {
    id: "n1",
    site_id: "s1",
    kind: latest.what.kind,
    record_table: "work_order",
    record_id: "w1",
    code: "WO-0142",
    title: "Replace press seal",
    what: latest.what,
    actor: latest.actor,
    at: latest.at,
    first_at: latest.at,
    unread: true,
    update_count: entries.length,
    items: entries.length > 1 ? entries : [],
    comment_id: null,
    ...over,
  };
};
const REJECTED = entry(
  "approval_rejected",
  { by: "Grace Mensah", reason: "Too dear" },
  "Grace Mensah",
);
const APPROVED = entry("approval_approved", { by: "Sam Kim" }, "Sam Kim");
const MOVED = entry(
  "approval_reassigned",
  { by: "Ada Admin", to: "Omar Haddad" },
  "Ada Admin",
);
const HELD = entry("work_on_hold", {}, "Luis Ortega");

it("discloses the upgrade count on demand and ignores an old site's reply", async () => {
  const shown = row([entry("approval_upgrade_summary", { count: 1 }, null)], {
    record_table: "site",
    record_id: "s1",
    code: null,
    title: "Approvals",
  });
  const opened: NotificationView[] = [];
  const pending: ((title: string) => void)[] = [];
  const part = mount(Row as never, {
    row: shown,
    now: NOW,
    timeZone: "America/Chicago",
    onOpen: (link: NotificationView) => opened.push(link),
    upgradeOrders: () =>
      new Promise((resolve) =>
        pending.push((title) =>
          resolve({
            ok: true,
            value: {
              count: 1,
              next: null,
              orders: [{ id: title, code: "WO-1", title }],
            },
          }),
        ),
      ),
  });
  const toggle = () =>
    elements(part.tree()).find((e) => e.props.className === "notif-updates")
      ?.props;
  assert.equal(toggle()?.["aria-expanded"], false);
  assert.equal(toggle()?.children[0], "1 work order");
  assert.equal(pending.length, 0);
  toggle()?.onClick();
  assert.equal(toggle()?.["aria-expanded"], true);
  const detail = one(part.tree(), "UpgradeOrders");
  const list = mount(detail.type, detail.props);
  list.tree();
  list.update({
    ...detail.props,
    site: "s2",
    row: { ...shown, site_id: "s2", id: "n2" },
  });
  list.tree();
  pending[1]?.("Current");
  pending[0]?.("Old");
  await settle();
  one(list.tree(), "button").props.onClick();
  assert.deepEqual(
    opened.map((link) => [link.site_id, link.id, link.record_id]),
    [["s2", "n2", "Current"]],
  );
  toggle()?.onClick();
  assert.equal(toggle()?.["aria-expanded"], false);
});

describe("an approval's row", () => {
  const drawn = (shown: NotificationView) => {
    const list = mount(NotificationList as never, {
      notifications: {
        feed: {
          filter: "all",
          load: "loaded",
          rows: [shown],
          next: null,
          more: "idle",
        },
        unread: { count: 1, more: false },
        waiting: null,
        online: true,
      },
      timeZone: "America/Chicago",
      onOpenRow() {},
      onOpenWaiting() {},
    });
    const element = elements(list.tree()).find((e) => nameOf(e) === "Row");
    assert.ok(element && typeof element.type === "function");
    const part = mount(element.type as never, element.props);
    elements(part.tree())
      .find((e) => e.props.className === "notif-updates")
      ?.props.onClick();
    return renderToStaticMarkup(part.tree() as never);
  };
  const times = (html: string, words: string) => html.split(words).length - 1;
  const when = () => whenText(REJECTED.at, new Date(), "America/Chicago").text;

  it("names the person once, and keeps the time", () => {
    for (const [news, name] of [
      [REJECTED, "Grace Mensah"],
      [APPROVED, "Sam Kim"],
      [MOVED, "Ada Admin"],
    ] as const) {
      const html = drawn(row([news]));
      assert.equal(times(html, name), 1, name);
      assert.equal(times(html, when()), 1, name);
    }
  });

  it("names each person once in a group, and still names who did the rest", () => {
    const html = drawn(row([APPROVED, REJECTED, MOVED, HELD]));
    for (const name of ["Sam Kim", "Grace Mensah", "Ada Admin", "Luis Ortega"])
      assert.equal(times(html, name), 1, name);
    assert.equal(times(html, when()), 5, "the row's and each entry's");
    assert.match(drawn(row([HELD])), /Luis Ortega, Manager/);
  });

  it("has the approval stamp", () => {
    for (const { what } of [APPROVED, REJECTED, MOVED])
      assert.equal(kindIcon(what.kind, what.params), "approval");
  });

  it("opens the approval that waits, and the work order for what came of one", () => {
    const at = { approval_id: "a1" };
    const waiting = entry("approval_waiting", {}, "Priya Nair");
    assert.deepEqual(recordTarget(row([waiting], at)), {
      kind: "approval",
      id: "a1",
      orderId: "w1",
    });
    for (const news of [APPROVED, REJECTED, MOVED])
      assert.deepEqual(recordTarget(row([news], at)), {
        kind: "work_order",
        id: "w1",
      });
  });
});

it("asks for the work order list by a timer as a timer, and for the person who comes back as theirs", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const asked: boolean[] = [];
  const api = createWorkOrdersApi(async (_, init) => {
    asked.push(new Headers(init?.headers).get(AUTOMATIC_READ_HEADER) === "1");
    return Response.json({ error: "server_error" }, { status: 500 });
  });
  let works!: WorkOrders;
  const drawn = mount(
    (given) => {
      works = useWorkOrders(given as never);
      return null;
    },
    {
      api,
      siteId: "s1",
      online: true,
      active: true,
      refreshProjection: false,
      watchQueue: true,
    },
  );
  const turn = async () => {
    await settle();
    drawn.tree();
  };
  drawn.tree();
  await turn();
  assert.deepEqual(asked.splice(0), [false], "opening the page");
  mock.timers.tick(2000);
  await turn();
  assert.deepEqual(asked.splice(0), [true]);
  cameBack();
  await turn();
  works.reload();
  await turn();
  assert.deepEqual(asked, [false, false]);
});

it("tells Hum the full list was opened, also straight from the open panel", async () => {
  const asked: string[] = [];
  const api = createNotificationsApi(async (input) => {
    const url = new URL(String(input), "http://hum.test");
    if (url.pathname.endsWith("/waiting")) return Response.json(waits(0));
    asked.push(url.searchParams.get("opened") ?? "timer");
    return Response.json({ notifications: [], next: null });
  });
  const props = {
    api,
    siteId: "s1",
    enabled: true,
    open: null as "panel" | "page" | null,
    online: true,
    onSignedOut() {},
  };
  const drawn = mount((given) => {
    useNotifications(given as never);
    return null;
  }, props);
  const show = async (open: typeof props.open) => {
    for (let turn = 0; turn < 2; turn++) {
      drawn.update({ ...props, open });
      drawn.tree();
      await settle();
    }
    return asked.splice(0).filter((opened) => opened === "1").length;
  };
  assert.equal(await show(null), 0);
  assert.equal(await show("panel"), 1);
  assert.equal(await show("page"), 1);
  assert.equal(await show("page"), 0, "it still shows");
});

describe("the push switch of what came of an approval", () => {
  const event = (kind: string) => ({
    kind,
    inbox: true,
    push: true,
    email: false,
  });
  const kinds = ["approval_waiting", "approval_rejected", "mentioned"];
  const base = { site_id: "s1", mail: true, version: 1 };
  const views = {
    mine: {
      ...base,
      push_mode: "fetch",
      choices: {},
      events: kinds.map((kind) => ({
        ...event(kind),
        site_push: true,
        site_email: false,
        chosen: null,
      })),
      quiet: null,
      any_hour_urgent: false,
      crews: [],
      now: { quiet: null, held: 0, until: null },
    },
    site: {
      ...base,
      events: kinds.map((kind) => ({ ...event(kind), rule_push: true })),
    },
  };
  for (const mode of ["mine", "site"] as const)
    it(`says Rejections only beside it and to a screen reader (${mode})`, async () => {
      const fetched = mock.method(globalThis, "fetch", async () =>
        Response.json(views[mode]),
      );
      const shown = mount(NotificationSettingsPage as never, {
        mode,
        siteId: "s1",
        siteName: "Dallas Plant 02",
        timeZone: "America/Chicago",
        online: true,
        onBack() {},
        onSessionChanged() {},
        onDirty() {},
      });
      shown.tree();
      await settle();
      const all = elements(shown.tree());
      fetched.mock.restore();
      const notes = all.filter((e) => e.props.className === "notif-note");
      assert.deepEqual(
        notes.map((e) => e.props.children),
        ["Rejections only"],
      );
      const switches = all.filter((e) => nameOf(e) === "AiSwitch");
      assert.deepEqual(
        switches
          .filter((e) => e.props.describedBy)
          .map((e) => [e.props.id, e.props.describedBy]),
        [["delivery-approval_rejected-push", notes[0]?.props.id]],
      );
    });
});

describe("the open upgrade list", () => {
  function disclosure(online = true, returnOrder?: string) {
    const shown = row(
      [entry("approval_upgrade_summary", { count: 28 }, null)],
      {
        record_table: "site",
        record_id: "s1",
        code: null,
        title: "Approvals",
      },
    );
    const pending: {
      after: string | null;
      automatic: boolean;
      answer: (response: Response) => void;
    }[] = [];
    const api = createNotificationsApi(
      async (input, init) =>
        new Promise((answer) =>
          pending.push({
            after: new URL(String(input), "http://hum.test").searchParams.get(
              "after",
            ),
            automatic:
              new Headers(init?.headers).get(AUTOMATIC_READ_HEADER) === "1",
            answer,
          }),
        ),
    );
    const props = {
      row: shown,
      now: NOW,
      timeZone: "America/Chicago",
      online,
      check: "0",
      returnOrder,
      upgradeOrders: api.upgradeOrders,
      refresh: mock.fn(),
      onOpen() {},
    };
    const part = mount(Row as never, props);
    const toggle = () =>
      elements(part.tree()).find((e) => e.props.className === "notif-updates")
        ?.props;
    if (!returnOrder) toggle()?.onClick();
    const detail = () => one(part.tree(), "UpgradeOrders");
    let list = mount(detail().type, detail().props);
    list.tree();
    const reopen = () => {
      toggle()?.onClick();
      list = mount(detail().type, detail().props);
      list.tree();
    };
    const update = (count: number, connected = true) => {
      const wasOpen = toggle()?.["aria-expanded"];
      props.check = String(Number(props.check) + 1);
      props.online = connected;
      props.row = { ...shown, what: { ...shown.what, params: { count } } };
      part.update(props);
      if (!toggle()?.["aria-expanded"]) return;
      if (wasOpen) list.update(detail().props);
      else list = mount(detail().type, detail().props);
      list.tree();
    };
    const send = async (index: number, response: Response) => {
      const request = pending[index];
      assert.ok(request, `request ${index}`);
      request.answer(response);
      await settle();
      list.tree();
    };
    const page = (index: number, ids: number[], version: string) => {
      const start = ids.findIndex((n) => uuid(n) === pending[index]?.after) + 1;
      const orders = ids
        .slice(start, start + 25)
        .map((n) => ({ id: uuid(n), code: `WO-${n}`, title: `Seal ${n}` }));
      return send(
        index,
        Response.json(
          {
            count: ids.length,
            orders,
            next: start + 25 < ids.length ? orders.at(-1)?.id : null,
          },
          { headers: { "X-Hum-Orders-Version": version } },
        ),
      );
    };
    const links = () =>
      elements(list.tree()).flatMap((e) => e.props["data-order"] ?? []);
    const more = () => {
      elements(list.tree())
        .find((e) => e.props.className === "notif-text-btn")
        ?.props.onClick();
      list.tree();
    };
    return {
      pending,
      part,
      toggle,
      get list() {
        return list;
      },
      update,
      send,
      page,
      links,
      more,
      reopen,
      refresh: props.refresh,
    };
  }
  const uuid = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const ids = Array.from({ length: 28 }, (_, i) => i + 1);

  for (const [status, error] of [
    [404, "not_found"],
    [403, "no_inbox"],
    [401, "session_ended"],
  ] as const) {
    it(`stops after ${status} even when refresh retains the summary and allows retry`, async () => {
      const at = disclosure();
      await at.page(0, ids, "a");
      at.update(28);
      for (const index of [1, 2]) {
        await at.send(index, Response.json({ error }, { status }));
        assert.deepEqual(at.links(), []);
        assert.equal(at.part.tree(), null);
        assert.equal(at.refresh.mock.callCount(), index);
        at.update(28);
        at.update(28);
        assert.equal(at.pending.length, index + 1);
        assert.equal(at.toggle()?.["aria-expanded"], false);
        at.reopen();
        assert.equal(at.pending[index + 1]?.after, null);
      }
      await at.page(3, [29], "b");
      assert.deepEqual(at.links(), [uuid(29)]);
    });
  }

  it("rechecks a refused disclosure when a poll changes the summary count", async () => {
    const at = disclosure();
    await at.send(0, Response.json({ error: "not_found" }, { status: 404 }));
    at.update(28);
    assert.equal(at.pending.length, 1);
    at.update(1);
    await at.page(1, [29], "b");
    assert.deepEqual(at.links(), [uuid(29)]);
  });

  it("reopens to a later page by identity, regardless of UUID order", async () => {
    const at = disclosure(true, uuid(1));
    assert.equal(at.toggle()?.["aria-expanded"], true);
    const byRequest = [...ids].reverse();
    await at.page(0, byRequest, "a");
    assert.equal(at.pending[1]?.after, uuid(4));
    await at.page(1, byRequest, "a");
    assert.deepEqual(at.links(), byRequest.map(uuid));
    at.toggle()?.onClick();
    assert.equal(at.toggle()?.["aria-expanded"], false);
  });

  it("drops the returning page when access goes while seeking the link", async () => {
    const at = disclosure(true, uuid(27));
    await at.page(0, ids, "a");
    at.update(27);
    await at.send(2, Response.json({ error: "not_found" }, { status: 404 }));
    await at.page(1, ids, "a");
    assert.deepEqual(at.links(), []);
    assert.equal(at.refresh.mock.callCount(), 1);
  });

  it("takes the detail count and matching sentence on open, including singular", async () => {
    const at = disclosure();
    await at.page(0, [2], "a");
    assert.equal(at.toggle()?.children[0], "1 work order");
    assert.equal(
      one(at.part.tree(), "What").props.text,
      "1 work order from before the upgrade waits for your approval.",
    );
    assert.deepEqual(at.links(), [uuid(2)]);
    assert.equal(at.refresh.mock.callCount(), 0);
  });

  it("rebuilds a changed prefix even on an equal total and rechecks just once on an unchanged poll", async () => {
    const at = disclosure();
    await at.page(0, ids, "a");
    at.more();
    const swapped = [...ids.slice(1), 29];
    await at.page(1, swapped, "b");
    assert.deepEqual(at.links(), []);
    assert.equal(at.pending[2]?.after, null);
    await at.page(2, swapped, "b");
    await at.page(3, swapped, "b");
    assert.deepEqual(at.links(), swapped.map(uuid));
    at.update(28);
    assert.equal(at.pending[4]?.automatic, true);
    await at.page(4, swapped, "b");
    assert.equal(at.pending.length, 5);
    at.update(25);
    assert.deepEqual(at.links(), []);
    await at.page(5, ids.slice(3), "c");
    assert.deepEqual(at.links(), ids.slice(3).map(uuid));
    assert.equal(at.toggle()?.["aria-expanded"], true);
    assert.equal(at.refresh.mock.callCount(), 0);
  });

  it("retains page one on 500, retries the cursor and accepts several changes during paging", async () => {
    const at = disclosure();
    await at.page(0, ids, "a");
    at.more();
    await at.send(1, Response.json({ error: "not_found" }, { status: 500 }));
    assert.deepEqual(at.links(), ids.slice(0, 25).map(uuid));
    const failure = one(at.list.tree(), "TryAgain");
    assert.ok(
      elements(at.list.tree())
        .filter((e) => e.type === "li")
        .every((e) => !e.props.role),
    );
    failure.props.onClick();
    at.list.tree();
    assert.equal(at.pending[2]?.after, uuid(25));
    await at.page(2, ids.slice(4), "b");
    await at.page(3, ids.slice(4), "b");
    assert.deepEqual(at.links(), ids.slice(4).map(uuid));
    assert.equal(at.toggle()?.children[0], "24 work orders");
    assert.equal(
      one(at.part.tree(), "What").props.text,
      "24 work orders from before the upgrade wait for your approval.",
    );
  });

  it("waits offline, reloads on reconnect and ignores a late page after revocation", async () => {
    const at = disclosure(false);
    assert.equal(at.pending.length, 0);
    assert.equal(one(at.list.tree(), "LoadFailed").props.offline, true);
    at.update(28);
    await at.page(0, ids, "a");
    at.more();
    at.update(28);
    await at.send(2, Response.json({ error: "not_found" }, { status: 404 }));
    await at.page(1, ids, "a");
    assert.deepEqual(at.links(), []);
    assert.equal(at.part.tree(), null);
    assert.equal(at.refresh.mock.callCount(), 1);
  });
});

it("consumes the return once, only for the same open Inbox and visit", async () => {
  const shown = row([entry("approval_upgrade_summary", { count: 2 }, null)]);
  const api = createNotificationsApi(async () =>
    Response.json({ notifications: [shown], next: null }),
  );
  const props = {
    api,
    personId: "p",
    siteId: "s1",
    roles: "Planner",
    enabled: true,
    open: "panel" as string | null,
    online: true,
    onSignedOut() {},
  };
  const arrivals: string[] = [];
  let inbox!: Notifications;
  const drawn = mount((given) => {
    inbox = useNotifications(given as never);
    if (inbox.upgradeReturn && inbox.feed.load === "loaded")
      arrivals.push(inbox.upgradeReturn.orderId);
    return null;
  }, props);
  async function draw() {
    await settle();
    drawn.update(props);
    drawn.tree();
  }
  await draw();
  await draw();
  inbox.reopenUpgrade(shown.id, "mine");
  await draw();
  await draw();
  assert.deepEqual(arrivals, ["mine"]);
  for (const change of [
    { personId: "other" },
    { siteId: "other" },
    { roles: "Viewer" },
    { open: null },
  ]) {
    inbox.reopenUpgrade(shown.id, "old");
    drawn.update({ ...props, ...change });
    drawn.tree();
    await draw();
    await draw();
  }
  assert.deepEqual(arrivals, ["mine"]);
});

it("rechecks open links on a failed background feed, without opening the feed, and clears on loss of access", async () => {
  const shown = row([entry("approval_upgrade_summary", { count: 2 }, null)]);
  let status = 200;
  const reads: boolean[] = [];
  const api = createNotificationsApi(async (input, init) => {
    const url = new URL(String(input), "http://hum.test");
    if (url.searchParams.get("filter") !== "all")
      return Response.json({ notifications: [], next: null });
    reads.push(url.searchParams.has("opened"));
    if (status !== 200) {
      assert.equal(new Headers(init?.headers).get(AUTOMATIC_READ_HEADER), "1");
      return Response.json({ error: "no_inbox" }, { status });
    }
    return Response.json({ notifications: [shown], next: null });
  });
  const props = {
    api,
    personId: "p",
    siteId: "s1",
    enabled: true,
    open: "page",
    online: true,
    onSignedOut() {},
  };
  let inbox!: Notifications;
  const drawn = mount((given) => {
    inbox = useNotifications(given as never);
    return null;
  }, props);
  async function draw() {
    await settle();
    drawn.update(props);
    drawn.tree();
  }
  await draw();
  await draw();
  const check = inbox.ordersCheck;
  assert.equal(inbox.feed.rows.length, 1);
  status = 503;
  inbox.refreshAutomatically();
  await draw();
  assert.notEqual(inbox.ordersCheck, check);
  assert.equal(inbox.feed.rows.length, 1);
  status = 403;
  inbox.refreshAutomatically();
  await draw();
  assert.equal(inbox.feed.rows.length, 0);
  assert.deepEqual(reads, [true, false, false]);
});
