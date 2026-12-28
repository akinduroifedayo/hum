import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type Pm,
  type PmRow,
  type PmShownState,
  pmCapabilities,
  pmNamed,
  pmStaleRows,
  pmStaleText,
  pmSwitchOffer,
  type WorkOrder,
} from "@hum/session";
import { pmsApi } from "../src/pms/api.ts";
import { pmCopy } from "../src/pms/copy.ts";
import {
  type PmApiError,
  type PmAsset,
  pausedLine,
  pmEntries,
  stateNotes,
  statePill,
} from "../src/pms/model.ts";
import {
  mergePm,
  openOrderIn,
  openOrderOf,
  orderFlag,
  type PmControlOutcome,
  pmControlNotice,
  reasonProblemText,
  runPmControl,
  staleLine,
  switchConfirm,
  switchedText,
  switchReason,
  syncMark,
  withAnswers,
  withCurrentStatus,
} from "../src/pms/state-controls.ts";
import type { PmNode } from "../src/pms/store.ts";

const SERVER = "https://hum.example.test";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ASSET = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const PM_ID = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f901";
const ORDER = "3d4e5f60-7182-4930-a4b5-c6d7e8f90112";

const pm = (extra: Partial<Pm> = {}): Pm => ({
  id: PM_ID,
  site_id: SITE,
  code: "PM-0007",
  asset_id: ASSET,
  title: "lubricate coupling",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 30,
  start_on: "2026-11-01",
  lead_days: 5,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-31",
  cycle_index: 2,
  version: 3,
  group_key: null,
  ...extra,
});

const order = (extra: Partial<WorkOrder> = {}) =>
  ({
    id: ORDER,
    code: "WO-1130",
    status: "scheduled",
    pm: { id: PM_ID, cycle_index: 2, due_on: "2026-12-18", version: 1 },
    ...extra,
  }) as WorkOrder;

const node = (p: Pm): PmNode => ({
  pm: p,
  sync: "synced",
  skip: null,
  refusal: null,
});

it("cannot raise from an attention list behind the approval or a newer pull", () => {
  const old = pm({ version: 4, needs_attention: true });
  const status = {
    id: PM_ID,
    site_id: SITE,
    install_id: "epoch",
    switched_off: true,
    version: 5,
  };
  const other = pm({ id: "another", needs_attention: true });
  const rows = pmStaleRows([old, other], {
    may: { apply: true },
    online: true,
  });
  const shown = withCurrentStatus(rows, [
    { ...node(pm({ version: 3 })), status },
  ]);
  assert.equal(
    withCurrentStatus(rows, [{ ...node(old), statusPending: "waiting" }])[0]
      ?.action.kind,
    "none",
  );
  assert.equal(shown[0]?.state, "switched_off");
  assert.equal(shown[0]?.action.kind, "none");
  assert.equal(shown[1]?.action.kind, "raise");
  const enabled = pm({ version: 6 });
  assert.equal(
    withCurrentStatus(rows, [node(enabled)])[0]?.action.kind,
    "none",
  );
});

function entryOf(
  p: Pm,
  state: PmAsset["state"] = "in_service",
  orders: WorkOrder[] = [],
) {
  const [entry] = pmEntries({
    nodes: [node(p)],
    outcomes: [],
    orders,
    assets: [
      { id: ASSET, name: "Conveyor 2", code: "AST-0002", location: "", state },
    ],
    siteShare: 0.1,
  });
  assert.ok(entry);
  return entry;
}

const byPerson = {
  switched_off: true,
  next_due_on: null,
  switched_off_reason: "Line rebuilt",
  switched_off_by_name: "Sample Planner",
  switched_off_at: "2026-12-10T16:40:00.000Z",
};

describe("a PM's state on the phone (#520)", () => {
  it("gives each of the four states a word and an icon", () => {
    const pills = (
      ["on", "paused", "switched_off", "ended"] satisfies PmShownState[]
    ).map((state) => statePill({ state }));
    assert.deepEqual(
      pills.map((pill) => pill.label),
      ["On", "Paused", "Switched off", "Ended"],
    );
    assert.equal(new Set(pills.map((pill) => pill.icon)).size, 4);
  });

  it("stays On while its order is open, with the order's facts elsewhere", () => {
    const floating = entryOf(
      pm({ mode: "floating", next_due_on: null }),
      "in_service",
      [order()],
    );
    assert.equal(statePill(floating.view).label, "On");
    assert.equal(floating.view.next.kind, "after_completion");
  });

  it("names the person, the site's date and time, and the reason", () => {
    const [note, ...more] = stateNotes(
      entryOf(pm(byPerson)),
      "America/Chicago",
    );
    assert.equal(more.length, 0);
    assert.equal(note?.title, "Switched off by Sample Planner");
    assert.match(note?.body ?? "", /10 Dec 2026/);
    assert.match(note?.body ?? "", /10:40/);
    assert.match(note?.body ?? "", /Line rebuilt/);
  });

  it("names nobody for an import or a copy from the type's defaults", () => {
    const imported = stateNotes(
      entryOf(
        pm({
          ...byPerson,
          switched_off_reason: "import",
          switched_off_by_import: true,
        }),
      ),
      "UTC",
    );
    assert.equal(imported[0]?.title, "Imported switched off for review");
    assert.doesNotMatch(JSON.stringify(imported), /Sample Planner/);
    const copied = stateNotes(
      entryOf(
        pm({
          switched_off: true,
          not_switched_on_yet: true,
          copied_from_type_name: "Conveyor",
          start_on_chosen: false,
        }),
      ),
      "UTC",
    );
    assert.equal(
      copied[0]?.body,
      "Copied from Conveyor defaults · not switched on yet",
    );
  });

  it("shows the pause and the switch-off when both hold", () => {
    const entry = entryOf(pm(byPerson), "in_storage");
    assert.equal(statePill(entry.view).label, "Paused");
    assert.deepEqual(
      stateNotes(entry, "UTC").map((note) => note.title),
      ["Paused · In storage", "Switched off by Sample Planner"],
    );
    assert.equal(pausedLine(entry.view), "In storage · Switched off");
  });

  it("flags the open order of a paused PM, on its page, its row and the order", () => {
    const entry = entryOf(pm(), "out_of_service", [order()]);
    const flag = stateNotes(entry, "UTC").find((note) => note.key === "flag");
    assert.equal(flag?.title, "Planner flag · WO-1130 stays open");
    assert.deepEqual(flag?.order, { id: ORDER, code: "WO-1130" });
    assert.equal(pausedLine(entry.view), "Out of service · WO-1130 flagged");
    assert.equal(entry.view.open?.status, "scheduled");
    assert.equal(
      orderFlag(order(), [pm()], "out_of_service")?.title,
      "Planner flag · Asset Out of service",
    );
  });

  it("flags no order in service, past its cycle, ended or of a PM not held", () => {
    const entry = entryOf(pm(), "in_service", [order()]);
    assert.deepEqual(stateNotes(entry, "UTC"), []);
    assert.equal(pausedLine(entry.view), null);
    assert.equal(orderFlag(order(), [pm()], "in_service"), null);
    assert.equal(orderFlag(order(), [pm()], undefined), null);
    assert.equal(orderFlag(order(), [], "in_storage"), null);
    assert.equal(
      orderFlag(order(), [pm({ cycle_index: 3 })], "in_storage"),
      null,
    );
    assert.equal(
      orderFlag(order({ status: "cancelled" }), [pm()], "in_storage"),
      null,
    );
  });
});

const refuse = (error: string, extra: Partial<PmApiError> = {}) => ({
  kind: "refused" as const,
  error: { error, ...extra } as PmApiError,
});
const ok = <T>(value: T) => ({ kind: "ok" as const, value });
const unreachable = { kind: "unreachable" as const };

describe("a switch that fails (#520)", () => {
  type Detail = { pm: Pm; open: { id: string; code: string | null } | null };
  const on: Detail = { pm: pm(), open: { id: ORDER, code: "WO-1130" } };
  const off: Detail = { pm: pm({ switched_off: true }), open: null };

  async function switchOff(
    sent: Awaited<ReturnType<Parameters<typeof runPmControl>[0]["send"]>>,
    reread: Awaited<ReturnType<Parameters<typeof runPmControl>[0]["reread"]>>,
  ) {
    const calls: string[] = [];
    const outcome = (await runPmControl<Detail, Detail>({
      send: async () => {
        calls.push("send");
        return sent as never;
      },
      reread: async () => {
        calls.push("reread");
        return reread as never;
      },
      happened: (fresh) => fresh.pm.switched_off,
    })) as PmControlOutcome<Detail, Detail>;
    return {
      outcome,
      calls,
      notice: pmControlNotice(outcome, (fresh) => fresh.open),
    };
  }

  it("shows nothing and reads nothing more when Hum answers", async () => {
    const { outcome, calls, notice } = await switchOff(ok(off), unreachable);
    assert.deepEqual(outcome, { kind: "done", value: off });
    assert.deepEqual(calls, ["send"]);
    assert.equal(notice, null);
  });

  it("re-reads the PM after a refusal and leaves only close", async () => {
    const { outcome, calls, notice } = await switchOff(
      refuse("pm_already_switched_off"),
      ok(on),
    );
    assert.deepEqual(calls, ["send", "reread"]);
    assert.equal(outcome.kind, "refused");
    assert.deepEqual(notice, {
      text: "This PM is already switched off.",
      order: on.open,
      closeOnly: true,
    });
  });

  it("still explains a refusal when the re-read fails", async () => {
    const { notice } = await switchOff(refuse("pm_asset_retired"), unreachable);
    assert.equal(notice?.text, "The asset is retired, so this PM has ended.");
    assert.equal(notice?.order, null);
  });

  it("never sends twice after a lost answer", async () => {
    const happened = await switchOff(unreachable, ok(off));
    assert.deepEqual(happened.outcome, { kind: "happened", fresh: off });
    assert.deepEqual(happened.calls, ["send", "reread"]);

    const unsure = await switchOff(unreachable, ok(on));
    assert.deepEqual(unsure.calls, ["send", "reread"]);
    assert.equal(unsure.outcome.kind, "uncertain");
    assert.match(unsure.notice?.text ?? "", /shows the latest from the server/);
    assert.equal(unsure.notice?.closeOnly, false);

    const offline = await switchOff(unreachable, unreachable);
    assert.equal(offline.notice?.text, pmCopy.uncertainUnread);
    assert.equal(offline.notice?.closeOnly, false);
  });

  it("keeps the dialog for a bad reason or any other failure", async () => {
    const blank = await switchOff(
      refuse("bad_request", { field: "reason", problem: "blank" } as never),
      unreachable,
    );
    assert.deepEqual(blank.outcome, { kind: "reason", problem: "blank" });
    assert.deepEqual(blank.calls, ["send"]);
    assert.equal(blank.notice, null);
    const other = await switchOff(refuse("bad_request"), unreachable);
    assert.deepEqual(other.notice, {
      text: "That didn’t save. Try again.",
      order: null,
      closeOnly: false,
    });
  });

  it("tells lost access and a lost sign-in apart", async () => {
    for (const code of ["role_refused", "not_found"]) {
      const { outcome, calls, notice } = await switchOff(refuse(code), ok(on));
      assert.deepEqual(outcome, { kind: "access", fresh: on });
      assert.deepEqual(calls, ["send", "reread"]);
      assert.equal(notice, null);
    }
    const out = await switchOff(refuse("session_ended"), unreachable);
    assert.deepEqual(out.outcome, {
      kind: "signed_out",
      error: "session_ended",
    });
    const later = await switchOff(unreachable, refuse("signed_out"));
    assert.deepEqual(later.outcome, {
      kind: "signed_out",
      error: "signed_out",
    });
  });

  it("trims the reason and refuses a blank or too long one", () => {
    assert.deepEqual(switchReason("  Line rebuilt \n"), {
      ok: true,
      reason: "Line rebuilt",
    });
    assert.deepEqual(switchReason("  "), { ok: false, problem: "blank" });
    const long = switchReason("x".repeat(5000));
    assert.ok(!long.ok);
    assert.equal(reasonProblemText(long.problem), "Use a shorter reason.");
  });

  it("offers the switch only to a builder online, and never on Ended", () => {
    const { view } = entryOf(pm());
    const build = pmCapabilities(["Planner"]);
    assert.equal(pmSwitchOffer(view, build, true), "off");
    assert.equal(pmSwitchOffer(view, build, false), null);
    assert.equal(pmSwitchOffer(view, pmCapabilities(["Viewer"]), true), null);
    assert.equal(
      pmSwitchOffer(entryOf(pm(), "retired").view, build, true),
      null,
    );
  });

  it("asks about the order, the pause and a start that is today", () => {
    const open = entryOf(pm(), "in_service", [order()]).view;
    assert.match(
      switchConfirm("off", open).body[0] ?? "",
      /WO-1130 stays open · Scheduled · Due .*18 Dec/,
    );
    const copy = entryOf(
      pm({ switched_off: true, start_on_chosen: false }),
      "in_storage",
    ).view;
    const words = switchConfirm("on", copy).body.join(" ");
    assert.match(words, /Its schedule starts today/);
    assert.match(words, /In storage/);
  });
});

describe("Hum's answer before the sync brings it (#520)", () => {
  it("shows the newer copy, and lets a synced one win once it is as new", () => {
    const answer = pm({
      switched_off: true,
      version: 4,
      state: "switched_off",
    });
    const answers = new Map([[PM_ID, answer]]);
    const [over] = withAnswers([node(pm())], answers);
    assert.equal(over?.pm.switched_off, true);
    assert.equal(over?.pm.state, undefined, "the synced asset decides");
    const synced = node(pm({ version: 4 }));
    assert.equal(withAnswers([synced], answers)[0], synced);
  });

  it("says the state and the next due point", () => {
    assert.equal(switchedText("off", pm()), "PM switched off");
    assert.match(
      switchedText("on", pm()),
      /^PM switched on · Next due .*31 Dec/,
    );
    assert.equal(
      switchedText("on", pm({ asset_state: "out_of_service" })),
      "PM switched on · Paused, asset Out of service",
    );
  });

  it("marks a moved PM or PM order, and nothing else", () => {
    const facts = { nodes: [node(pm())], orders: [order()] };
    const plain = order({ id: "other", pm: undefined } as never);
    const mark = syncMark(facts);
    assert.equal(syncMark({ ...facts, orders: [order(), plain] }), mark);
    assert.notEqual(
      syncMark({ ...facts, orders: [order({ status: "done" } as never)] }),
      mark,
    );
    assert.notEqual(
      syncMark({ ...facts, nodes: [node(pm({ version: 4 }))] }),
      mark,
    );
  });
});

const staleRow = (extra: Partial<PmRow> = {}): PmRow => ({
  ...pm(),
  asset_name: "Conveyor 2",
  asset_state: "in_service",
  state: "on",
  needs_attention: true,
  last_completed_on: "2026-09-25",
  open_work_order: null,
  ...extra,
});

const open = {
  id: ORDER,
  code: "WO-1130",
  status: "scheduled",
  due_on: "2026-12-18",
} as NonNullable<PmRow["open_work_order"]>;

describe("PMs last done more than one interval ago (#520)", () => {
  const planner = { may: { apply: true }, online: true };

  it("offers the open order in place of a raise, and a raise only to a Planner online", () => {
    const rows = [
      staleRow({ id: "a" }),
      staleRow({ id: "b", open_work_order: open }),
      staleRow({ id: "c", state: "paused" }),
      staleRow({ id: "d", needs_attention: false }),
    ];
    const kinds = (at: typeof planner) =>
      pmStaleRows(rows, at).map((row) => row.action.kind);
    assert.deepEqual(kinds(planner), ["raise", "open_order", "none"]);
    assert.deepEqual(kinds({ ...planner, online: false }), [
      "none",
      "open_order",
      "none",
    ]);
    assert.deepEqual(kinds({ ...planner, may: { apply: false } }), [
      "none",
      "open_order",
      "none",
    ]);
    assert.equal(
      pmStaleText.raiseFor(pmNamed(rows[0] as PmRow)),
      "Raise work order for lubricate coupling · PM-0007",
    );
  });

  it("says the PM, its asset and when it was last done", () => {
    const [row] = pmStaleRows([staleRow()], planner);
    assert.ok(row);
    assert.match(
      staleLine(row, "2026-12-13"),
      /^PM-0007 · Conveyor 2 · Last done .*25 Sep$/,
    );
    assert.match(staleLine(row, "2027-01-04"), /2026$/);
  });

  it("puts a raised order in the list it already holds", () => {
    const rows = [staleRow(), staleRow({ id: "other" })];
    const raised = mergePm(rows, pm({ version: 4 }), open);
    assert.deepEqual(openOrderIn(raised, PM_ID), open);
    assert.equal(openOrderIn(raised, "other"), null);
    assert.equal(raised[0]?.asset_name, "Conveyor 2");
    const switched = mergePm(raised, pm({ version: 5, switched_off: true }));
    assert.deepEqual(openOrderIn(switched, PM_ID), open, "a switch keeps it");
    assert.equal(switched[0]?.switched_off, true);
  });
});

describe("the state calls to Hum (#520)", () => {
  function server(answer: unknown, status = 200) {
    const sent: { url: string; method: string | undefined; body: unknown }[] =
      [];
    const api = pmsApi(SERVER, "token", SITE, {
      fetch: async (url: string, init: RequestInit) => {
        sent.push({
          url: url.replace(SERVER, ""),
          method: init.method,
          body: init.body == null ? undefined : JSON.parse(String(init.body)),
        });
        return new Response(JSON.stringify(answer), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
    });
    return { api, sent };
  }
  const base = `/api/sites/${SITE}/pms`;
  const wire = {
    id: ORDER,
    code: "WO-1130",
    status: "scheduled",
    pm_cycle_index: 2,
    pm_due_on: "2026-12-18",
    pm_version: 1,
    pm_tolerance_days: 3,
  };

  it("sends the reason with a switch-off and an empty object with the others", async () => {
    const { api, sent } = server({ pm: pm(), outcomes: [] });
    await api.switchOff(PM_ID, "Line rebuilt");
    await api.switchOn(PM_ID);
    await api.raise(PM_ID);
    assert.deepEqual(sent, [
      {
        url: `${base}/${PM_ID}/switch-off`,
        method: "POST",
        body: { reason: "Line rebuilt" },
      },
      { url: `${base}/${PM_ID}/switch-on`, method: "POST", body: {} },
      { url: `${base}/${PM_ID}/raise`, method: "POST", body: {} },
    ]);
  });

  it("reads the list, the raised order and a refusal's field", async () => {
    const list = server({
      pms: [{ ...staleRow(), open_work_order: wire }, {}],
    });
    const rows = await list.api.list();
    assert.ok(rows.kind === "ok");
    assert.equal(rows.value.length, 1);
    assert.equal(rows.value[0]?.needs_attention, true);
    assert.equal(rows.value[0]?.last_completed_on, "2026-09-25");
    assert.equal(openOrderIn(rows.value, PM_ID)?.code, "WO-1130");
    assert.deepEqual(
      list.sent.map((call) => [call.method, call.url]),
      [["GET", base]],
    );

    const raised = await server({
      pm: pm(),
      outcomes: [],
      open_work_order: wire,
    }).api.raise(PM_ID);
    assert.ok(raised.kind === "ok");
    assert.equal(raised.value.open?.code, "WO-1130");

    const refused = await server(
      { error: "bad_request", field: "reason", problem: "too_long" },
      400,
    ).api.switchOff(PM_ID, "x");
    assert.ok(refused.kind === "refused");
    assert.equal(refused.error.field, "reason");
    assert.equal(refused.error.problem, "too_long");
  });

  it("links a refused switch to the order in the re-read", async () => {
    const detail = await server({
      pm: pm(),
      outcomes: [],
      open_work_order: wire,
    }).api.detail(PM_ID);
    assert.ok(detail.kind === "ok");
    assert.equal(openOrderOf(detail.value)?.id, ORDER);
  });
});

describe("where the state controls are drawn (#520)", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

  it("names each Raise button's PM for a screen reader", () => {
    assert.match(
      source("pms/PmStaleList.tsx"),
      /spoken=\{pmStaleText\.raiseFor\(pmNamed\(pm\)\)\}/,
    );
    assert.match(
      source("asset-types/ui.tsx"),
      /accessibilityLabel=\{spokenText\(spoken \?\? label\)\}/,
    );
  });

  it("offers no pause or resume anywhere", () => {
    for (const file of ["PmsScreen", "PmStaleList", "PmSwitchSheet"])
      assert.doesNotMatch(source(`pms/${file}.tsx`), /onPause|onResume/);
  });
});
