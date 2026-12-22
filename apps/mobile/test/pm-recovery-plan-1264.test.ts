import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import type {
  PmRecoveryConfirm,
  PmRecoveryPlanApi,
  PmRecoveryReviewRequest,
} from "@hum/session";
import * as session from "@hum/session";
import { dayText } from "../src/pm-compliance/copy.ts";
import { calendarDay } from "../src/pm-compliance/model.ts";
import { recoveryPlanApi } from "../src/pm-compliance/recovery-plan-api.ts";
import { type Drawn, h, mount } from "./render-bar.ts";

const CREW = "c1000000-0000-4000-8000-000000000003";
const words = session.pmRecoveryPlanCopy;
const before: session.PmRecoveryPlan = {
  status: "planned",
  lead_id: null,
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
};
const review: session.PmRecoveryReview = {
  rows: [
    {
      work_order: {
        id: "a",
        number: "WO-a",
        title: "Inspect seals",
        version: 3,
      },
      before,
      after: { ...before, crew_id: CREW },
      problem: null,
      after_window: true,
      outside_baseline: false,
      needs_reason: false,
      unmet: [],
    },
  ],
  loads: [],
};
const crew: session.SiteCrew = {
  id: CREW,
  site_id: "s1",
  name: "Crew A",
  shift_id: null,
  member_ids: [],
  archived_at: null,
  version: 1,
};

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const parts = [
  "ChoiceField",
  "DateTimePicker",
  "Field",
  "FieldGroup",
  "FormSheet",
  "Note",
  "OptionSheet",
  "ReasonField",
  "SecondaryAction",
];
const choice = (value: string | null | undefined) =>
  value === undefined ? "keep" : (value ?? "none");

function sheet(api: PmRecoveryPlanApi, online = true) {
  const told: string[] = [];
  const m = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced" } as never,
    },
    "pm-compliance/RecoveryPlanSheet.tsx",
    "RecoveryPlanSheet",
    {
      ...session,
      t,
      words,
      dayText,
      calendarDay,
      KEEP: "keep",
      NONE: "none",
      choiceValue: choice,
      choiceOf: (value: string) =>
        value === "keep" ? undefined : value === "none" ? null : value,
      AccessibilityInfo: { announceForAccessibility: () => {} },
      useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
      ...Object.fromEntries(parts.map((name) => [name, stub(name)])),
    },
  );
  const props = {
    planning: {
      api,
      schedule: { shifts: [], crews: [crew], people: [] },
      onSaved: (text: string) => told.push(text),
      onRefused: () => told.push("refused"),
    },
    ids: ["a"],
    timeZone: "America/Chicago",
    online,
    onChanged: () => told.push("changed"),
    onClose: (saved: boolean) => told.push(`closed ${saved}`),
  };
  const show = async () => {
    m.show(() => props);
    await new Promise((done) => setImmediate(done));
    const drawn = m.show(() => props).at(-1);
    assert.ok(drawn);
    return drawn;
  };
  return { show, told };
}

const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);
const said = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => p.type === "HumText")
    .map((p) => String(p.props.children));
const confirmOf = (drawn: Drawn) => {
  const confirm = named(drawn, "FormSheet")[0]?.confirm;
  assert.ok(confirm);
  return confirm as { label: string; disabled: boolean; onPress: () => void };
};

async function pickCrew(show: () => Promise<Drawn>) {
  const field = named(await show(), "ChoiceField").find(
    (p) => p.label === words.crew,
  );
  assert.ok(field);
  (field.onPress as () => void)();
  const options = named(await show(), "OptionSheet")[0];
  assert.ok(options);
  (options.onPick as (id: string) => void)(CREW);
}

describe("changing PM work from the phone's recovery list (#1264)", () => {
  it("reviews the change before it saves, then reloads and closes", async () => {
    const asked: PmRecoveryReviewRequest[] = [];
    const confirmed: PmRecoveryConfirm[] = [];
    const { show, told } = sheet({
      review: async (request) => {
        asked.push(request);
        return { kind: "ok", value: review };
      },
      confirm: async (request) => {
        confirmed.push(request);
        return { kind: "ok", value: { saved: 1 } };
      },
    });
    await pickCrew(show);
    const form = confirmOf(await show());
    assert.equal(form.label, words.review);
    form.onPress();
    const reviewed = await show();
    assert.deepEqual(asked, [
      { work_order_ids: ["a"], change: { kind: "edit", crew_id: CREW } },
    ]);
    assert.equal(confirmed.length, 0);
    const text = said(reviewed);
    assert.ok(text.includes(session.pmRecoveryTitle(1)));
    assert.ok(text.includes("Crew: No crew → Crew A"));
    assert.ok(text.includes(words.afterWindow));
    assert.ok(text.includes(words.scoreNote));
    const save = confirmOf(reviewed);
    assert.equal(save.label, session.pmRecoverySaveText(1));
    save.onPress();
    await show();
    assert.deepEqual(confirmed[0]?.orders, [
      { work_order_id: "a", version: 3 },
    ]);
    assert.deepEqual(told, [
      "changed",
      "closed true",
      session.pmRecoverySavedText(1),
    ]);
  });

  it("says why a work order can't take the change and won't save it", async () => {
    const problem = "This work order is on hold.";
    const blocked = review.rows.map((row) => ({
      ...row,
      after: null,
      problem,
    }));
    const { show } = sheet({
      review: async () => ({ kind: "ok", value: { rows: blocked, loads: [] } }),
      confirm: async () => assert.fail("nothing may be saved"),
    });
    await pickCrew(show);
    confirmOf(await show()).onPress();
    const drawn = await show();
    assert.ok(said(drawn).includes(problem));
    assert.equal(confirmOf(drawn).disabled, true);
  });

  it("can't review without a connection", async () => {
    const never = async () => assert.fail("no call offline");
    const drawn = await sheet({ review: never, confirm: never }, false).show();
    assert.equal(confirmOf(drawn).disabled, true);
    assert.equal(named(drawn, "Note")[0]?.body, words.offline);
  });
});

describe("the phone's recovery plan calls (#1264)", () => {
  it("keeps the fresh review of a refused save", async () => {
    const refusal = { error: "recovery_changed", stale: ["a"], review };
    const urls: string[] = [];
    const api = recoveryPlanApi("https://hum.example.test", "token", "s1", {
      fetch: async (url) => {
        urls.push(url);
        return Response.json(refusal, { status: 409 });
      },
    });
    const answer = await api.confirm({
      orders: [{ work_order_id: "a", version: 3 }],
      change: { kind: "edit", crew_id: CREW },
      reason: null,
    });
    assert.deepEqual(answer, { kind: "refused", refusal });
    assert.deepEqual(urls, [
      "https://hum.example.test/api/sites/s1/pm-compliance/recovery/confirm",
    ]);
  });
});
