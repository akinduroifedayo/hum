import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { PmRecoverySuggestion, RecoveryPlanJob } from "@hum/session";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import { recoveryCopy } from "../src/pm-compliance/copy.ts";
import type { WeekError } from "../src/work-orders/week-api.ts";
import { type Drawn, h, mount } from "./render-bar.ts";

// The suggested plan on a phone (#1265): who may review it, and what late work offers.

const slot: RecoveryPlanJob = {
  work_order_id: "wo-1",
  code: "WO-101",
  title: "Grease the drive bearings",
  status: "at_risk",
  criticality: "A",
  closes_on: null,
  outcome: {
    kind: "slot",
    day: "2026-12-16",
    shift_id: "s1",
    crew_id: null,
    shift_name: "Day shift",
    crew_name: null,
  },
};
const late: RecoveryPlanJob = {
  ...slot,
  work_order_id: "wo-2",
  code: "WO-102",
  title: "Check the belt",
  status: "late",
  outcome: { kind: "held", reason: { kind: "late" } },
};

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const parts = [
  "LoadFailed",
  "MetaLine",
  "OfflineLines",
  "PrimaryButton",
  "Section",
  "Segments",
  "SkeletonRows",
];

const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);
const said = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => p.type === "HumText")
    .map((p) => p.props.children)
    .filter((words) => typeof words === "string");

function section(
  jobs: RecoveryPlanJob[],
  { canApply = true, online = true, refused = false } = {},
) {
  const onReview = mock.fn<(weekStart: string) => void>();
  const onOpenPlanner = mock.fn<() => void>();
  const recoveryPlan = mock.fn(
    async (
      weekStart: string,
    ): Promise<Answer<PmRecoverySuggestion, WeekError>> =>
      refused
        ? { kind: "refused", error: { error: "not_found" } }
        : {
            kind: "ok",
            value: {
              week_start: weekStart,
              today: weekStart,
              can_apply: canApply,
              locked_weeks: [],
              jobs,
            },
          },
  );
  const m = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced" } as never,
    },
    "pm-compliance/RecoveryPlanSection.tsx",
    "RecoveryPlanSection",
    {
      ...session,
      spokenText: (words: unknown) => words,
      t,
      recoveryCopy,
      usePad: () => ({}),
      ...Object.fromEntries(parts.map((name) => [name, stub(name)])),
    },
  );
  const props = {
    api: { recoveryPlan },
    changes: 0,
    online,
    covered: false,
    timeZone: "America/Chicago",
    onReview,
    onOpenPlanner,
  };
  const show = async (changes = 0) => {
    props.changes = changes;
    m.show(() => props);
    await new Promise((done) => setImmediate(done));
    const drawn = m.show(() => props).at(-1);
    assert.ok(drawn);
    return drawn;
  };
  return { show, onReview, onOpenPlanner, recoveryPlan };
}

describe("the suggested recovery plan on a phone (#1265)", () => {
  it("opens the reviewed week in Planner, and changes nothing itself", async () => {
    const { show, onReview, recoveryPlan } = section([slot, late]);
    const drawn = await show();
    const [review] = named(drawn, "PrimaryButton");
    assert.equal(review?.label, t("mobile.pm-recovery-plan.review"));
    assert.equal(review?.disabled, false);
    assert.equal(onReview.mock.callCount(), 0);
    assert.ok(typeof review?.onPress === "function");
    review.onPress();
    assert.deepEqual(
      onReview.mock.calls[0]?.arguments,
      recoveryPlan.mock.calls[0]?.arguments,
    );
  });

  it("offers late work the manual Planner and no review of its own", async () => {
    const { show, onOpenPlanner } = section([late]);
    const drawn = await show();
    assert.deepEqual(named(drawn, "PrimaryButton"), []);
    const links = drawn.parts.filter((p) => p.type === "Press");
    assert.equal(links.length, 1);
    assert.equal(
      links[0]?.props.label,
      t("mobile.pm-recovery-plan.openPlannerFor", { code: "WO-102" }),
    );
    const open = links[0]?.props.onPress;
    assert.ok(typeof open === "function");
    open();
    assert.equal(onOpenPlanner.mock.callCount(), 1);
  });

  it("shows a Manager alone the plan without a way to apply it", async () => {
    const { show } = section([slot], { canApply: false });
    const drawn = await show();
    assert.deepEqual(named(drawn, "PrimaryButton"), []);
    assert.ok(said(drawn).includes(slot.title));
    assert.ok(said(drawn).includes(t("mobile.pm-recovery-plan.plannerOnly")));
  });

  it("drops a slot that a change by hand took (#1264)", async () => {
    const jobs = [slot];
    const { show, recoveryPlan } = section(jobs);
    assert.equal(named(await show(), "PrimaryButton").length, 1);
    await show();
    assert.equal(recoveryPlan.mock.callCount(), 1);
    jobs.splice(0, 1, {
      ...slot,
      outcome: { kind: "held", reason: { kind: "no_open_slot" } },
    });
    const drawn = await show(1);
    assert.equal(recoveryPlan.mock.callCount(), 2);
    assert.deepEqual(named(drawn, "PrimaryButton"), []);
    assert.ok(said(drawn).includes(t("mobile.pm-recovery-plan.noneFit")));
  });

  it("asks nothing offline and says when a load failed", async () => {
    const offline = section([slot], { online: false });
    const [away] = named(await offline.show(), "LoadFailed");
    assert.equal(away?.body, t("mobile.pm-recovery-plan.offlineBody"));
    assert.equal(offline.recoveryPlan.mock.callCount(), 0);

    const failed = section([slot], { refused: true });
    const [shown] = named(await failed.show(), "LoadFailed");
    assert.equal(shown?.title, t("mobile.pm-recovery-plan.failed"));
    assert.equal(typeof shown?.onRetry, "function");
  });
});
