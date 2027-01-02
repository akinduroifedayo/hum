import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Action, can, type Role } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore, type RefusedChange } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { notAppliedRowTitle } from "../src/inbox/copy.ts";
import { inboxOf, notAppliedChoices } from "../src/inbox/model.ts";
import { stopPanels, stopReview } from "../src/inbox/stop-review.ts";
import { platforms, schemes, stage } from "./draw-part.ts";
import { files, phone, ZONE } from "./inbox-1352.ts";
import { all, button, pressable, screen, slot, tap } from "./inbox-screen.ts";
import { h } from "./render-bar.ts";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const site = id(1),
  asset = id(2),
  order = id(3),
  stop = id(4);
const start = "2026-12-30T19:13:31.715Z";
const end = "2026-12-30T20:13:31.715Z";
const reason = { key: "jam", text: "Paper jam" };
const component = { kind: "asset", asset_id: id(8), text: "Inlet wheel" };
const correction = {
  kind: "downtime_correct",
  from_version: 2,
  stopped_at: start,
  restarted_at: null,
  failed: "no",
  reason: "  Belt stopped upstream.  ",
  evidence: [{ id: id(6), revision: "9999988" }],
};
const create = {
  asset_id: asset,
  stopped_at: start,
  restarted_at: end,
  start_uncertain: true,
  planned: "planned",
  stop_reason: reason,
  component,
  failed: "no",
  work_order_id: order,
};
const answer = {
  kind: "downtime_classify",
  stop_reason: reason,
  failed: "no",
  component,
};
function scene(
  fields: Record<string, Json>,
  detail: string,
  role: Role = "Supervisor",
  grant = false,
) {
  const db = nodeSqliteDriver(":memory:");
  const store = DeviceStore.open(db, () => true);
  const machine = {
    id: asset,
    code: "MX-3",
    name: "Inlet mixer",
    state: "active",
  };
  const job = {
    id: order,
    asset_id: asset,
    title: "Fit guard",
    code: "WO-15",
    status: "approved" as const,
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
  };
  const row = (
    table: string,
    data: { id: string } & Record<string, Json>,
    version = 1,
  ) =>
    ({
      table,
      row: {
        site_id: site,
        deleted_at: null,
        field_versions: {},
        version,
        ...data,
      },
    }) satisfies SyncedRow;
  const pull = (v: number) =>
    store.applyPull({
      sites: [site],
      pages: [
        {
          site_id: site,
          cursor: String(v),
          more: false,
          rows: [
            row("asset", machine),
            row("work_order", job),
            row(
              "asset_downtime",
              {
                id: stop,
                asset_id: asset,
                stopped_at: v === 1 ? start : end,
                restarted_at: end,
                planned: "unplanned",
                failed: "yes",
                stop_reason: { key: "jam", text: "Renamed jam" },
                component: { kind: "entry", key: "seal", text: "Seal" },
                correction_reason: "Private history",
              },
              v,
            ),
          ],
        },
      ],
    });
  pull(1);
  if (fields.kind) store.command("asset_downtime", stop, fields);
  else store.create("asset_downtime", site, fields);
  const change = store.outbox()[0]?.change;
  assert.ok(change);
  store.applyReceipts([
    {
      change_id: change.change_id,
      outcome: "refused",
      reason: "invalid",
      detail,
    },
  ]);
  pull(2);
  const opened = DeviceStore.open(db);
  const refusal = opened.notApplied()[0];
  assert.ok(refusal);
  const reader = {
    assets: [machine],
    orders: [job],
    roles: [role],
    personId: id(7),
    schedule: { crews: [] },
    may: (a: Action) =>
      a === "recordStopWithoutWorkOrder" ? grant : can(role, a),
  };
  const review = (over: Partial<RefusedChange> = {}, visible = true) => {
    const item = stopReview(
      opened,
      { ...reader, orders: visible ? [job] : [] },
      { ...refusal, ...over },
      ZONE,
    );
    assert.ok(item);
    return item;
  };
  return { review, opened, refusal, machine };
}
describe("a phone refusal under Needs review (#1736)", () => {
  it("keeps original words and time across a pull and restart, comparing only the pulled fields", () => {
    const { review, opened, refusal } = scene(
      answer,
      "downtime_already_answered",
    );
    const item = review();
    assert.equal(item.title, "Your answers weren’t added");
    assert.equal(item.subtitle, "Stopped Wed 30 Dec, 13:13");
    assert.deepEqual(
      item.entered.map((r) => r.value),
      ["Paper jam", "No", "Inlet wheel"],
    );
    assert.deepEqual(
      item.different.map((r) => r.value),
      ["Yes", "Seal"],
    );
    assert.match(item.why, /open the stop and correct it/);
    assert.equal(item.canOpen, true);
    assert.equal(
      notAppliedRowTitle({ refusal, record: item.record }),
      item.title,
    );
    assert.equal(inboxOf(opened, site, ["Supervisor"]).needsReview, 1);
    assert.equal(inboxOf(opened, id(10), ["Supervisor"]).needsReview, 0);
    assert.equal(opened.outbox()[0]?.change.fields.stopped_at, undefined);
    opened.discard(refusal.change.change_id);
    assert.equal(opened.notApplied().length, 0);
    assert.equal(
      opened.confirmedRecord("asset_downtime", stop)?.data.failed,
      "yes",
    );
  });
  it("keeps the subject time apart from proposed times and names invalid picks by action", () => {
    const { review } = scene(
      { ...correction, stopped_at: end, component, stop_reason: reason },
      "downtime_component_invalid",
    );
    assert.equal(review().subtitle, "Stopped Wed 30 Dec, 13:13");
    assert.equal(review().entered[0]?.value, "Wed 30 Dec, 14:13");
    assert.match(review().why, /“Inlet wheel”.*Correct the stop again/);
    assert.match(
      review({ detail: "downtime_reason_invalid" }).why,
      /“Paper jam”.*Correct the stop again/,
    );
    const fix = scene(answer, "downtime_reason_invalid").review;
    assert.match(fix().why, /“Paper jam”.*Open the stop and correct it/);
    assert.match(
      fix({ detail: "downtime_component_invalid" }).why,
      /“Inlet wheel”.*Open the stop and correct it/,
    );
  });
  it("keeps planned, failure and correction separate, with no ids, revisions or omitted answers", () => {
    const { review } = scene(correction, "downtime_changed");
    const r = review();
    assert.equal(r.title, "Your correction wasn’t applied");
    assert.match(r.why, /another answer you had in view/);
    assert.equal(
      r.left,
      "Left as they were: Planned? · Why it stopped · Failed component",
    );
    assert.deepEqual(
      r.entered.map((x) => x.value),
      ["Wed 30 Dec, 13:13", "Not yet", "No", "1", correction.reason],
    );
    assert.deepEqual(
      r.different.map((x) => x.value),
      ["Wed 30 Dec, 14:13", "Wed 30 Dec, 14:13", "Yes"],
    );
    assert.doesNotMatch(
      JSON.stringify([r.entered, r.different, r.why]),
      /00000000-|9999988|Private history|Renamed/,
    );
    assert.match(
      review({ detail: "downtime_already_stopped" }).why,
      /Check both stops/,
    );
    const empty = stopPanels(
      "correct",
      { stop_reason: null, component: null, evidence: [] },
      ZONE,
      null,
    );
    assert.deepEqual(
      empty.entered.map((x) => x.value),
      ["Cleared", "Cleared", "None"],
    );
    const old = stopPanels(
      "new",
      {
        stop_reason: null,
        component: null,
        planned: "unknown",
        failed: "unknown",
      },
      ZONE,
      null,
    );
    assert.deepEqual(
      old.entered.map((x) => [x.value, !!x.muted]),
      [
        ["Unknown", false],
        ["Not answered", true],
        ["Unknown", false],
        ["Not answered", true],
      ],
    );
    assert.deepEqual(
      stopPanels(
        "answer",
        { stop_reason: { key: "unknown", text: "Old" } },
        ZONE,
        null,
      ).entered,
      [{ label: "Why it stopped", value: "Unknown reason" }],
    );
  });
  it("uses only an available work order on this machine and never offers resend", () => {
    const { review, refusal } = scene(
      create,
      "downtime_reason_invalid",
      "Viewer",
      true,
    );
    const r = review();
    assert.equal(r.title, "This downtime record wasn’t added");
    assert.equal(r.canOpen, true);
    assert.equal(
      r.why,
      "“Paper jam” isn’t on this site’s list, so this stop isn’t in Hum. Record it again with a reason from the list.",
    );
    assert.deepEqual(
      r.entered.map((x) => x.value),
      [
        "Before Wed 30 Dec, 13:13",
        "Wed 30 Dec, 14:13",
        "Planned",
        "Paper jam",
        "No",
        "Inlet wheel",
        "WO-15 · Fit guard",
      ],
    );
    assert.doesNotMatch(
      JSON.stringify(review({}, false).entered),
      /WO-15|Fit guard|00000000-/,
    );
    assert.deepEqual(r.different, []);
    assert.deepEqual(notAppliedChoices(refusal), { correct: false });
    assert.match(
      review({ detail: "downtime_component_invalid" }).why,
      /“Inlet wheel”.*another component, or none/,
    );
    assert.match(
      review({ detail: "downtime_times_invalid" }).why,
      /restart is before/,
    );
  });
  it("leaves Discard alone for lost access, retirement and a reader who cannot correct", () => {
    for (const [fields, word] of [
      [answer, "add answers"],
      [create, "record downtime"],
      [correction, "correct downtime"],
    ] as const) {
      const { review, machine } = scene(
        { ...fields },
        "downtime_reason_invalid",
        "Viewer",
      );
      assert.equal(review().canOpen, false);
      const lost = review({ reason: "not_a_member" });
      assert.equal(lost.record, null);
      assert.deepEqual(lost.different, []);
      assert.equal(lost.why, "You no longer belong to this site.");
      assert.doesNotMatch(JSON.stringify(lost.entered), /Fit guard/);
      assert.ok(review({ reason: "not_allowed" }).why.includes(word));
      assert.equal(review({ reason: "unknown_record" }).canOpen, false);
      machine.state = "retired";
      assert.match(review().why, /retired/);
    }
    const { review } = scene(answer, "downtime_already_answered", "Technician");
    assert.match(review().why, /ask a Supervisor/);
    assert.match(
      review({ detail: "downtime_reason_invalid" }).why,
      /Tell a Supervisor why/,
    );
    assert.match(
      review({ detail: "downtime_component_invalid" }).why,
      /Tell a Supervisor which/,
    );
  });
});

const reviewPhone = {
  ...phone,
  screenMargin: 16,
  BarInPlaceOfTabs: {},
  PinnedActionBar: slot(),
  PinnedBarScope: (p: { children: (n: number) => unknown; bar: unknown }) =>
    h("View", { children: [p.children(0), p.bar] }),
};

for (const platform of platforms)
  for (const scheme of schemes) {
    it(`renders only permitted actions with wrapping stop details on ${platform} in ${scheme}`, () => {
      const { review } = scene(correction, "downtime_changed");
      for (const fontScale of [1, 2]) {
        const draw = stage("inbox/StopReviewScreen.tsx", "StopReviewScreen", {
          platform,
          scheme,
          fontScale,
          extra: reviewPhone,
          more: files,
        });
        const calls: string[] = [];
        const actions = {
          open: () => calls.push("open"),
          discard: () => calls.push("discard"),
        };
        const page = draw({ review: review(), ...actions });
        const words = screen(page).join(" ");
        assert.match(
          words,
          /Not applied.*Inlet mixer.*What you entered.*Other answers in view.*Reason for the correction.*Already in Hum.*Only you see this item/,
        );
        assert.doesNotMatch(words, /9999988|00000000-|resend/i);
        assert.equal(
          all(page, "Icon").some((p) => p.props.name === "assets-tile"),
          fontScale === 1,
        );
        const buttons = pressable(page);
        const open = button(page, "Open asset"),
          discard = button(page, "Discard");
        assert.equal(
          buttons.indexOf(open) < buttons.indexOf(discard),
          fontScale === 2,
        );
        tap(open);
        tap(discard);
        assert.deepEqual(calls, ["open", "discard"]);
        const lost = draw({
          review: review({ reason: "not_a_member" }),
          ...actions,
        });
        assert.deepEqual(
          pressable(lost).map((p) => p.props.label),
          ["Discard"],
        );
        assert.doesNotMatch(
          screen(lost).join(" "),
          /Inlet mixer|MX-3|Already in Hum/,
        );
      }
    });
  }

it("opens the author's refusal from the counted group and never resends on Discard", () => {
  const { review, opened, refusal } = scene(
    answer,
    "downtime_already_answered",
    "Viewer",
  );
  const draw = stage("inbox/InboxTab.tsx", "InboxTab", {
    extra: reviewPhone,
    more: [...files, "inbox/StopReviewScreen.tsx"],
  });
  const calls: unknown[] = [];
  const props = {
    inbox: inboxOf(opened, site, ["Viewer"]),
    list: "conflicts",
    openId: null,
    timeZone: ZONE,
    leave: (then: () => void) => then(),
    onOpen: (v: unknown) => calls.push(v),
    actions: {
      stopReview: () => review(),
      discard: (id: string) => opened.discard(id),
    },
  };
  const list = draw(props);
  assert.equal(all(list, "Section")[0]?.props.count, 1);
  assert.equal(all(list, "Section")[0]?.props.title, "Needs review");
  tap(button(list, "Your answers weren’t added, MX-3 · Inlet mixer"));
  assert.deepEqual(calls, [refusal.change.change_id]);
  const page = draw({ ...props, openId: calls[0], stopPage: review() });
  assert.deepEqual(
    pressable(page).map((p) => p.props.label),
    ["Discard"],
  );
  tap(button(page, "Discard"));
  assert.deepEqual(calls, [refusal.change.change_id, null]);
  assert.equal(opened.notApplied().length, 0);
});
