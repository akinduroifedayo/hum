import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { it } from "node:test";
import {
  emptyPlan,
  type ReadinessCheck,
  type WaitingApproval,
  type WorkOrder,
} from "@hum/session";
import "./drive-component.ts";

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ChecksPanel } = await import("../src/work-orders/RecordPanels.tsx");
const { LeadAction } = await import("../src/work-orders/RecordPage.tsx");
const { OrderStatePill } = await import("../src/work-orders/OrderApproval.tsx");
const { WeekBlock } = await import("../src/planner/WeekPmTiles.tsx");

const waiting: WaitingApproval = {
  id: "a1",
  version: 1,
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r1", name: "Big jobs" },
  asked_at: "2026-12-22T14:00:00.000Z",
  waits_for: { kind: "person", id: "p1", name: "Grace Mensah" },
  backup: { id: "p2", name: "Sam Kim" },
};
const permit = { check: "permit_or_lockout", met: false } as ReadinessCheck;
const order = (over: Partial<WorkOrder> = {}): WorkOrder =>
  ({
    id: "w",
    code: "WO-1067",
    title: "Rebuild the gearbox",
    work_type: "corrective",
    status: "scheduled",
    readiness: [permit],
    approval: waiting,
    ...emptyPlan,
    ...over,
  }) as WorkOrder;
/** The markup as text, with what only a screen reader hears in brackets. */
const words = (html: string) =>
  html
    .replace(/<span class="sr-only">(.*?)<\/span>/g, "[$1]")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const draw = (part: unknown, props: object) =>
  renderToStaticMarkup(createElement(part, props));
const noop = () => {};

const panel = (work: WorkOrder, over: object = {}) =>
  draw(ChecksPanel, {
    order: work,
    startable: true,
    start: null,
    note: null,
    filled: false,
    bookings: [],
    may: () => false,
    online: true,
    timeZone: "America/Chicago",
    currency: "USD",
    onMarkMet: noop,
    onSetBack: noop,
    onChooseChecks: noop,
    waitsOn: { parts: undefined, assetState: undefined },
    ...over,
  });

it("puts the Approval check first and counts it with the others", () => {
  const html = panel(order());
  assert.match(
    words(html),
    /^Before this can start 0 of 2 met Approval Waiting for Grace Mensah since Tue 22 Dec\. Sam Kim is the backup\. Permit or lockout/,
  );
  assert.match(words(panel(order({ readiness: [] }))), /0 of 1 met Approval/);
  assert.match(
    words(panel(order({ status: "on_hold" }))),
    /^Before this can start 0 of 2/,
    "work held before it ever started waits too",
  );
  assert.doesNotMatch(panel(order({ approval: null })), /Approval/);
  const started = { ...waiting, started_before: true };
  assert.doesNotMatch(
    panel(order({ status: "in_progress", approval: started })),
    /Waiting for/,
  );
});

it("says why it was asked again after its line, and only while it holds the start", () => {
  const again: WaitingApproval = {
    ...waiting,
    asked_again: { estimated_cost: { from: 2400, to: 4850 } },
  };
  const said =
    "Asked again because the estimated cost went from $2,400 to $4,850.";
  const html = panel(order({ approval: again, estimated_cost: 5000 }));
  assert.ok(
    words(html).includes(
      `Approval Waiting for Grace Mensah since Tue 22 Dec. Sam Kim is the backup. ${said} Permit or lockout`,
    ),
    words(html),
  );
  assert.equal(html.split(said).length, 2);
  const quiet: Partial<WorkOrder>[] = [
    { approval: waiting },
    { approval: null },
    { approval: { state: "held" } },
    { status: "in_progress", approval: { ...again, started_before: true } },
    { approval: { ...again, emergency: true } },
  ];
  for (const over of quiet)
    assert.doesNotMatch(
      panel(order(over)),
      /Asked again/,
      JSON.stringify(over),
    );
});

it("keeps a locked Start in reach, with its reason beside it", () => {
  const html = panel(order(), {
    start: {
      blockedReason: "Can’t start yet.",
      waitsForApproval: true,
      action: (describedBy: string) =>
        createElement(LeadAction, {
          button: "startBlocked",
          buttonRef: null,
          disabled: false,
          busy: false,
          guarded: false,
          describedBy,
          onStart: noop,
          onStartTimer: noop,
          onStopTimer: noop,
        }),
    },
  });
  const [button = ""] = html.match(/<button[^>]*is-locked[^>]*>/) ?? [];
  assert.match(button, /aria-disabled="true"/);
  assert.doesNotMatch(button, / disabled/);
  const reason = /aria-describedby="([^"]+)"/.exec(button)?.[1];
  assert.ok(
    html.includes(`<p id="${reason}" class="wo-held">Can’t start yet.`),
  );
});

it("reads the status and the approval in a list's one state", () => {
  const pill = (work: WorkOrder) =>
    words(draw(OrderStatePill, { order: work }));
  assert.equal(
    pill(order()),
    "[Scheduled. ] Waiting for approval [Waiting for approval from Grace Mensah]",
  );
  assert.equal(
    pill(order({ approval: { ...waiting, emergency: true } })),
    "Scheduled Waiting for approval [Waiting for approval from Grace Mensah]",
  );
  assert.equal(pill(order({ approval: null })), "Scheduled");
});

it("marks a week block with the approval before its checks", () => {
  const block = (work: WorkOrder) =>
    words(
      draw(WeekBlock, {
        tile: {
          kind: "single",
          id: "t",
          order: work,
          hours: 2,
          pm: null,
          ready: false,
          unmetLabels: ["Permit or lockout"],
        },
        day: "2026-12-28",
        weekStart: "2026-12-28",
        isBreakIn: false,
      }),
    );
  assert.match(
    block(order()),
    /Approval \[Waiting for approval from Grace Mensah\]$/,
  );
  const mark = (approval: WorkOrder["approval"]) => block(order({ approval }));
  assert.doesNotMatch(mark({ ...waiting, emergency: true }), /Approval/);
  assert.doesNotMatch(mark(null), /Approval/);
});
