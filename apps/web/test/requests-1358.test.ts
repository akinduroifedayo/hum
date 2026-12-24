import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import type { RequestStatus, SiteRequest, WorkOrder } from "@hum/session";
import { decidedBy, requestCard } from "../src/request-view-model.ts";
import type { RequestsApi } from "../src/requests-api.ts";
import { liftToast } from "../src/shell/lift-toast.ts";
import { type Drawn, mount, unmountAll } from "./drive-component.ts";

// Deciding a request and tracking its outcome on web (#1358): the decision
// and the work are two facts, on the staff page and on the requester's.

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { boardTabs, BoardSwitch, typedIn, wholeCodes } = await import(
  "../src/requests/TriagePage.tsx"
);
const { RequestOutcome } = await import("../src/requests/RequestRecord.tsx");
const { Status } = await import("../src/requests/StatusPage.tsx");
const { Frame, Guard } = await import("../src/requests/Frame.tsx");
const { SentCard } = await import("../src/requests/RequestForm.tsx");

const ZONE = "America/Chicago";
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|")
    .replaceAll("&#x27;", "'");

const request = (over: Partial<SiteRequest> = {}): SiteRequest => ({
  id: "r1",
  site_id: "s1",
  asset_id: null,
  location_id: "l1",
  description: "Dock leveler stops halfway",
  state: "sent",
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at: "2026-12-21T14:12:00.000Z",
  created_by: null,
  photos: [],
  ...over,
});

const status = (over: Partial<RequestStatus> = {}): RequestStatus => ({
  site: { name: "Dallas Plant 02", time_zone: ZONE },
  place: {
    kind: "location",
    name: "Dock 3",
    code: "DL-1",
    path: ["Dock 3", "Shipping"],
    picture: { kind: "none" },
  } as RequestStatus["place"],
  label: "lbl",
  description: "Dock leveler stops halfway",
  sent_at: "2026-12-21T14:12:00.000Z",
  photos: [],
  decision: { state: "sent" },
  email_updates: "none",
  ...over,
});

const statusPage = (of: RequestStatus) => {
  Object.assign(globalThis, {
    window: { location: { origin: "https://hum.example.test", hash: "" } },
  });
  return renderToStaticMarkup(
    createElement(Status, {
      status: of,
      token: "tok",
      api: {} as RequestsApi,
      onChanged: () => {},
    }),
  );
};

describe("the switch between requests, work orders and the week", () => {
  it("keeps the order and the counts, and leaves requests out for those who can't decide them", () => {
    const all = boardTabs({
      requests: 5,
      workOrders: 1204,
      showRequests: true,
    });
    assert.deepEqual(
      all.map(({ id, count }) => [id, count]),
      [
        ["requests", 5],
        ["work_orders", 1204],
        ["week", null],
      ],
    );
    assert.deepEqual(
      boardTabs({ requests: 5, workOrders: 3, showRequests: false }).map(
        ({ id }) => id,
      ),
      ["work_orders", "week"],
    );
  });

  it("names each tab with its count, zero included, and none while it is unknown", () => {
    const html = (requests: number | null) =>
      renderToStaticMarkup(
        createElement(BoardSwitch, {
          board: "requests",
          onBoard: () => {},
          requests,
          workOrders: 1204,
          showRequests: true,
        }),
      );
    assert.match(html(0), /aria-label="Requests 0"/);
    assert.match(html(0), /aria-label="Work orders 1,204"/);
    assert.match(html(null), /aria-label="Requests"/);
  });
});

describe("what was decided, and how the work is going", () => {
  const order = {
    id: "w1",
    code: "WO-0014",
    title: "Repair dock leveler",
    status: "in_progress",
    asset_id: null,
    location_id: "l1",
    priority: 2,
    created_at: "2026-12-22T14:00:00.000Z",
  } as WorkOrder;
  const approved = request({
    state: "approved",
    work_order_id: "w1",
    decided_at: "2026-12-22T13:52:00.000Z",
    decided_by: "u1",
    decided_by_name: "Priya Nair",
  });

  it("says who decided and when, without the work order's state", () => {
    assert.equal(
      decidedBy(approved, ZONE),
      "By Priya Nair · Tue 22 Dec, 07:52",
    );
    assert.equal(
      decidedBy({ decided_by_name: null, decided_at: null }, ZONE),
      "By — · —",
    );
  });

  it("shows the decision and the work order on lines of their own", () => {
    const html = renderToStaticMarkup(
      createElement(RequestOutcome, {
        request: approved,
        card: requestCard(approved, [order], new Map(), new Map()),
        carried: null,
        planners: null,
        timeZone: ZONE,
        onOpenOrder: () => {},
      }),
    );
    const rows = html.split("<dt>").slice(1).map(text);
    const decision = rows.find((row) => row.startsWith("Decision"));
    const work = rows.find((row) => row.startsWith("Work order"));
    assert.ok(decision && work);
    assert.match(decision, /Approved/);
    assert.match(decision, /Priya Nair/);
    assert.doesNotMatch(decision, /In progress|WO-0014/);
    assert.match(work, /WO-0014/);
    assert.match(work, /In progress/);
    assert.doesNotMatch(work, /Approved/);
  });

  it("gives back only what the person wrote when someone decided first", () => {
    const place = request();
    assert.equal(
      typedIn({ kind: "reject", reason: " Fixed on Monday " }, place),
      "Fixed on Monday",
    );
    assert.equal(typedIn({ kind: "merge", work_order_id: "w1" }, place), null);
  });
});

describe("the requester's own page", () => {
  it("opens with where the request stands, then the words, the photo, any message and what happened", () => {
    const page = text(
      statusPage(
        status({
          decision: {
            state: "approved",
            decided_at: "2026-12-22T13:52:00.000Z",
            work_order_status: "in_progress",
          },
          messages: [
            {
              id: "m1",
              body: "We have the part.",
              sent_at: "2026-12-22T15:00:00.000Z",
              edited: false,
            },
          ],
        }),
      ),
    );
    const order = [
      "Approved",
      "Work status",
      "Dock leveler stops halfway",
      "We have the part.",
      "DL-1",
      "What’s happened",
    ].map((part) => page.indexOf(part));
    assert.ok(!order.includes(-1), String(order));
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
  });

  it("puts the whole reason under a rejection, before the words", () => {
    const reason = "Duplicate of the job already planned.\nSee the board.";
    const html = statusPage(
      status({
        decision: {
          state: "rejected",
          decided_at: "2026-12-22T13:52:00.000Z",
          reason,
        },
      }),
    );
    assert.ok(html.includes(reason));
    assert.ok(html.indexOf(reason) < html.indexOf("Dock leveler"));
    assert.doesNotMatch(html, /Work status/);
  });

  it("marks one step as the current one", () => {
    const html = statusPage(
      status({
        decision: {
          state: "approved",
          decided_at: "2026-12-22T13:52:00.000Z",
          work_order_status: "complete",
        },
      }),
    );
    assert.equal(html.match(/aria-current="step"/g)?.length, 1);
  });

  it("names no site and no request on a page that can't be shown", () => {
    const html = renderToStaticMarkup(
      createElement(
        Frame,
        null,
        createElement(Guard, {
          icon: "alert",
          title: "Not found",
          body: ["No"],
        }),
      ),
    );
    assert.doesNotMatch(html, /No account needed/);
    assert.equal(html.match(/<h1/g)?.length, 1);
  });
});

describe("the page after a report is sent", () => {
  it("moves to its heading, so it is read out and Tab goes on from there", () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { location: { origin: "https://hum.example" } },
    });
    const focused: unknown[] = [];
    try {
      mount(
        SentCard as Drawn["type"],
        { site: "Site", token: "t", email: null, onAnother: () => {} },
        (element) => ({ focus: () => focused.push(element.props) }),
      ).tree();
    } finally {
      unmountAll();
      if (before) Object.defineProperty(globalThis, "window", before);
      else Reflect.deleteProperty(globalThis, "window");
    }
    assert.equal(focused.length, 1);
    const [heading] = focused as { id: string; tabIndex: number }[];
    assert.equal(heading?.id, "req-sent-title");
    assert.equal(heading?.tabIndex, -1);
  });
});

describe("the request screen, web (#1358)", () => {
  it("keeps a work order code on one line in a sentence", () => {
    const html = renderToStaticMarkup(
      wholeCodes("Merged into WO-0021 by Sam. See M-304."),
    );
    assert.equal(
      html.replace(/<[^>]+>/g, ""),
      "Merged into WO-0021 by Sam. See M-304.",
    );
    assert.deepEqual(
      [...html.matchAll(/<span class="triage-code">([^<]+)</g)].map(
        (match) => match[1],
      ),
      ["WO-0021", "M-304"],
    );
  });

  it("keeps the action bar under the request list drawer", () => {
    const layer = (file: string, rule: string) => {
      const css = readFileSync(
        new URL(`../src/${file}`, import.meta.url),
        "utf8",
      );
      const body = css.split(`\n${rule} {`)[1]?.split("}")[0] ?? "";
      return Number(/z-index: (\d+)/.exec(body)?.[1]);
    };
    assert.ok(
      layer("requests.css", ".triage-bar") <
        layer("shell.css", ".shell-tray.is-drawer"),
    );
  });

  it("lifts a toast over the decision buttons on a narrow page, and lets go when they leave", () => {
    const seen: Array<string | null> = [];
    const shell = {
      style: {
        setProperty: (name: string, value: string) =>
          seen.push(`${name} ${value}`),
        removeProperty: () => seen.push(null),
      },
    };
    const bar = { offsetHeight: 108, closest: () => shell };
    const before = globalThis.ResizeObserver;
    let grown = () => {};
    globalThis.ResizeObserver = class {
      constructor(measure: () => void) {
        grown = measure;
      }
      observe() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const letGo = liftToast(bar as unknown as HTMLElement);
      bar.offsetHeight = 64;
      grown();
      letGo?.();
    } finally {
      globalThis.ResizeObserver = before;
    }
    assert.deepEqual(seen, [
      "--toast-action-bar-height 108px",
      "--toast-action-bar-height 64px",
      null,
    ]);
    const page = readFileSync(
      new URL("../src/requests/TriagePage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(page, /<div ref=\{liftToast\} className="wo-bar triage-bar">/);
  });
});
