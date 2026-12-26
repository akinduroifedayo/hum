import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  pmControlFailure,
  pmControlHappened,
  pmRowNotes,
  pmRowOf,
  pmStateNotes,
  runPmControl,
} from "../src/pm-state-model.ts";
import { createPmsApi, type PmDetail, type PmResult } from "../src/pms-api.ts";
import { pmDetailView, pmRowView } from "../src/pms-model.ts";
import {
  BY_PERSON,
  COPIED,
  IMPORTED,
  ORDER,
  openOrder,
  orderBody,
  PAUSED,
  PM_ID,
  pmBody,
  pmDetail,
  pmRow,
  SITE,
} from "./pm-state-samples.ts";

const CHICAGO = "America/Chicago";
const notes = (detail: PmDetail) =>
  pmStateNotes(pmDetailView(detail), CHICAGO).map((n) => [
    n.kind,
    n.title,
    n.body,
  ]);
const EFFECT = "Hum creates no new work orders while this PM is switched off.";

describe("PM page notes", () => {
  it("says nothing on a PM that is on", () => {
    assert.deepEqual(notes(pmDetail()), []);
  });
  it("names the person, the site's date and time, and the reason", () => {
    assert.deepEqual(notes(pmDetail({ ...BY_PERSON, state: "switched_off" })), [
      [
        "switched_off",
        "Switched off by Sam Rivera",
        `8 Dec 2026, 14:05 · Seasonal shutdown. ${EFFECT}`,
      ],
    ]);
  });
  it("names no person on an import or a copy from the type's defaults", () => {
    assert.deepEqual(notes(pmDetail({ ...IMPORTED, state: "switched_off" })), [
      ["switched_off", "Imported switched off for review", EFFECT],
    ]);
    assert.deepEqual(notes(pmDetail({ ...COPIED, state: "switched_off" })), [
      [
        "switched_off",
        "Switched off",
        "Copied from Conveyor defaults · not switched on yet",
      ],
    ]);
  });
  it("shows the pause, the person's switch-off and the planner flag together", () => {
    const view = pmDetailView(pmDetail({ ...PAUSED, ...BY_PERSON }, openOrder));
    const shown = pmStateNotes(view, CHICAGO);
    assert.deepEqual(
      shown.map((n) => n.title),
      [
        "Paused · Out of service",
        "Switched off by Sam Rivera",
        "Planner flag · WO-1130 stays open",
      ],
    );
    assert.deepEqual(shown[2]?.order, { id: ORDER, code: "WO-1130" });
  });
  it("doesn't flag an open order while the asset is in service", () => {
    assert.deepEqual(notes(pmDetail({}, openOrder)), []);
  });
  it("says only that an ended PM has ended", () => {
    assert.deepEqual(
      pmStateNotes(
        pmDetailView(
          pmDetail({ ...BY_PERSON, asset_state: "retired", state: "ended" }),
        ),
        CHICAGO,
      ).map((n) => n.kind),
      ["ended"],
    );
  });
});

describe("list row line", () => {
  const line = (extra: Record<string, unknown>) =>
    pmRowNotes(pmRowView(pmRow(extra)));
  it("names the asset's state, the switch-off and the flagged order", () => {
    assert.deepEqual(line({}), []);
    assert.deepEqual(line({ ...BY_PERSON, state: "switched_off" }), []);
    assert.deepEqual(line({ ...PAUSED, ...BY_PERSON }), [
      "Out of service",
      "Switched off",
    ]);
    assert.deepEqual(line({ ...PAUSED, open_work_order: orderBody }), [
      "Out of service",
      "WO-1130 flagged",
    ]);
    assert.deepEqual(line({ ...IMPORTED, state: "switched_off" }), [
      "Imported switched off for review",
    ]);
    assert.deepEqual(line({ ...COPIED, state: "switched_off" }), [
      "Copied from Conveyor defaults · not switched on yet",
    ]);
  });
  it("keeps the flag for an open order the list can't name", () => {
    assert.deepEqual(line({ ...PAUSED, open_asset_paused: true }), [
      "Out of service",
      "Open order flagged",
    ]);
  });
  it("takes the open order and last outcome from a changed PM", () => {
    const row = pmRowOf(pmDetail({ needs_attention: true }, openOrder));
    assert.equal(row.open_work_order?.code, "WO-1130");
    assert.equal(row.last_outcome, null);
    assert.equal(pmRowView(row).open?.due_on, "2026-12-14");
  });
});

describe("failures", () => {
  it("tells a refusal, lost answer, access, sign-in and field apart", () => {
    assert.deepEqual(pmControlFailure({ error: "pm_work_order_open" }), {
      kind: "refused",
      refusal: "open_order",
    });
    assert.deepEqual(pmControlFailure({ error: "no_connection" }), {
      kind: "lost",
    });
    assert.deepEqual(pmControlFailure({ error: "server_error", status: 200 }), {
      kind: "lost",
    });
    assert.deepEqual(pmControlFailure({ error: "server_error", status: 504 }), {
      kind: "lost",
    });
    assert.deepEqual(pmControlFailure({ error: "server_error", status: 500 }), {
      kind: "failed",
    });
    assert.deepEqual(pmControlFailure({ error: "role_refused" }), {
      kind: "access",
      role: true,
    });
    assert.deepEqual(pmControlFailure({ error: "session_ended" }), {
      kind: "signed_out",
    });
    assert.deepEqual(
      pmControlFailure({
        error: "bad_request",
        field: "reason",
        problem: "too_long",
      }),
      { kind: "reason", problem: "too_long" },
    );
  });
  it("knows from a fresh copy whether the change took place", () => {
    const off = pmDetail(BY_PERSON);
    assert.equal(pmControlHappened("off", off), true);
    assert.equal(pmControlHappened("on", off), false);
    assert.equal(pmControlHappened("raise", off), false);
    assert.equal(pmControlHappened("raise", pmDetail({}, openOrder)), true);
  });
});

describe("sending a change", () => {
  function runner(
    sent: PmResult<PmDetail>,
    read: PmResult<PmDetail> = { ok: true, value: pmDetail() },
  ) {
    const calls: string[] = [];
    return {
      calls,
      run: (control: "off" | "on" | "raise") =>
        runPmControl(
          control,
          async () => {
            calls.push("send");
            return sent;
          },
          async () => {
            calls.push("read");
            return read;
          },
        ),
    };
  }
  const no = (error: string): PmResult<PmDetail> => ({
    ok: false,
    error: { error },
  });

  it("reads nothing more when the server answers", async () => {
    const value = pmDetail(BY_PERSON);
    const r = runner({ ok: true, value });
    assert.deepEqual(await r.run("off"), { kind: "done", detail: value });
    assert.deepEqual(r.calls, ["send"]);
  });
  it("says an imported PM's procedures wait for approval, and never sends twice", async () => {
    const off = pmDetail({ switched_off: true });
    const r = runner(no("pm_procedures_unapproved"), { ok: true, value: off });
    assert.deepEqual(await r.run("on"), {
      kind: "refused",
      refusal: "procedures_unapproved",
      now: off,
    });
  });
  it("reads the PM again after a refusal, with its open order", async () => {
    const now = pmDetail({}, openOrder);
    const r = runner(no("pm_work_order_open"), { ok: true, value: now });
    assert.deepEqual(await r.run("raise"), {
      kind: "refused",
      refusal: "open_order",
      now,
    });
    assert.deepEqual(r.calls, ["send", "read"]);
  });
  it("takes a lost answer as done only when the fresh copy shows it", async () => {
    const now = pmDetail(BY_PERSON);
    const done = runner(no("no_connection"), { ok: true, value: now });
    assert.deepEqual(await done.run("off"), { kind: "done", detail: now });
    const not = runner(no("no_connection"));
    assert.deepEqual(await not.run("off"), { kind: "lost", now: pmDetail() });
    assert.deepEqual(not.calls, ["send", "read"], "never sent twice");
  });
  it("says so when the fresh copy can't be read either", async () => {
    const r = runner(no("no_connection"), no("no_connection"));
    assert.deepEqual(await r.run("on"), { kind: "lost", now: null });
    const gone = runner(no("no_connection"), no("not_found"));
    assert.deepEqual(await gone.run("on"), { kind: "access", role: false });
  });
});

it("posts each change to its own path and reads the PM back", async () => {
  const sent: { path: string; method?: string; body: unknown }[] = [];
  const api = createPmsApi((async (path: string, init: RequestInit) => {
    sent.push({
      path,
      method: init.method,
      body: JSON.parse(String(init.body)),
    });
    return new Response(
      JSON.stringify({
        pm: pmBody(),
        version: { number: 2 },
        outcomes: [],
        open_work_order: orderBody,
      }),
      { status: 200 },
    );
  }) as typeof fetch);
  const answers = [
    await api.switchOff(SITE, PM_ID, "Seasonal shutdown"),
    await api.switchOn(SITE, PM_ID),
    await api.raise(SITE, PM_ID),
  ];
  const at = `/api/sites/${SITE}/pms/${PM_ID}`;
  assert.deepEqual(sent, [
    {
      path: `${at}/switch-off`,
      method: "POST",
      body: { reason: "Seasonal shutdown" },
    },
    { path: `${at}/switch-on`, method: "POST", body: {} },
    { path: `${at}/raise`, method: "POST", body: {} },
  ]);
  for (const answer of answers)
    assert.equal(answer.ok && answer.value.open?.code, "WO-1130");
});
