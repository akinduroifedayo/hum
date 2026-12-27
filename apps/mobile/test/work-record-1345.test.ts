import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ReadinessCheck,
  ReadinessCheckName,
  WorkOrderStatus,
} from "@hum/session";
import { readinessRowsOf } from "../src/work-orders/readiness.ts";
import {
  addedLinesOf,
  checkLinesOf,
  hasStarted,
  readinessHeading,
  steadyOrder,
} from "../src/work-orders/readiness-lines.ts";
import { pageOrder } from "../src/work-orders/record-page.ts";
import {
  recordBarFit,
  recordFactsOf,
  statusNoteOf,
} from "../src/work-orders/record-view.ts";

const tz = "America/Chicago";

function check(
  name: ReadinessCheckName,
  more: Partial<ReadinessCheck> = {},
): ReadinessCheck {
  return {
    check: name,
    met: false,
    note: null,
    applied_by_name: "Dana Reyes",
    applied_by_role: "Planner",
    applied_at: "2026-12-05T13:00:00Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
    ...more,
  };
}

const marked = (name: ReadinessCheckName, met: boolean) =>
  check(name, {
    met,
    marked_by: "p-1",
    marked_by_name: "Sam Okafor",
    marked_by_role: "Supervisor",
    marked_at: "2026-12-05T14:00:00Z",
  });

describe("the record's order", () => {
  const after = "facts problem proposals checklist documents";
  const tail = "barRest time parts cost history rest";
  const cases: [string, WorkOrderStatus, number, string][] = [
    [
      "not started, checks unmet: they lead in place of Next step",
      "scheduled",
      3,
      `title exceptions machine readiness approval route ${after} closeOut ${tail}`,
    ],
    [
      "not started, ready: Next step leads and Ready follows",
      "scheduled",
      0,
      `title exceptions machine nextStep approval route ready ${after} closeOut ${tail}`,
    ],
    [
      "requested reads as not started",
      "requested",
      1,
      `title exceptions machine readiness approval route ${after} closeOut ${tail}`,
    ],
    [
      "on hold, checks unmet: the hold leads, the checks follow",
      "on_hold",
      2,
      `title exceptions machine hold approval route readiness ${after} closeOut ${tail}`,
    ],
    [
      "on hold, ready",
      "on_hold",
      0,
      `title exceptions machine hold approval route ready ${after} closeOut ${tail}`,
    ],
    [
      "in progress, checks unmet: they follow the lead",
      "in_progress",
      1,
      `title exceptions machine nextStep approval route readiness ${after} closeOut ${tail}`,
    ],
    [
      "in progress, ready",
      "in_progress",
      0,
      `title exceptions machine nextStep approval route ready ${after} closeOut ${tail}`,
    ],
  ];
  const over = `${after} barRest time checks parts history rest`;
  for (const unmet of [0, 2])
    cases.push(
      [
        `complete, ${unmet} unmet: Next step, then close-out and cost`,
        "complete",
        unmet,
        `title exceptions machine nextStep route closeOut cost ${over}`,
      ],
      [
        `closed, ${unmet} unmet: close-out and cost follow the machine`,
        "closed",
        unmet,
        `title exceptions machine closeOut cost nextStep route ${over}`,
      ],
    );
  for (const unmet of [0, 2])
    cases.push([
      `cancelled, ${unmet} unmet: who, when and why come first`,
      "cancelled",
      unmet,
      `title cancelled exceptions machine nextStep route ${after} closeOut barRest time checks parts cost history rest`,
    ]);

  for (const [name, status, unmet, order] of cases)
    it(name, () => assert.equal(pageOrder({ status, unmet }).join(" "), order));

  it("a hold keeps one order whether or not the work had started", () => {
    // The status is all it reads, so there is nothing for a start to change.
    assert.deepEqual(pageOrder({ status: "on_hold", unmet: 1 }).slice(3, 7), [
      "hold",
      "approval",
      "route",
      "readiness",
    ]);
  });

  it("never drops or repeats a section, whatever the state", () => {
    const always =
      "title exceptions machine route facts problem proposals checklist documents closeOut barRest time parts cost history rest".split(
        " ",
      );
    for (const [name, status, unmet] of cases) {
      const order: string[] = pageOrder({ status, unmet });
      assert.equal(new Set(order).size, order.length, name);
      for (const part of always) assert.ok(order.includes(part), part);
      assert.equal(
        order.filter((p) => ["readiness", "ready", "checks"].includes(p))
          .length,
        1,
        name,
      );
    }
  });
});

describe("where the ID goes", () => {
  const phone = {
    platform: "ios",
    fontScale: 1,
    width: 390,
    code: "WO-2041",
    pill: null,
    ask: true,
    more: true,
  } as const;
  const pill = { label: "3 waiting to send", word: "Waiting" };
  it("stays in the bar when it fits whole", () => {
    assert.equal(recordBarFit(phone).id, "bar");
    assert.equal(
      recordBarFit({ ...phone, platform: "android", width: 412 }).id,
      "bar",
    );
  });
  it("moves above the title for the sync pill, large text or a long ID", () => {
    assert.equal(recordBarFit({ ...phone, pill }).id, "title");
    // Room enough even then, so it is the text size alone that moves it.
    assert.equal(
      recordBarFit({ ...phone, width: 900, fontScale: 1.5 }).id,
      "title",
    );
    assert.equal(
      recordBarFit({ ...phone, code: "WO-PACKAGING-20418" }).id,
      "title",
    );
  });
  it("moves above the title until Hum gives the work order its ID", () =>
    assert.equal(recordBarFit({ ...phone, code: null }).id, "title"));
  it("shortens the pill before it moves the ID", () => {
    const wide = { ...phone, platform: "android", pill } as const;
    const fits = [360, 400, 440, 480, 520, 560].map((width) =>
      Object.values(recordBarFit({ ...wide, width })).join(" "),
    );
    assert.ok(fits.includes("bar word"), fits.join(", "));
    assert.equal(fits.at(-1), "bar full");
  });
});

describe("the readiness heading", () => {
  const permit = check("permit_or_lockout");
  const parts = check("parts_kitted");
  const machine = check("machine_available");
  it("counts what stops the start only while permit or lockout does", () => {
    assert.equal(
      readinessHeading([permit, parts, machine], false),
      "3 checks before this can start",
    );
    assert.equal(
      readinessHeading([permit], false),
      "1 check before this can start",
    );
    assert.equal(readinessHeading([parts, machine], false), "2 checks not met");
    assert.equal(readinessHeading([parts], false), "1 check not met");
  });
  it("counts unmet checks once work has begun, held or not", () => {
    assert.equal(readinessHeading([permit], true), "1 check not met");
    assert.equal(hasStarted("on_hold", "in_progress"), true);
    assert.equal(hasStarted("on_hold", "scheduled"), false);
    assert.equal(hasStarted("in_progress", null), true);
    assert.equal(hasStarted("scheduled", null), false);
  });
  it("is gone once all are met or none apply", () => {
    assert.equal(readinessHeading([], false), null);
    assert.equal(
      readinessHeading([marked("permit_or_lockout", true)], false),
      null,
    );
  });
});

describe("the checks", () => {
  const all = {
    status: "scheduled" as const,
    readiness: [
      marked("machine_available", true),
      check("parts_kitted"),
      check("tools_or_contractor_booked"),
      check("permit_or_lockout"),
    ],
  };
  const draw = (
    order: typeof all & { purchase_services_booked?: boolean },
    may: boolean,
    more: Partial<Parameters<typeof checkLinesOf>[2]> = {},
  ) =>
    checkLinesOf(
      order,
      readinessRowsOf(order, () => may, tz),
      {
        started: false,
        startLocked: true,
        parts: true,
        ...more,
      },
    );

  it("puts permit or lockout first and met checks last", () =>
    assert.deepEqual(
      draw(all, true).map((c) => c.check),
      [
        "permit_or_lockout",
        "parts_kitted",
        "tools_or_contractor_booked",
        "machine_available",
      ],
    ));

  it("fills only the permit button, and only while Start is locked", () => {
    const filled = (locked: boolean) =>
      draw(all, true, { startLocked: locked })
        .filter((c) => c.button?.filled)
        .map((c) => c.check);
    assert.deepEqual(filled(true), ["permit_or_lockout"]);
    assert.deepEqual(filled(false), []);
  });

  it("gives someone who may not mark checks no button but the way to parts", () =>
    assert.deepEqual(
      draw(all, false).map((c) => c.button?.does ?? null),
      [null, "seeParts", null, null],
    ));

  it("offers Set back on a met check and says who met it", () => {
    const met = draw(all, true).at(-1);
    assert.equal(met?.button?.does, "setBack");
    assert.match(met?.reason ?? "", /Sam Okafor/);
    assert.match(met?.button?.spoken ?? "", /^Set back to not met, /);
  });

  it("says who set a check back under its reason", () => {
    const back = {
      ...all,
      readiness: [{ ...marked("permit_or_lockout", false), note: "Lock off" }],
    };
    const [permit] = draw(back, true);
    assert.equal(permit?.reason, "Must be met before work can start");
    assert.match(permit?.by ?? "", /Sam Okafor/);
    assert.match(permit?.note ?? "", /Lock off/);
  });

  it("leaves a booking the purchase order answers for without a button", () => {
    const tools = draw({ ...all, purchase_services_booked: false }, true).find(
      (c) => c.check === "tools_or_contractor_booked",
    );
    assert.equal(tools?.button, null);
    assert.equal(tools?.reason, "Hum marks this from the purchase order");
  });

  it("keeps rows in place while checks are met, and sorts again when one isn't", () => {
    const row = (check: ReadinessCheckName, met: boolean) => ({ check, met });
    const names = (rows: readonly { check: string }[]) =>
      rows.map(({ check }) => check);
    const was = [
      row("permit_or_lockout", false),
      row("machine_available", false),
    ];
    const met = [
      row("machine_available", false),
      row("permit_or_lockout", true),
    ];
    assert.deepEqual(steadyOrder(was, met), [met[1], met[0]]);
    assert.deepEqual(names(steadyOrder(met, was)), names(was));
    const fewer = [row("parts_kitted", false)];
    assert.equal(steadyOrder(was, fewer), fewer);
    const more = [...was, row("parts_kitted", false)];
    assert.equal(steadyOrder(was, more), more);
    assert.equal(steadyOrder(null, was), was);
  });

  it("says who added the checks once, not on every row", () => {
    const lines = addedLinesOf(
      all,
      readinessRowsOf(all, () => true, tz),
    );
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /Dana Reyes/);
  });
});

describe("the facts", () => {
  type Input = Parameters<typeof recordFactsOf>[0];
  const order = {
    id: "wo-1",
    status: "scheduled",
    priority: 1,
    finish_by: "2026-12-05T18:00:00Z",
    status_since: "2026-12-05T13:51:00Z",
    unplanned: false,
    lead_id: "p-1",
    assignee_ids: ["p-2"],
    crew_id: null,
  } as unknown as Input["order"];
  const plan = {
    dayShift: "Sat 5 Dec, Day shift",
    daySpoken: "Saturday 5 December, Day shift",
    needsDayAndShift: false,
    lead: "Dana Reyes",
    with: "Sam Okafor",
  } as Input["plan"];
  const facts = (more: Partial<Input> = {}) =>
    recordFactsOf({
      order,
      events: [],
      timeZone: tz,
      now: Date.parse("2026-12-05T15:00:00Z"),
      where: "Plant 1 › Line 3",
      plan,
      route: false,
      typeLine: "Corrective",
      breakIn: false,
      actions: ["edit", "plan", "priority"],
      currency: "EUR",
      ...more,
    });
  const one = (id: string, more?: Partial<Input>) =>
    facts(more).find((f) => f.id === id);

  it("run in DESIGN.md's order", () =>
    assert.deepEqual(
      facts().map((f) => f.id),
      [
        "where",
        "priority",
        "finish",
        "day",
        "lead",
        "type",
        "estimate",
        "since",
      ],
    ));

  it("open today's screens only for someone who may change them", () => {
    assert.equal(one("priority")?.opens, "priority");
    assert.equal(one("lead")?.opens, "plan");
    assert.equal(one("priority", { actions: [] })?.opens, null);
    assert.equal(one("lead", { actions: [] })?.opens, "planSection");
  });

  it("shows the site amount to every reader, with an action only for editors", () => {
    assert.equal(one("estimate")?.text, "Estimated cost");
    assert.equal(one("estimate")?.sub, "None");
    assert.equal(one("estimate")?.opens, "estimate");
    const read = one("estimate", {
      actions: [],
      order: { ...order, estimated_cost: 0 },
    });
    assert.equal(read?.opens, null);
    assert.match(read?.sub ?? "", /€.*0/);
    assert.match(
      one("estimate", { order: { ...order, estimated_cost: 438.27 } })?.sub ??
        "",
      /€.*438[.,]27/,
    );
  });

  it("say late in words as well as colour", () => {
    assert.equal(one("finish")?.tone, "plain");
    const late = one("finish", { now: Date.parse("2026-12-05T18:01:00Z") });
    assert.equal(late?.tone, "late");
    assert.match(late?.text ?? "", /^Late, finish by /);
  });

  it("warn when the day and shift need setting again", () => {
    const day = one("day", { plan: { ...plan, needsDayAndShift: true } });
    assert.equal(day?.tone, "warn");
    assert.equal(day?.icon, "warning");
  });

  it("say Unplanned and Break-in in quiet words beside the type", () =>
    assert.equal(
      one("type", { order: { ...order, unplanned: true }, breakIn: true })
        ?.text,
      "Corrective · Unplanned · Break-in",
    ));

  it("name who is with the lead only when somebody is", () => {
    assert.equal(one("lead")?.sub, "With Sam Okafor");
    assert.equal(
      one("lead", { order: { ...order, assignee_ids: [] } })?.sub,
      null,
    );
  });

  it("leave the crew to a route run's own card", () =>
    assert.equal(one("lead", { route: true }), undefined));

  it("puts the priority and place after the status", () => {
    assert.equal(statusNoteOf(order, "Line 3"), "· Priority 1 · Line 3");
    assert.equal(statusNoteOf(order, null), "· Priority 1");
  });
});
