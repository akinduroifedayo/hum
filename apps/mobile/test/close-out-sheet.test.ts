import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it, mock } from "node:test";
import {
  type CloseOut,
  type CloseOutView,
  closeOutView,
  DEFAULT_CLOSE_OUT_RULES,
  defaultCloseOutSetting,
  emptyCloseOut,
  type Role,
  timeSheet,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import {
  DeviceStore,
  SyncEngine,
  type Transport,
  TransportError,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  addPart,
  closeOutGapsOf,
  closeOutLayoutOf,
  closeOutPanelOf,
  closeOutRoleOf,
  confirmForProblemOf,
  draftChanges,
  draftOf,
  gapSummaryOf,
  gapText,
  listIntroOf,
  listOptionsOf,
  partsTrailOf,
  pickRowOf,
  recordedLineOf,
  requiredCountOf,
  slideCompletes,
  slideProgressOf,
  slideSizeOf,
  stepPart,
  summaryRowsOf,
  timeRowsOf,
  toggleNoParts,
} from "../src/work-orders/close-out-model.ts";
import { closeOutCopy } from "../src/work-orders/copy.ts";
import {
  closeOutListsKnown,
  closeOutShown,
  completeWithCloseOut,
  lateCloseOutShown,
  logTime,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { assertNoBannedTerms } from "./glossary.ts";

// The close-out sheet and the record's close-out block (#162, boards P1 to
// P13). Sample: WO-1039 Corrective on AC-02 Air compressor at Dallas Plant
// 02 (D02); Marco Vélez closes it out, Dana Reyes leads, Sam Kim supervises.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const ROOM = "5a1e0000-0000-4000-8000-000000000002";
const ORDER = "5a1e0000-0000-4000-8000-000000001039";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const MARCO = "aa0c0000-0000-4000-8000-000000000002";
const SAM = "5a30000a-0000-4000-8000-000000000003";
const TZ = "America/Chicago";
const people = [
  { id: DANA, name: "Dana Reyes" },
  { id: MARCO, name: "Marco Vélez" },
  { id: SAM, name: "Sam Kim" },
];

const corrective = DEFAULT_CLOSE_OUT_RULES.corrective;
const preventive = DEFAULT_CLOSE_OUT_RULES.preventive;

const viewOf = (
  viewer: { id: string; roles: Role[] },
  input: Partial<Parameters<typeof closeOutView>[0]> = {},
): CloseOutView =>
  closeOutView({
    status: "in_progress",
    workType: "corrective",
    plan: { lead_id: DANA, assignee_ids: [MARCO], crew_id: null },
    crews: [],
    viewer,
    people,
    timePersonIds: [],
    setting: defaultCloseOutSetting,
    closeOut: null,
    workedMs: 0,
    ...input,
  });
const marco = { id: MARCO, roles: ["Technician"] as Role[] };

const filledCloseOut = (extra: Partial<CloseOut> = {}): CloseOut => ({
  ...emptyCloseOut(ORDER, SITE),
  problem: { key: "broken", text: "Worn or broken part" },
  cause: { key: "past_life", text: "Past service life" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "AF-220 filter element", quantity: 1 }],
  ...extra,
});

describe("the close-out sheet's fields (P1, P4, P7, P9)", () => {
  it("shows failure fields and Parts used for Corrective, checklist and note only for Preventive", () => {
    assert.deepEqual(closeOutLayoutOf(viewOf(marco)), {
      failure: true,
      parts: "required",
      checklist: false,
      note: false,
    });
    assert.deepEqual(
      closeOutLayoutOf(viewOf(marco, { workType: "preventive" })),
      { failure: false, parts: null, checklist: true, note: true },
    );
    assert.equal(
      closeOutLayoutOf(viewOf(marco, { workType: "improvement" })).note,
      true,
      "Improvement is like Preventive plus an optional note",
    );
  });

  it("counts the required picks filled, an Other without words never counting", () => {
    const draft = {
      ...draftOf(null),
      problem: { key: "broken", text: "Worn or broken part" },
      cause: { key: "other", text: "  " },
    };
    assert.deepEqual(requiredCountOf(draft, corrective), { filled: 1, of: 3 });
    assert.deepEqual(requiredCountOf(draftOf(null), preventive), {
      filled: 0,
      of: 0,
    });
  });

  it("labels a row Required until filled, Other once it has words, and kept as Other with no site lists", () => {
    assert.deepEqual(
      pickRowOf("cause", null, { required: true, typed: false }),
      {
        label: [
          { text: "Cause", strong: false },
          { text: "Required", strong: true },
        ],
        value: null,
        placeholder: "Choose from the site list",
      },
    );
    const other = pickRowOf(
      "cause",
      { key: "other", text: "Inlet filter element collapsed" },
      { required: true, typed: false },
    );
    assert.deepEqual(
      other.label.map((s) => s.text),
      ["Cause", "Other"],
    );
    assert.equal(other.value, "Inlet filter element collapsed");
    const typed = pickRowOf("problem", null, { required: true, typed: true });
    assert.deepEqual(
      typed.label.map((s) => s.text),
      ["Problem", "Required", "kept as Other"],
    );
    assert.equal(typed.placeholder, "Type what you found");
  });

  it("offers the site's live entries with Other last, and names the work types sharing the list", () => {
    const options = listOptionsOf(
      defaultCloseOutSetting,
      "corrective",
      "cause",
    );
    assert.deepEqual(
      options.map((o) => o.name),
      [
        "Past service life",
        "Wear",
        "Lubrication",
        "Contamination or dirt",
        "Misalignment",
        "Operator error",
        "Design or installation",
        "Cause unknown",
        "Other",
      ],
    );
    assert.equal(options.at(-1)?.hint, "Say it in your own words");
    assert.ok(options.length <= 9, "8 choices and Cause unknown");
    assert.equal(
      listIntroOf(defaultCloseOutSetting, "safety", "cause", "Dallas Plant 02"),
      "Dallas Plant 02’s list for Breakdown, Corrective and Safety work. An admin edits it in work settings.",
    );
  });

  it("finds the gaps in the order people see them, with the red summary and Go to the first (P4)", () => {
    const draft = {
      ...draftOf(null),
      problem: { key: "broken", text: "Worn or broken part" },
      remedy: { key: "replaced", text: "Replaced part" },
    };
    const gaps = closeOutGapsOf(draft, corrective, 60_000);
    assert.deepEqual(gaps, [
      { field: "cause", reason: "empty" },
      { field: "parts", reason: "empty" },
    ]);
    assert.deepEqual(gapSummaryOf(gaps, "corrective"), {
      title: "2 fields needed to complete",
      body: "Corrective work needs a cause and the parts used.",
      goTo: "Go to Cause",
      first: "cause",
    });
    assert.equal(
      gapText(gaps[0] ?? { field: "cause", reason: "empty" }),
      "Add a cause. Pick one, or choose Other and say it in your own words.",
    );
    assert.equal(
      gapSummaryOf([{ field: "time", reason: "empty" }], "corrective")?.title,
      "1 field needed to complete",
    );
  });

  it("counts No parts used as an answer, asks for Other's words, and needs logged time", () => {
    const draft = toggleNoParts({
      ...draftOf(null),
      problem: { key: "broken", text: "Worn or broken part" },
      cause: { key: "other", text: "" },
      remedy: { key: "replaced", text: "Replaced part" },
    });
    assert.deepEqual(draft.parts, []);
    assert.deepEqual(closeOutGapsOf(draft, corrective, 0), [
      { field: "cause", reason: "other_blank" },
      { field: "time", reason: "empty" },
    ]);
    assert.deepEqual(toggleNoParts(draft).parts, null);
    assert.deepEqual(closeOutGapsOf(draftOf(null), preventive, 60_000), []);
  });

  it("keeps a typed part as typed, merges the same name, and steps the 48pt quantity down to removal", () => {
    let draft = addPart(draftOf(null), "  AF-220 filter element ", true);
    assert.deepEqual(draft.parts, [
      { name: "AF-220 filter element", quantity: 1, typedBefore: true },
    ]);
    draft = addPart(draft, "AF-220 filter element", false);
    assert.equal(draft.parts?.[0]?.quantity, 2);
    assert.equal(addPart(draft, "   ", false), draft);
    draft = stepPart(stepPart(draft, 0, -1), 0, -1);
    assert.equal(
      draft.parts,
      null,
      "taking the last part off leaves it not given",
    );
    const layout = closeOutLayoutOf(viewOf(marco));
    assert.equal(partsTrailOf(draftOf(null), layout), "Required");
    assert.equal(
      partsTrailOf(addPart(draftOf(null), "Gasket", false), layout),
      "1 part",
    );
  });

  it("saves only what changed, and leaves an Other without words out of what it keeps", () => {
    const shown = filledCloseOut();
    const draft = { ...draftOf(shown), note: "  Filter housing cracked  " };
    assert.deepEqual(draftChanges(draft, shown), {
      note: "Filter housing cracked",
    });
    const blank = { ...draft, cause: { key: "other", text: "" } };
    assert.deepEqual(Object.keys(draftChanges(blank, shown)), [
      "cause",
      "note",
    ]);
    assert.deepEqual(Object.keys(draftChanges(blank, shown, true)), ["note"]);
    assert.deepEqual(draftChanges(draftOf(null), null), {});
  });

  it("reads time from the person's own timer and downtime as mono clock times", () => {
    const sheet = timeSheet(
      [
        {
          id: "t1",
          site_id: SITE,
          work_order_id: ORDER,
          person_id: MARCO,
          kind: "manual",
          started_at: "2026-12-10T14:00:00.000Z",
          ended_at: "2026-12-10T15:40:00.000Z",
          stop_reason: null,
          hold_id: null,
          made_offline: false,
          created_at: "2026-12-10T15:40:00.000Z",
        },
      ] as never,
      [],
      "2026-12-10T16:00:00.000Z",
    );
    assert.deepEqual(
      timeRowsOf(
        sheet,
        MARCO,
        {
          stopped_at: "2026-12-10T14:10:00.000Z",
          restarted_at: "2026-12-10T15:05:00.000Z",
        },
        TZ,
      ),
      { mine: "1 h 40 min", downtime: "08:10 → 09:05" },
    );
    assert.deepEqual(timeRowsOf(sheet, DANA, null, TZ), {
      mine: null,
      downtime: null,
    });
  });
});

describe("who edits and who confirms (P12)", () => {
  it("lets whoever may Complete edit, and a Planner, Supervisor, Manager or Admin who can't confirm for the lead", () => {
    assert.deepEqual(closeOutRoleOf(viewOf(marco)), {
      edit: true,
      confirmFor: null,
    });
    const outsider = { id: SAM, roles: ["Manager"] as Role[] };
    assert.deepEqual(closeOutRoleOf(viewOf(outsider)), {
      edit: false,
      confirmFor: { id: DANA, name: "Dana Reyes", first: "Dana" },
    });
    assert.deepEqual(
      closeOutRoleOf(viewOf({ id: SAM, roles: ["Technician"] })),
      { edit: false, confirmFor: null },
    );
    assert.deepEqual(closeOutRoleOf(viewOf(marco, { status: "closed" })), {
      edit: false,
      confirmFor: null,
    });
  });

  it("shows the waiting block with Confirm for to someone who can't edit, and Continue to its editor", () => {
    const base = {
      status: "in_progress" as const,
      closeOut: filledCloseOut(),
      rule: corrective,
      sync: "synced" as const,
      completedAt: null,
      late: false,
      timeZone: TZ,
    };
    const planner = { id: SAM, roles: ["Planner"] as Role[] };
    const waiting = closeOutPanelOf({
      ...base,
      role: closeOutRoleOf(viewOf(planner, { closeOut: filledCloseOut() })),
    });
    assert.equal(waiting.kind, "waiting");
    assert.equal(
      waiting.kind === "waiting" && waiting.confirmFor?.name,
      "Dana Reyes",
    );
    assert.deepEqual(
      closeOutPanelOf({ ...base, role: closeOutRoleOf(viewOf(marco)) }).kind,
      "draft",
    );
    assert.deepEqual(
      closeOutPanelOf({
        ...base,
        closeOut: null,
        role: closeOutRoleOf(viewOf(planner)),
      }),
      { kind: "none" },
    );
  });

  it("asks why with Other in words and records who confirmed for whom (#145-34)", () => {
    assert.equal(
      confirmForProblemOf(null, "", "Marco"),
      "Choose why Marco can’t confirm.",
    );
    assert.equal(
      confirmForProblemOf("other", " ", "Marco"),
      "Required with Other. Type why Marco can’t confirm.",
    );
    assert.equal(confirmForProblemOf("has_left", "", "Marco"), null);
    assert.equal(
      recordedLineOf("Sam Kim", "Marco Vélez", "other", " off sick today "),
      "Recorded as “Confirmed by Sam Kim for Marco Vélez · Other: off sick today” in Activity and the audit trail.",
    );
  });
});

describe("the record after Complete (P8, P13)", () => {
  it("shows Complete offline with Saved on device and the read-only close-out", () => {
    const panel = closeOutPanelOf({
      status: "complete",
      closeOut: filledCloseOut({
        confirmed_at: "2026-12-10T15:12:00.000Z",
      }),
      rule: corrective,
      role: { edit: true, confirmFor: null },
      sync: "saved_on_device",
      completedAt: "2026-12-10T15:12:00.000Z",
      late: false,
      timeZone: TZ,
    });
    assert.deepEqual(panel, {
      kind: "summary",
      rows: [
        { label: "Problem", value: "Worn or broken part" },
        { label: "Cause", value: "Past service life" },
        { label: "Remedy", value: "Replaced part" },
        { label: "Parts", value: "AF-220 filter element × 1" },
      ],
      saved: "Saved on device · 09:12",
      note: "Made offline. It uploads when the phone reconnects. A supervisor reviews and closes it after.",
      late: false,
    });
  });

  it("marks a confirm that reached Hum after Close as kept and in review, never the Conflict Inbox", () => {
    const panel = closeOutPanelOf({
      status: "closed",
      closeOut: filledCloseOut(),
      rule: corrective,
      role: { edit: false, confirmFor: null },
      sync: "synced",
      completedAt: null,
      late: true,
      timeZone: TZ,
    });
    assert.ok(panel.kind === "summary" && panel.late && panel.saved === null);
    assert.equal(
      `${closeOutCopy.lateTitle} · ${closeOutCopy.lateBody}`,
      "Confirmed after it was closed · Kept as recorded and sent to the supervisor review queue.",
    );
    assert.doesNotMatch(closeOutCopy.lateBody, /Conflict Inbox/);
  });

  it("reads No parts used and a note in the summary", () => {
    assert.deepEqual(
      summaryRowsOf(
        filledCloseOut({ parts_used: [], note: "Ran it 10 min" }),
      ).slice(-2),
      [
        { label: "Parts", value: "No parts used" },
        { label: "Note", value: "Ran it 10 min" },
      ],
    );
  });
});

describe("slide to complete (WCAG 2.5.7)", () => {
  it("completes past 82% of its travel and springs back short of it", () => {
    const size = slideSizeOf(false);
    assert.equal(size.height, 56);
    assert.equal(size.thumbHeight, 48);
    const width = 358;
    const travel = width - size.thumbWidth - 2 * size.inset;
    assert.equal(
      slideCompletes(slideProgressOf(travel * 0.81, width, size)),
      false,
    );
    assert.equal(
      slideCompletes(slideProgressOf(travel * 0.82, width, size)),
      true,
    );
    assert.equal(slideProgressOf(-40, width, size), 0);
    assert.equal(slideProgressOf(travel * 2, width, size), 1);
  });

  it("grows to 80pt at large text sizes (P11)", () => {
    assert.equal(slideSizeOf(true).height, 80);
  });
});

describe("close-out copy", () => {
  it("keeps banned words out", () => {
    const texts: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === "string") texts.push(value);
      else if (typeof value === "function")
        texts.push(String(value("Marco", "Marco Vélez", "Other")));
      else if (value && typeof value === "object")
        for (const v of Object.values(value)) walk(v);
    };
    walk(closeOutCopy);
    assertNoBannedTerms(texts);
  });
});

// The phone store: Complete from the sheet, with no signal.

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});

const DAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

const orderRow = (): SyncedRow =>
  row("work_order", {
    id: ORDER,
    site_id: SITE,
    code: "WO-1039",
    asset_id: null,
    location_id: ROOM,
    title: "Replace inlet filter",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "in_progress",
    status_since: at("08:00"),
    urgency: "normal",
    priority: 2,
    priority_overridden: false,
    target_from: at("07:00"),
    finish_by: "2026-12-16T07:00:00.000Z",
    created_by: DANA,
    created_at: at("07:00"),
    lead_id: DANA,
    assignee_ids: [MARCO],
    crew_id: null,
    scheduled_day: DAY,
    scheduled_shift_id: null,
    scheduled_start_time: null,
  });

function phone(
  extra: SyncedRow[] = [],
  pulled = true,
  isOffline?: () => boolean,
): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-closeout-sheet-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
    isOffline,
  );
  if (pulled)
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c1",
          more: false,
          rows: [orderRow(), ...extra],
        },
      ],
    });
  return store;
}

const WO = {
  id: ORDER,
  site_id: SITE,
  work_type: "corrective",
  status: "in_progress",
};
const ME = { id: MARCO, name: "Marco Vélez", role: "Technician" as const };
const holds = (store: DeviceStore) => workOrdersOf(store, SITE, ME, []).holds;
const now = () => new Date().toISOString();

const typed = {
  problem: { key: "broken", text: "Worn or broken part" },
  cause: { key: "past_life", text: "Past service life" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "AF-220 filter element", quantity: 1 }],
};

describe("Complete from the sheet on the phone, with no signal (#162)", () => {
  it("saves, confirms as the technician and queues Complete, in that order", () => {
    const store = phone();
    logTime(store, WO, MARCO, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:40"),
    });
    const done = completeWithCloseOut(
      store,
      WO,
      closeOutShown(store, WO.id),
      typed,
      holds(store),
      now(),
    );
    assert.deepEqual(done, { ok: true, id: ORDER });
    const queued = store
      .outbox()
      .filter((e) => e.change.table !== "work_order_time")
      .map((e) => [
        e.change.table,
        e.change.op,
        (e.change.fields as { kind?: string }).kind ?? null,
      ]);
    assert.deepEqual(queued, [
      ["work_order_closeout", "create", null],
      ["work_order_closeout", "command", "confirm"],
      ["work_order", "command", "complete"],
    ]);
    const order = workOrdersOf(store, SITE, ME, []).orders.find(
      (o) => o.id === ORDER,
    );
    assert.equal(order?.status, "complete");
    assert.equal(order?.sync, "saved_on_device");
  });

  it("marks the save, confirm and Complete made offline when the signal dropped after the sheet opened (#396)", async () => {
    // The phone still thinks it is online when Marco completes, so each
    // change is queued with made_offline false; the first upload try then
    // finds no connection.
    const store = phone([], true, () => false);
    logTime(store, WO, MARCO, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:40"),
    });
    const done = completeWithCloseOut(
      store,
      WO,
      closeOutShown(store, WO.id),
      typed,
      holds(store),
      now(),
    );
    assert.deepEqual(done, { ok: true, id: ORDER });
    const noConnection: Transport = {
      push: () => Promise.reject(new TransportError("push failed: offline")),
      pull: () => Promise.reject(new TransportError("pull failed: offline")),
    };
    assert.equal(await new SyncEngine(store, noConnection).push(), false);

    const sent: [string, string, boolean | undefined][] = [];
    const back: Transport = {
      async push({ changes }) {
        for (const c of changes)
          if (c.table !== "work_order_time")
            sent.push([c.table, c.op, c.made_offline]);
        return {
          receipts: changes.map((c) => ({
            change_id: c.change_id,
            outcome: "applied" as const,
            record_version: 1,
            field_versions: {},
            conflicts: [],
          })),
        };
      },
      pull: () => Promise.reject(new TransportError("not needed")),
    };
    assert.equal(await new SyncEngine(store, back).push(), true);
    assert.deepEqual(sent, [
      ["work_order_closeout", "create", true],
      ["work_order_closeout", "command", true],
      ["work_order", "command", true],
    ]);
  });

  it("keeps made_offline false for work done while Hum answered, when an earlier reply is lost (#396)", async () => {
    const store = phone([], true, () => false);
    logTime(store, WO, MARCO, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:40"),
    });
    let loseReply = () => {};
    const replyLost: Transport = {
      push: () =>
        new Promise((_, reject) => {
          loseReply = () => reject(new TransportError("reply lost"));
        }),
      pull: async () => ({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: "c2", more: false, rows: [] }],
      }),
    };
    const engine = new SyncEngine(store, replyLost);
    const pushing = engine.push();
    assert.ok(
      completeWithCloseOut(
        store,
        WO,
        closeOutShown(store, WO.id),
        typed,
        holds(store),
        now(),
      ).ok,
    );
    assert.equal(await engine.pull(), true);
    loseReply();
    assert.equal(await pushing, false);

    const sent: boolean[] = [];
    const back: Transport = {
      async push({ changes }) {
        for (const c of changes)
          if (c.table !== "work_order_time") sent.push(c.made_offline === true);
        return {
          receipts: changes.map((c) => ({
            change_id: c.change_id,
            outcome: "applied" as const,
            record_version: 1,
            field_versions: {},
            conflicts: [],
          })),
        };
      },
      pull: () => Promise.reject(new TransportError("not needed")),
    };
    assert.equal(await new SyncEngine(store, back).push(), true);
    assert.deepEqual(sent, [false, false, false]);
  });

  it("remembers across a restart that Hum answered after the close-out (#396)", async () => {
    let store = phone([], true, () => false);
    const file = path.join(dirs.at(-1) ?? "", "phone.sqlite");
    logTime(store, WO, MARCO, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:40"),
    });
    assert.ok(
      completeWithCloseOut(
        store,
        WO,
        closeOutShown(store, WO.id),
        typed,
        holds(store),
        now(),
      ).ok,
    );
    const pulls: Transport = {
      push: () => Promise.reject(new TransportError("not needed")),
      pull: async () => ({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: "c2", more: false, rows: [] }],
      }),
    };
    assert.equal(await new SyncEngine(store, pulls).pull(), true);
    store.close();
    store = DeviceStore.open(nodeSqliteDriver(file), () => false);
    const noConnection: Transport = {
      push: () => Promise.reject(new TransportError("push failed: offline")),
      pull: () => Promise.reject(new TransportError("pull failed: offline")),
    };
    assert.equal(await new SyncEngine(store, noConnection).push(), false);

    const sent: [string, boolean][] = [];
    const back: Transport = {
      async push({ changes }) {
        for (const c of changes) sent.push([c.table, c.made_offline === true]);
        return {
          receipts: changes.map((c) => ({
            change_id: c.change_id,
            outcome: "applied" as const,
            record_version: 1,
            field_versions: {},
            conflicts: [],
          })),
        };
      },
      pull: () => Promise.reject(new TransportError("not needed")),
    };
    assert.equal(await new SyncEngine(store, back).push(), true);
    // The first try's own changes keep the first-try rule; the ones held
    // behind it were made before Hum answered.
    assert.deepEqual(
      sent.filter(([table]) => table !== "work_order_time").slice(1),
      [
        ["work_order_closeout", false],
        ["work_order", false],
      ],
    );
    store.close();
  });

  it("orders Hum's answer by the outbox, not the clock, when the phone's clock steps back (#396)", async () => {
    const start = Date.now();
    mock.timers.enable({ apis: ["Date"], now: start });
    try {
      const store = phone([], true, () => false);
      logTime(store, WO, MARCO, {
        kind: "manual",
        started_at: at("08:00"),
        ended_at: at("09:40"),
      });
      assert.ok(
        completeWithCloseOut(
          store,
          WO,
          closeOutShown(store, WO.id),
          typed,
          holds(store),
          now(),
        ).ok,
      );
      mock.timers.setTime(start - 60_000);
      const pulls: Transport = {
        push: () => Promise.reject(new TransportError("push failed: offline")),
        pull: async () => ({
          sites: [SITE],
          pages: [{ site_id: SITE, cursor: "c2", more: false, rows: [] }],
        }),
      };
      const engine = new SyncEngine(store, pulls);
      assert.equal(await engine.pull(), true);
      assert.equal(await engine.push(), false);

      const sent: [string, boolean][] = [];
      const back: Transport = {
        async push({ changes }) {
          for (const c of changes)
            sent.push([c.table, c.made_offline === true]);
          return {
            receipts: changes.map((c) => ({
              change_id: c.change_id,
              outcome: "applied" as const,
              record_version: 1,
              field_versions: {},
              conflicts: [],
            })),
          };
        },
        pull: () => Promise.reject(new TransportError("not needed")),
      };
      assert.equal(await new SyncEngine(store, back).push(), true);
      assert.deepEqual(
        sent.filter(([table]) => table !== "work_order_time").slice(1),
        [
          ["work_order_closeout", false],
          ["work_order", false],
        ],
      );
    } finally {
      mock.timers.reset();
    }
  });

  it("marks nothing held offline on a store from a build that kept no answer mark (#396)", async () => {
    let store = phone([], true, () => false);
    const file = path.join(dirs.at(-1) ?? "", "phone.sqlite");
    logTime(store, WO, MARCO, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:40"),
    });
    assert.ok(
      completeWithCloseOut(
        store,
        WO,
        closeOutShown(store, WO.id),
        typed,
        holds(store),
        now(),
      ).ok,
    );
    store.close();
    // An earlier build pulled the site but kept no mark of Hum's answers.
    const raw = new DatabaseSync(file);
    raw.exec("DELETE FROM sync_meta WHERE key <> 'access'");
    raw.close();
    store = DeviceStore.open(nodeSqliteDriver(file), () => false);
    const noConnection: Transport = {
      push: () => Promise.reject(new TransportError("push failed: offline")),
      pull: () => Promise.reject(new TransportError("pull failed: offline")),
    };
    assert.equal(await new SyncEngine(store, noConnection).push(), false);

    const sent: [string, boolean][] = [];
    const back: Transport = {
      async push({ changes }) {
        for (const c of changes) sent.push([c.table, c.made_offline === true]);
        return {
          receipts: changes.map((c) => ({
            change_id: c.change_id,
            outcome: "applied" as const,
            record_version: 1,
            field_versions: {},
            conflicts: [],
          })),
        };
      },
      pull: () => Promise.reject(new TransportError("not needed")),
    };
    assert.equal(await new SyncEngine(store, back).push(), true);
    assert.deepEqual(
      sent.filter(([table]) => table !== "work_order_time").slice(1),
      [
        ["work_order_closeout", false],
        ["work_order", false],
      ],
    );
    store.close();
  });

  it("keeps made_offline false when the first upload try reaches Hum", async () => {
    const store = phone([], true, () => false);
    logTime(store, WO, MARCO, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:40"),
    });
    assert.ok(
      completeWithCloseOut(
        store,
        WO,
        closeOutShown(store, WO.id),
        typed,
        holds(store),
        now(),
      ).ok,
    );
    const sent: boolean[] = [];
    const online: Transport = {
      async push({ changes }) {
        for (const c of changes)
          if (c.table !== "work_order_time") sent.push(c.made_offline === true);
        return {
          receipts: changes.map((c) => ({
            change_id: c.change_id,
            outcome: "applied" as const,
            record_version: 1,
            field_versions: {},
            conflicts: [],
          })),
        };
      },
      pull: () => Promise.reject(new TransportError("not needed")),
    };
    assert.equal(await new SyncEngine(store, online).push(), true);
    assert.deepEqual(sent, [false, false, false]);
  });

  it("keeps what was typed and queues neither confirm nor Complete while a field is missing", () => {
    const store = phone();
    const result = completeWithCloseOut(
      store,
      WO,
      closeOutShown(store, WO.id),
      { problem: typed.problem },
      holds(store),
      now(),
    );
    assert.equal(result.ok, false);
    assert.deepEqual("closeout" in result && result.closeout.missing, [
      "cause",
      "remedy",
      "time",
      "parts",
    ]);
    assert.deepEqual(closeOutShown(store, ORDER)?.problem, typed.problem);
    assert.deepEqual(
      store.outbox().map((e) => e.change.op),
      ["create"],
    );
  });

  it("knows the site's lists once the site is pulled, and not before (P6, P7)", () => {
    assert.equal(closeOutListsKnown(phone(), SITE), true);
    assert.equal(closeOutListsKnown(phone([], false), SITE), false);
  });

  it("sees a late confirm after Close in review", () => {
    const store = phone([
      row("work_order_closeout", {
        id: ORDER,
        site_id: SITE,
        ...typed,
        note: null,
      }),
      row("sync_conflict", {
        id: "c0f1c700-0000-4000-8000-000000000001",
        site_id: SITE,
        route: "review_queue",
        status: "open",
        table_name: "work_order_closeout",
        record_id: ORDER,
      }),
    ]);
    assert.equal(lateCloseOutShown(store, ORDER), true);
    assert.equal(lateCloseOutShown(phone(), ORDER), false);
  });
});
