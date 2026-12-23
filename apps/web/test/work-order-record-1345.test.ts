import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { partsPulled, unmetReason } from "../src/readiness-model.ts";
import {
  firstToMark,
  lastOrderOn,
  leadBlockOf,
  leadStateOf,
  leadTimerOf,
  type RecordSection,
  recordSectionsOf,
  stepToAnswer,
} from "../src/record-page-model.ts";
import {
  draftLeaveIntro,
  holdDraft,
  unsavedDraft,
} from "../src/unsaved-draft.ts";

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const page = read("work-orders/WorkOrdersPage.tsx");
const panels = read("work-orders/RecordPanels.tsx");
const checklist = read("work-orders/ChecklistSection.tsx");
const parts = read("work-orders/PartsRequired.tsx");
const kit = read("work-orders/PartKit.tsx");
const skeleton = read("work-orders/RecordSkeleton.tsx");
const css = read("look-work-orders.css");

const all: readonly RecordSection[] = [
  "bin",
  "checklist",
  "checks",
  "closeOut",
  "cost",
  "details",
  "documents",
  "machine",
  "media",
  "parts",
  "plan",
  "problem",
  "time",
];
const order = (
  status: Parameters<typeof recordSectionsOf>[0]["status"],
  unmet = 0,
  checks = 3,
) => recordSectionsOf({ status, closing: false, checks, unmet });

describe("The new record's order", () => {
  it("starts a job that isn't started with the problem and its checks", () => {
    for (const status of ["approved", "planned", "scheduled"] as const)
      assert.deepEqual(order(status, 2).slice(0, 5), [
        "problem",
        "checks",
        "machine",
        "checklist",
        "parts",
      ]);
  });

  it("shows the next step when no checks were chosen", () => {
    assert.deepEqual(order("scheduled", 0, 0).slice(0, 3), [
      "problem",
      "nextStep",
      "checks",
    ]);
  });

  it("leads with the next step once work has started, then the unmet checks", () => {
    assert.deepEqual(order("in_progress", 1).slice(0, 4), [
      "problem",
      "nextStep",
      "checks",
      "machine",
    ]);
  });

  it("moves the checks below the parts once all are met", () => {
    const met = order("in_progress");
    assert.deepEqual(met.slice(0, 3), ["problem", "nextStep", "machine"]);
    assert.ok(met.indexOf("checks") > met.indexOf("parts"));
  });

  it("gives work on hold no next step, and its unmet checks after the problem", () => {
    assert.ok(!order("on_hold").includes("nextStep"));
    assert.deepEqual(order("on_hold", 1).slice(0, 3), [
      "problem",
      "checks",
      "machine",
    ]);
    const met = order("on_hold");
    assert.ok(met.indexOf("checks") > met.indexOf("parts"));
  });

  it("keeps the checks below the parts on finished and cancelled work", () => {
    for (const status of ["complete", "closed", "cancelled"] as const)
      for (const unmet of [0, 2]) {
        const sections = order(status, unmet);
        assert.ok(sections.indexOf("checks") > sections.indexOf("parts"));
      }
  });

  it("puts the hold and who cancelled the work above every panel", () => {
    const job = page.slice(page.indexOf("const sections = recordSectionsOf("));
    const at = ["<HoldPanel", "<CancelledBlock", "sections.map("].map((mark) =>
      job.indexOf(mark),
    );
    assert.ok(at.every((place) => place > 0));
    assert.deepEqual(
      at,
      at.toSorted((a, b) => a - b),
    );
  });

  it("heads unmet checks by their count once started or on hold", () => {
    assert.match(
      panels,
      /waiting && \(order\.status === "in_progress" \|\| order\.status === "on_hold"\)/,
    );
    assert.equal(
      t("web.orderPage.checksNotMet", { count: 1 }),
      "1 check not met",
    );
    assert.equal(
      t("web.orderPage.checksNotMet", { count: 2 }),
      "2 checks not met",
    );
    assert.equal(t("web.orderPage.beforeStart"), "Before this can start");
  });

  it("puts the close-out and its cost first on finished work", () => {
    for (const status of ["complete", "closed"] as const)
      assert.deepEqual(order(status).slice(0, 4), [
        "nextStep",
        "closeOut",
        "cost",
        "problem",
      ]);
  });

  it("gives cancelled work no next step", () => {
    assert.ok(!order("cancelled").includes("nextStep"));
  });

  it("drops no panel and repeats none, whatever the status", () => {
    for (const status of [
      "requested",
      "approved",
      "planned",
      "scheduled",
      "in_progress",
      "on_hold",
      "complete",
      "closed",
      "cancelled",
    ] as const)
      for (const unmet of [0, 1])
        assert.deepEqual(
          order(status, unmet)
            .filter((section) => section !== "nextStep")
            .sort(),
          all,
          status,
        );
  });

  it("leads with the form while closing", () => {
    const closing = recordSectionsOf({
      status: "in_progress",
      closing: true,
      checks: 3,
      unmet: 0,
    });
    assert.equal(closing[0], "closeOut");
    assert.ok(closing.includes("checklist"));
    assert.ok(!closing.includes("problem"));
  });
});

describe("The person's running timer", () => {
  const running = {
    canStart: false,
    running: true,
    canStop: true,
    runningFor: "42 min",
  };
  const row = (
    status: "in_progress" | "on_hold",
    timer: { canStart: boolean; running: boolean },
  ) =>
    leadBlockOf(
      leadStateOf({
        status,
        readiness: [],
        moves: [],
        canHold: false,
        myTimer: timer,
        checklist: null,
      }),
      { myTimer: timer, closing: false, width: "wide" },
    );

  it("sits in the next step row, with Stop timer", () => {
    assert.deepEqual(leadTimerOf(row("in_progress", running), running), {
      runningFor: "42 min",
      canStop: true,
    });
    assert.equal(
      t("web.orderPage.timerRunning", { time: "1 h 20 min" }),
      "Timer running, 1 h 20 min",
    );
  });

  it("offers no stop there when the person can't stop it", () => {
    const stuck = { ...running, canStop: false };
    assert.equal(leadTimerOf(row("in_progress", stuck), stuck)?.canStop, false);
  });

  it("stays with Time when no next step shows", () => {
    assert.equal(row("on_hold", running), null);
    assert.equal(leadTimerOf(row("on_hold", running), running), null);
    assert.match(page, /stopTimerInLead=\{leadTimer !== null\}/);
    assert.match(
      read("work-orders/HoldPanel.tsx"),
      /strip\.myTimer\.canStop && !stopTimerInLead \?/,
    );
  });

  it("shows nothing while the timer is stopped", () => {
    const stopped = {
      canStart: true,
      running: false,
      canStop: false,
      runningFor: null,
    };
    assert.equal(leadTimerOf(row("in_progress", stopped), stopped), null);
  });

  it("belongs to the new look and opens today's stop step", () => {
    assert.match(page, /next && !startOnChecks \? leadTimerOf\(/);
    assert.match(page, /onStopTimer=\{\(\) => openTimeEntry\("stop"\)\}/);
  });
});

describe("The machine's last work order", () => {
  const job = (
    id: string,
    asset_id: string | null,
    status: "complete" | "closed" | "cancelled" | "in_progress",
    status_since: string,
  ) => ({ id, asset_id, status, status_since });
  const here = { id: "now", asset_id: "pump" };

  it("is the latest finished one on the same machine", () => {
    const orders = [
      job("old", "pump", "closed", "2026-11-02T08:00:00Z"),
      job("latest", "pump", "complete", "2026-12-01T08:00:00Z"),
      job("running", "pump", "in_progress", "2026-12-09T08:00:00Z"),
      job("dropped", "pump", "cancelled", "2026-12-09T08:00:00Z"),
      job("other", "fan", "closed", "2026-12-10T08:00:00Z"),
      job("now", "pump", "complete", "2026-12-11T08:00:00Z"),
    ];
    assert.equal(lastOrderOn(orders, here)?.id, "latest");
  });

  it("is nothing without a machine or a finished order", () => {
    const orders = [job("a", null, "closed", "2026-12-01T08:00:00Z")];
    assert.equal(lastOrderOn(orders, { id: "now", asset_id: null }), null);
    assert.equal(lastOrderOn(orders, here), null);
  });
});

describe("One filled button", () => {
  const rows = [
    { check: "a", action: "unmark" as const },
    { check: "b", action: "mark" as const },
    { check: "c", action: "mark" as const },
  ];
  it("is the first check a person can mark, unless Start is filled", () => {
    assert.equal(firstToMark(rows, false)?.check, "b");
    assert.equal(firstToMark(rows, true), null);
    assert.equal(firstToMark([{ action: null }], false), null);
  });
});

describe("Why a check waits", () => {
  const part = (required: number, ...picked: number[]) =>
    ({
      required,
      allocations: picked.map((units) => ({ picked: units })),
    }) as unknown as Parameters<typeof partsPulled>[0][number];
  const parts = [part(1, 0), part(2, 1, 1), part(4, 3)];

  it("counts the parts with every unit picked", () => {
    assert.equal(partsPulled(parts), "1 of 3 pulled");
  });

  it("says what the record knows, and no more", () => {
    const known = { parts, assetState: "in_service" };
    assert.equal(unmetReason("parts_kitted", known), "1 of 3 pulled");
    assert.equal(unmetReason("machine_available", known), "Still in service");
    assert.equal(unmetReason("permit_or_lockout", known), "Not in place yet");
    assert.equal(
      unmetReason("tools_or_contractor_booked", known),
      "Not booked yet",
    );
    const unknown = { parts: undefined, assetState: undefined };
    for (const check of ["parts_kitted", "machine_available"] as const)
      assert.equal(unmetReason(check, unknown), "Not met");
    assert.equal(
      unmetReason("parts_kitted", { ...unknown, parts: [] }),
      "Not met",
    );
  });
});

describe("The step being answered", () => {
  const rows = [
    { id: "a", result: { outcome: "pass" } },
    { id: "b", result: null },
    { id: "c", result: { outcome: "pass" } },
    { id: "d", result: null },
  ];
  it("is the first one without a result until the person picks another", () => {
    assert.equal(stepToAnswer(rows, null), "b");
    assert.equal(stepToAnswer(rows, "d"), "d");
  });

  it("moves on to the next one once the picked step has a result", () => {
    assert.equal(stepToAnswer(rows, "c"), "d");
    const lastDone = rows.with(3, { id: "d", result: { outcome: "fail" } });
    assert.equal(stepToAnswer(lastDone, "d"), "b");
  });

  it("is none when every step has a result, or there are no steps", () => {
    assert.equal(stepToAnswer(rows.slice(0, 1), null), null);
    assert.equal(stepToAnswer([], "gone"), null);
  });

  it("folds the other steps only in the new look, never over typed text", () => {
    assert.match(checklist, /if \(onOpen && draft === ""\)/);
    assert.match(checklist, /const next = lookIsNext\(\)/);
  });
});

describe("Typing on a record that isn't saved", () => {
  it("counts, and the leave question says what is lost", () => {
    const release = holdDraft("record");
    assert.equal(unsavedDraft(), "record");
    assert.match(draftLeaveIntro("record"), /work order isn’t saved/);
    release();
    assert.equal(unsavedDraft(), null);
  });

  it("is held for a comment and a checklist answer behind the switch", () => {
    assert.match(panels, /useUnsavedDraft\("record", typed\)/);
    assert.match(panels, /onDraftChange=\{setTyped\}/);
    const held = checklist.match(/useUnsavedDraft\("record",[^;]*/g) ?? [];
    assert.equal(held.length, 2);
    for (const hold of held) assert.match(hold, /lookIsNext\(\) &&/);
  });
});

describe("The new record page", () => {
  it("keeps the breadcrumb for the shipped look", () => {
    assert.match(
      page,
      /backToList"\)\}\s*<\/button>\s*\)\s*\) : \(\s*<nav aria-label=\{words\.breadcrumb\}/,
    );
  });

  it("puts Raise follow-up in More", () => {
    assert.match(
      page,
      /next \|\| inMenu\.includes\("followUp"\) \? raiseFollowUp/,
    );
  });

  it("keeps adding a step and templates in one menu", () => {
    const menu = checklist.slice(
      checklist.indexOf("checklistActions"),
      checklist.indexOf("</Menu>"),
    );
    assert.match(menu, /newStep[\s\S]*useTemplate/);
    assert.match(
      checklist,
      /panel === null && !lookIsNext\(\) \? \(\s*<div className="cl-add"/,
    );
  });

  it("opens the comment field from its link and gives focus back after", () => {
    assert.match(panels, /composing=\{composing\}/);
    assert.match(panels, /onComposed=\{[\s\S]*?commentLink\.current\?\.focus/);
  });

  it("puts Catalogue parts used below the close-out form", () => {
    assert.match(
      page,
      /next \? \(\s*<>\s*\{closeOut\}\s*\{partsUsed\}\s*<\/>\s*\) : \(\s*<>\s*\{partsUsed\}\s*\{closeOut\}/,
    );
  });

  it("names every part of the parts table and pick list for assistive technology", () => {
    for (const role of [
      "table",
      "rowgroup",
      "row",
      "columnheader",
      "rowheader",
      "cell",
    ])
      for (const table of [parts, kit])
        assert.ok(table.includes(`role="${role}"`), role);
  });

  it("gives the pick list the parts table's rows, with the pick at the end", () => {
    const table = kit.slice(kit.indexOf("function PickTable"));
    const order = [
      "nq-part-name",
      "nq-bin",
      "{row.held}",
      "{row.picked}",
      "{row.shortage}",
      "nq-part-actions",
    ].map((mark) => table.indexOf(mark));
    assert.ok(order.every((at) => at > 0));
    assert.deepEqual(
      order,
      order.toSorted((a, b) => a - b),
    );
    assert.match(kit, /lookIsNext\(\) \? \(\s*<PickTable/);
  });

  it("shows bars, not empty panels, while the next record loads", () => {
    assert.match(
      page,
      /detail && order && !\(next && \(loading \|\| failed\)\) \? \(/,
    );
    assert.match(skeleton, /lookIsNext\(\) \? \(\s*<PanelSkeleton/);
    assert.match(css, /\.hum-skeleton \{[^}]*animation: none/);
  });

  it("says a record or part didn't load, and offers no action on it", () => {
    assert.match(
      page,
      /\{order && !\(next && failed\) \? \(\s*<div className="wo-actions"/,
    );
    assert.match(page, /onBack=\{next \? null : backToList\}/);
    for (const part of [parts, kit])
      assert.match(part, /className="nq-panel-failed" role="alert"/);
  });

  it("stops a comment while the page is offline", () => {
    assert.match(panels, /aria-expanded=\{composing\}\s*disabled=\{offline\}/);
  });

  it("fades the started job once, at 200ms, and the met checks at 120ms", () => {
    assert.match(page, /justStarted \? " is-starting" : ""/);
    assert.match(
      css,
      /\.is-starting \.wo-lead \{\s*animation: next-fade-in 200ms/,
    );
    assert.match(
      css,
      /\.is-folding > \.wo-plan-head \{\s*animation: next-fade-in 120ms/,
    );
    assert.match(css, /prefers-reduced-motion: reduce[\s\S]*150ms/);
  });
});
