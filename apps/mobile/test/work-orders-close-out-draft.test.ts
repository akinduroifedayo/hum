import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { DEFAULT_CLOSE_OUT_RULES, DEFAULT_PICK_LISTS } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  closeOutDraftShown,
  closeOutShown,
  closeOutStateOf,
  completeWithCloseOut,
  confirmCloseOut,
  confirmCloseOutDraft,
  dismissCloseOutDraft,
  logTime,
  moveWithCloseOut,
  saveCloseOut,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { jobOn } from "./close-out-race-1725.ts";
import { hiddenBecause, messageCards } from "./shell-over-job-1725.ts";

// Close-out from a photo and a spoken note on the phone (#165; WO rules 10,
// 11). Offline with AI on, Dana records the note and marks Complete with
// no fields typed; Hum drafts after sync and she confirms from the phone.
// Sample: WO-1048 Pneumatic gripper air leak at manifold, Case Packer CP-04.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const ORDER = "5a1e0000-0000-4000-8000-000000001048";
const NOTE = "5a1e0000-0000-4000-8000-0000000000a1";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const MARCO = "aa0c0000-0000-4000-8000-000000000002";
const ME = { id: DANA, name: "Dana Reyes", role: "Technician" as const };

const PROPOSAL = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "wear", text: "Wear" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
  version = 1,
): SyncedRow => ({
  table,
  row: { version, field_versions: {}, deleted_at: null, ...data },
});

const DAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

const order = row("work_order", {
  id: ORDER,
  site_id: SITE,
  code: "WO-1048",
  asset_id: null,
  location_id: LINE,
  title: "Pneumatic gripper air leak at manifold",
  work_type: "breakdown",
  sub_type_id: null,
  description: null,
  estimated_hours: 1,
  status: "in_progress",
  status_since: at("08:00"),
  urgency: "high",
  priority: 1,
  priority_overridden: false,
  target_from: at("07:00"),
  finish_by: "2026-12-16T07:00:00.000Z",
  created_by: MARCO,
  created_at: at("07:00"),
  lead_id: DANA,
  assignee_ids: [MARCO],
  crew_id: null,
  scheduled_day: DAY,
  scheduled_shift_id: null,
  scheduled_start_time: null,
});

const draft = (state: string, version = 2): SyncedRow =>
  row(
    "closeout_draft",
    {
      id: ORDER,
      site_id: SITE,
      state,
      source_media_id: NOTE,
      source_digest: "ab".repeat(32),
      language: "en",
      transcript: state === "ready" ? "La pinza perdía aire." : null,
      spoken_language: state === "ready" ? "es" : null,
      proposal: state === "ready" ? PROPOSAL : null,
      failed_reason: null,
      attempts: 1,
      decided_by: null,
      decided_by_name: null,
      decided_at: null,
      confirmed_at: null,
      updated_at: at("11:30"),
    },
    version,
  );

/** A phone that pulled the work order; `drafting` is what that pull said about the site (undefined: an older Hum said nothing). */
function phone(
  drafting: string[] | undefined,
  extra: SyncedRow[] = [],
  timed = true,
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-draft-"));
  dirs.push(dir);
  const store = DeviceStore.open(nodeSqliteDriver(path.join(dir, "p.sqlite")));
  store.applyPull({
    sites: [SITE],
    pages: [
      { site_id: SITE, cursor: "c1", more: false, rows: [order, ...extra] },
    ],
    ...(drafting ? { close_out_drafting: drafting } : {}),
  });
  if (timed)
    logTime(store, WO, DANA, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:00"),
    });
  return store;
}

/** Dana's 0:42 note, queued with no signal. */
function recordNote(store: DeviceStore) {
  store.create(
    "media",
    SITE,
    {
      work_order_id: ORDER,
      kind: "recording",
      mime_type: "audio/mp4",
      byte_size: 340_000,
      part_size: 1024 * 1024,
      part_count: 1,
      duration_ms: 42_000,
      digest: "ab".repeat(32),
    },
    undefined,
    NOTE,
  );
}

const WO = { id: ORDER, site_id: SITE, work_type: "breakdown" };
const holds = (store: DeviceStore) => workOrdersOf(store, SITE, ME, []).holds;
const now = () => new Date().toISOString();
const state = (store: DeviceStore) =>
  closeOutStateOf(store, WO, holds(store), now());
const complete = { kind: "complete", from: "in_progress" } as const;
const close = { kind: "close", from: "complete" } as const;

describe("close-out from a note on the phone (#165)", () => {
  it("lets Complete go with no typed fields once a note is queued at a site that drafts, and holds Close", () => {
    const store = phone([SITE]);
    assert.equal(state(store).complete.ready, false, "no note yet");
    recordNote(store);
    const s = state(store);
    assert.equal(s.draftPending, true);
    assert.deepEqual(s.complete, {
      missing: [],
      unconfirmed: false,
      ready: true,
      humDecides: false,
    });
    assert.equal(s.ready, false);
    assert.deepEqual(
      moveWithCloseOut(store, WO, complete, holds(store), now()),
      {
        ok: true,
        id: ORDER,
      },
    );
    const closing = moveWithCloseOut(store, WO, close, holds(store), now());
    assert.equal(closing.ok, false);
  });

  it("holds Complete for the typed fields at a site that doesn't draft", () => {
    const store = phone([]);
    recordNote(store);
    assert.equal(state(store).draftPending, false);
    assert.equal(
      moveWithCloseOut(store, WO, complete, holds(store), now()).ok,
      false,
    );
  });

  it("lets Complete go and says Hum decides when the phone was never told", () => {
    const store = phone(undefined);
    recordNote(store);
    const s = state(store);
    assert.equal(s.draftPending, null);
    assert.equal(s.complete.ready, true);
    assert.equal(s.complete.humDecides, true);
  });

  it("completes from the sheet with no confirm queued while the draft is on its way", () => {
    const store = phone([SITE]);
    recordNote(store);
    const done = completeWithCloseOut(
      store,
      { ...WO, status: "in_progress" },
      closeOutShown(store, WO.id),
      {},
      holds(store),
      now(),
    );
    assert.deepEqual(done, { ok: true, id: ORDER });
    assert.deepEqual(
      store
        .outbox()
        .filter((e) => e.change.op === "command")
        .map((e) => [e.change.table, e.change.fields.kind]),
      [["work_order", "complete"]],
    );
  });

  it("confirms Hum's draft offline: offered fields fill, a typed cause stays, and Close is free", () => {
    const store = phone([SITE], [draft("ready")]);
    recordNote(store);
    const typed = { key: "other", text: "Hose rubbed on the guard" };
    assert.equal(saveCloseOut(store, WO, { cause: typed }).ok, true);
    const confirmed = confirmCloseOutDraft(store, WO, { follow_up: null });
    assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
    const command = store
      .outbox()
      .find((e) => e.change.fields.kind === "confirm_draft");
    assert.deepEqual(command?.change.fields.proposal, PROPOSAL);
    assert.deepEqual(
      (command?.change.fields.seen as { cause: unknown } | undefined)?.cause,
      typed,
    );
    const shown = closeOutShown(store, ORDER);
    assert.deepEqual(shown?.cause, typed);
    assert.deepEqual(shown?.problem, PROPOSAL.problem);
    assert.deepEqual(shown?.parts_used, PROPOSAL.parts_used);
    assert.ok(shown?.confirmed_at);
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "confirmed");
    assert.equal(state(store).ready, true);
  });

  it("sends explicit omissions for a proposal field and follow-up when confirming for Dana", () => {
    const store = phone([SITE], [draft("ready")]);
    recordNote(store);
    const result = confirmCloseOutDraft(
      store,
      WO,
      { problem: null, follow_up: null },
      { for: DANA, reason: "other", note: "Out sick" },
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    const command = store
      .outbox()
      .find((entry) => entry.change.fields.kind === "confirm_draft_for");
    assert.deepEqual(command?.change.fields.edits, {
      problem: null,
      follow_up: null,
    });
    assert.equal(command?.change.fields.for, DANA);
    assert.equal(closeOutShown(store, ORDER)?.problem, null);
    assert.deepEqual(closeOutShown(store, ORDER)?.cause, PROPOSAL.cause);
  });

  it("keeps the typed close-out and queues neither decision if a replacement arrives before the tap", () => {
    const store = phone([SITE], [draft("ready")]);
    const displayed = closeOutDraftShown(store, ORDER);
    assert.ok(displayed);
    const cause = { key: "other", text: "Typed seal wear" };
    assert.equal(saveCloseOut(store, WO, { cause }).ok, true);
    const change = draft("ready", 3);
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [
            {
              ...change,
              row: {
                ...change.row,
                proposal: {
                  ...PROPOSAL,
                  follow_up: { title: "Check the spare manifold" },
                },
              },
            },
          ],
        },
      ],
      close_out_drafting: [SITE],
    });
    assert.equal(
      closeOutDraftShown(store, ORDER)?.proposal?.follow_up?.title,
      "Check the spare manifold",
    );
    const denied = { ok: false, problem: "draft_changed" };
    assert.deepEqual(
      confirmCloseOutDraft(store, WO, {}, undefined, displayed),
      denied,
    );
    assert.deepEqual(dismissCloseOutDraft(store, ORDER, displayed), denied);
    assert.deepEqual(closeOutShown(store, ORDER)?.cause, cause);
    assert.equal(
      store
        .outbox()
        .some((entry) =>
          ["confirm_draft", "dismiss_draft"].includes(
            String(entry.change.fields.kind),
          ),
        ),
      false,
    );
  });

  it("confirms Hum's draft beside the close-out that was read, not one a sync put there since", async () => {
    const closeOut = (note: string, version: number) =>
      row("work_order_closeout", { id: ORDER, site_id: SITE, note }, version);
    const store = phone(
      [SITE],
      [draft("ready"), closeOut("Hose leaks at the clamp.", 1)],
    );
    const job = await jobOn({ store }, ORDER, {
      site: { id: SITE, code: "DAL2", name: "Dallas Plant 02" },
      person: { id: DANA, name: "Dana Reyes" },
      people: [{ id: DANA, name: "Dana Reyes" }],
      roles: ["Technician"],
    });
    await job.press("Continue");
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [closeOut("Marco: hose was cut.", 2)],
        },
      ],
      close_out_drafting: [SITE],
    });
    const sent = () =>
      store.outbox().filter((e) => e.change.table === "work_order_closeout");
    await job.refresh();
    await job.press("Confirm all");
    assert.deepEqual(sent(), []);
    assert.ok(job.says().some((said) => said.includes("since you opened it")));
    await job.press("Confirm all");
    assert.deepEqual(sent(), [], "a second press is not a second reading");
    await job.press("Cancel");
    await job.press("Continue");
    await job.press("Confirm all");
    const [confirm] = sent();
    assert.equal(confirm?.change.fields.kind, "confirm_draft");
    assert.equal(
      (confirm?.change.fields.seen as { note?: string } | undefined)?.note,
      "Marco: hose was cut.",
    );
  });

  it("refuses an edit on a field Hum didn't offer, and confirms nothing before Hum has drafted", () => {
    const store = phone([SITE], [draft("drafting")]);
    assert.deepEqual(confirmCloseOutDraft(store, WO, {}), {
      ok: false,
      problem: "not_ready",
    });
    const ready = phone([SITE], [draft("ready")]);
    saveCloseOut(ready, WO, { cause: { key: "wear", text: "Wear" } });
    assert.deepEqual(
      confirmCloseOutDraft(ready, WO, {
        cause: { key: "lubrication", text: "" },
      }),
      { ok: false, field: "cause", problem: "not_offered" },
    );
  });

  it("dismisses the draft offline: Complete waits for the typed fields again", () => {
    const store = phone([SITE], [draft("failed")]);
    recordNote(store);
    assert.equal(state(store).complete.ready, true);
    assert.equal(dismissCloseOutDraft(store, ORDER).ok, true);
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "dismissed");
    assert.equal(state(store).draftPending, false);
    assert.equal(state(store).complete.ready, false);
  });

  // A site where Breakdown requires only time worked: the draft alone holds Close.
  const timeOnly = row("site_closeout_setting", {
    id: "5a1e0000-0000-4000-8000-0000000000c5",
    site_id: SITE,
    rules: {
      ...DEFAULT_CLOSE_OUT_RULES,
      breakdown: { required: ["time"], close_automatically: false },
    } as unknown as Json,
    lists: DEFAULT_PICK_LISTS as unknown as Json,
  });

  it("holds Close while the pulled draft is drafting or ready, whatever the work type requires", () => {
    for (const open of ["drafting", "ready"]) {
      const store = phone([SITE], [timeOnly, draft(open)]);
      recordNote(store);
      const s = state(store);
      assert.deepEqual(s.missing, [], open);
      assert.equal(s.draftOpen, true, open);
      assert.equal(s.unconfirmed, true, open);
      assert.equal(s.ready, false, open);
      assert.equal(s.complete.ready, true, open);
      const closing = moveWithCloseOut(store, WO, close, holds(store), now());
      assert.equal(closing.ok, false, open);
    }
  });

  it("frees Close once the draft is confirmed, dismissed (queued or pulled) or failed", () => {
    const confirmed = phone([SITE], [timeOnly, draft("ready")]);
    recordNote(confirmed);
    assert.equal(confirmCloseOutDraft(confirmed, WO, {}).ok, true);
    assert.equal(state(confirmed).ready, true, "confirm queued");

    const dismissed = phone([SITE], [timeOnly, draft("ready")]);
    recordNote(dismissed);
    assert.equal(dismissCloseOutDraft(dismissed, ORDER).ok, true);
    assert.equal(state(dismissed).ready, true, "dismiss queued");

    for (const settled of ["failed", "dismissed", "confirmed"]) {
      const store = phone([SITE], [timeOnly, draft(settled)]);
      recordNote(store);
      const s = state(store);
      assert.equal(s.draftOpen, false, settled);
      assert.equal(s.ready, true, settled);
    }
  });

  /** The pages of a download started again, each in its own pull. */
  const page = (
    store: DeviceStore,
    drafting: string[],
    cursor: string,
    more: boolean,
    rows: SyncedRow[] = [],
  ) =>
    store.applyPull({
      sites: [SITE],
      pages: [{ site_id: SITE, cursor, more, rows }],
      close_out_drafting: drafting,
    });
  /** The same phone, closed and opened again. */
  const reopened = (store: DeviceStore) => {
    store.close();
    return DeviceStore.open(
      nodeSqliteDriver(path.join(dirs.at(-1) as string, "p.sqlite")),
    );
  };
  const offersNothing = (store: DeviceStore, when: string) => {
    assert.equal(closeOutDraftShown(store, ORDER), null, when);
    const sent = store.outbox().length;
    assert.equal(confirmCloseOutDraft(store, WO, {}).ok, false, when);
    assert.equal(dismissCloseOutDraft(store, ORDER).ok, false, when);
    assert.equal(store.outbox().length, sent, when);
  };

  it("never offers an old draft while the site downloads again, through an interruption and a restart", () => {
    let store = phone([SITE], [timeOnly, draft("ready")]);
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
    // AI goes off, and the download that drops the draft stops after a page.
    store.startRedownload(SITE);
    offersNothing(store, "before its first page");
    page(store, [], "d1", true, [timeOnly]);
    offersNothing(store, "off, first page");
    // Meanwhile the work is closed by hand and AI comes back on.
    store.startRedownload(SITE);
    offersNothing(store, "on again, before its first page");
    page(store, [SITE], "e1", true, [timeOnly]);
    offersNothing(store, "on again, first page");
    store = reopened(store);
    offersNothing(store, "after a restart between pages");
    page(store, [SITE], "e2", true);
    offersNothing(store, "resumed");
    page(store, [SITE], "e3", false, [order]);
    offersNothing(store, "the whole copy is in, without it");
    store.close();
  });

  it("offers a draft that is still waiting again once the whole copy is in", () => {
    const store = phone([SITE], [timeOnly, draft("ready")]);
    store.startRedownload(SITE);
    page(store, [SITE], "d1", true, [order, draft("ready")]);
    offersNothing(store, "its row has come, but not the whole copy");
    page(store, [SITE], "d2", false, [timeOnly]);
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
    assert.equal(confirmCloseOutDraft(store, WO, {}).ok, true);
  });

  it("keeps what was queued, in order, and what was decided, while the site downloads again", () => {
    const queue = (store: DeviceStore) =>
      store.outbox().map(({ change }) => change);
    const byHand = phone([], [timeOnly, draft("ready")]);
    const cause = { key: "other", text: "Perished seal" };
    assert.equal(saveCloseOut(byHand, WO, { cause }).ok, true);
    assert.equal(
      confirmCloseOut(byHand, ORDER, closeOutShown(byHand, ORDER)).ok,
      true,
    );
    for (const move of [complete, close])
      assert.equal(
        moveWithCloseOut(byHand, WO, move, holds(byHand), now()).ok,
        true,
      );
    const queued = queue(byHand);
    const typed = closeOutShown(byHand, ORDER);
    assert.deepEqual(typed?.cause, cause);
    byHand.startRedownload(SITE);
    page(byHand, [SITE], "d1", true, [timeOnly]);
    assert.deepEqual(queue(byHand), queued);
    assert.deepEqual(closeOutShown(byHand, ORDER), typed);
    page(byHand, [SITE], "d2", false, [order]);
    assert.deepEqual(queue(byHand), queued);
    assert.deepEqual(closeOutShown(byHand, ORDER)?.cause, cause);

    // A confirm already queued is the person's, and Hum's to judge.
    const confirmed = phone([SITE], [timeOnly, draft("ready")]);
    assert.equal(confirmCloseOutDraft(confirmed, WO, {}).ok, true);
    const sent = queue(confirmed);
    confirmed.startRedownload(SITE);
    page(confirmed, [SITE], "d1", true);
    assert.deepEqual(queue(confirmed), sent);
    assert.equal(closeOutDraftShown(confirmed, ORDER)?.state, "confirmed");
    assert.deepEqual(closeOutShown(confirmed, ORDER)?.cause, PROPOSAL.cause);

    for (const decided of ["confirmed", "dismissed", "failed"]) {
      const store = phone([SITE], [draft(decided)]);
      store.startRedownload(SITE);
      assert.equal(closeOutDraftShown(store, ORDER)?.state, decided);
    }
  });

  it("hides an open draft once a pull says AI is off, closes by hand offline, and offers it again after", () => {
    for (const open of ["drafting", "ready"]) {
      const store = phone([], [timeOnly, draft(open)]);
      recordNote(store);
      assert.equal(closeOutDraftShown(store, ORDER), null, open);
      assert.deepEqual(
        [
          confirmCloseOutDraft(store, WO, {}),
          dismissCloseOutDraft(store, ORDER),
        ],
        [
          { ok: false, problem: "no_draft" },
          { ok: false, problem: "no_draft" },
        ],
      );
      const s = state(store);
      assert.deepEqual(
        [s.draftOpen, s.draftPending, s.ready],
        [false, false, true],
        open,
      );
      const byHand = { key: "other", text: "Perished seal" };
      assert.equal(saveCloseOut(store, WO, { cause: byHand }).ok, true);
      assert.equal(
        confirmCloseOut(store, ORDER, closeOutShown(store, ORDER)).ok,
        true,
      );
      assert.deepEqual(closeOutShown(store, ORDER)?.cause, byHand);
      assert.equal(closeOutShown(store, ORDER)?.problem, null);
      const closing = moveWithCloseOut(store, WO, close, holds(store), now());
      assert.equal(closing.ok, true, JSON.stringify(closing));

      store.applyPull({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: "c2", more: false, rows: [] }],
        close_out_drafting: [SITE],
      });
      assert.equal(closeOutDraftShown(store, ORDER)?.state, open);
    }
    for (const decided of ["confirmed", "dismissed"])
      assert.equal(
        closeOutDraftShown(phone([], [draft(decided)]), ORDER)?.state,
        decided,
        "what was decided stays readable",
      );
    // An older Hum says nothing of AI: the draft holds Close as before.
    assert.equal(
      state(phone(undefined, [timeOnly, draft("ready")])).draftOpen,
      true,
    );
  });
});

/** Hum's draft and the close-out beside it, on the page of a completed job. */
describe("deciding Hum's draft on the work order page (#1725)", () => {
  const OTHER = "5a1e0000-0000-4000-8000-000000001049";
  const note = (text: string, version: number, id = ORDER) =>
    row("work_order_closeout", { id, site_id: SITE, note: text }, version);
  const completed = (id = ORDER, code = "WO-1048"): SyncedRow => ({
    ...order,
    row: { ...order.row, id, code, status: "complete", version: 2 },
  });
  const redrafted = (title: string, version: number): SyncedRow => {
    const { row: ready, table } = draft("ready", version);
    return {
      table,
      row: { ...ready, proposal: { ...PROPOSAL, follow_up: { title } } },
    };
  };
  const CLOSE_OUT = /^The close-out changed since you opened it/;
  const DRAFT = /^Hum’s voice proposal changed/;
  const DANA_R = { id: DANA, name: "Dana Reyes" };
  const MARCO_V = { id: MARCO, name: "Marco Velez" };

  async function open(
    by: "Dana" | "an Admin" | "a Requester" = "Dana",
    drafted = true,
    platform: "ios" | "android" = "ios",
    may?: (action: string) => boolean,
    /** Whether Dana logged time on it, which keeps them on the job. */
    timed = true,
    /** Opened from Work, in the shipped shell. */
    shell = false,
  ) {
    const store = phone(
      [SITE],
      [
        completed(),
        note("Hose leaks at the clamp.", 1),
        ...(drafted ? [draft("ready")] : []),
      ],
      timed,
    );
    const job = await jobOn(
      { store },
      ORDER,
      {
        site: { id: SITE, code: "DAL2", name: "Dallas Plant 02" },
        person: by === "Dana" ? DANA_R : { id: OTHER, name: "Ana Admin" },
        people: [DANA_R, MARCO_V],
        roles: [
          by === "Dana"
            ? "Technician"
            : by === "an Admin"
              ? "Admin"
              : "Requester",
        ],
        speaker: DANA,
        ...(may ? { may } : {}),
        ...(shell ? { shell } : {}),
      },
      platform,
    );
    let pulls = 1;
    /** Hum's rows land; the page hasn't drawn them yet. */
    const landed = (...rows: SyncedRow[]) => {
      pulls += 1;
      store.applyPull({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: `c${pulls}`, more: false, rows }],
        close_out_drafting: [SITE],
      });
    };
    /** Hum's rows land and the page draws them by itself. */
    const synced = async (...rows: SyncedRow[]) => {
      landed(...rows);
      await job.refresh();
    };
    const sent = () =>
      store
        .outbox()
        .filter((e) => e.change.table === "work_order_closeout")
        .map(({ change }) => change);
    /** Pressed again and again, it writes nothing and says why each time. */
    const refused = async (press: string, why: RegExp) => {
      const queue = store.outbox();
      const had = [
        closeOutShown(store, ORDER),
        closeOutDraftShown(store, ORDER),
      ];
      for (let i = 0; i < 3; i += 1) {
        await job.press(press);
        await job.refresh();
        assert.deepEqual(store.outbox(), queue);
        assert.deepEqual(
          [closeOutShown(store, ORDER), closeOutDraftShown(store, ORDER)],
          had,
        );
        const told = job.told();
        assert.equal(told.length, 1, told.join(" | "));
        assert.match(told[0] ?? "", why);
      }
    };
    /** Close out opens over the page with all of it, and is left again. */
    const review = async () => {
      await job.press("Review close-out");
      await job.pressOnTop("Cancel");
    };
    const seen = () =>
      (sent().at(-1)?.fields.seen as { note?: string } | undefined)?.note;
    return { store, job, landed, synced, sent, refused, review, seen };
  }
  const says = (job: Awaited<ReturnType<typeof jobOn>>, why: RegExp) =>
    job.says().some((said) => new RegExp(why.source.slice(1)).test(said));

  it("takes no redraw or warning as reading: only opening Close out lets the new note be confirmed", async () => {
    const { store, job, synced, sent, refused, review, seen } = await open();
    await synced(note("Marco: hose was cut.", 2));
    await refused("Confirm all", CLOSE_OUT);
    await synced(note("Marco: hose and clamp replaced.", 3));
    await refused("Confirm all", CLOSE_OUT);
    await review();
    // Read, then changed once more.
    await synced(note("Marco: hose and clamp replaced twice.", 4));
    await refused("Confirm all", CLOSE_OUT);
    await review();
    await job.press("Confirm all");
    assert.deepEqual(job.told(), []);
    assert.deepEqual(
      sent().map((c) => c.fields.kind),
      ["confirm_draft"],
    );
    assert.equal(seen(), "Marco: hose and clamp replaced twice.");
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "confirmed");
  });

  it("holds inside Close out too, until it is opened again, and keeps what was typed", async () => {
    const { store, job, synced, sent, seen } = await open();
    await job.press("Review close-out");
    await job.pressOnTop("No parts used");
    await synced(note("Marco: hose was cut.", 2));
    for (let i = 0; i < 3; i += 1) {
      await job.pressOnTop("Confirm all");
      await job.refresh();
      assert.deepEqual(sent(), []);
      assert.ok(says(job, CLOSE_OUT), job.says().join(" | "));
    }
    assert.equal(closeOutShown(store, ORDER)?.confirmed_at, null);
    await job.pressOnTop("Cancel");
    assert.deepEqual(
      sent().map((c) => c.fields),
      [{ parts_used: [] }],
    );
    await job.press("Review close-out");
    await job.pressOnTop("Confirm all");
    assert.equal(sent().at(-1)?.fields.kind, "confirm_draft");
    assert.equal(seen(), "Marco: hose was cut.");
    assert.deepEqual(closeOutShown(store, ORDER)?.parts_used, []);
  });

  it("keeps what they changed in Hum's draft while they leave Close out and open it again", async () => {
    for (const from of ["page", "Close out"]) {
      const { job, synced, sent } = await open();
      if (from === "Close out") await job.press("Review close-out");
      await job.pressOnTop("Follow-up. New work order");
      await job.pressOnTop("Leave out");
      await synced(note("Marco: hose was cut.", 2));
      await job.pressOnTop("Confirm all");
      assert.deepEqual(sent(), []);
      if (from === "Close out") await job.pressOnTop("Cancel");
      await job.press("Review close-out");
      await job.pressOnTop("Confirm all");
      assert.deepEqual(sent()[0]?.fields.edits, { follow_up: null }, from);
    }
  });

  it("asks for the new draft to be opened before it is confirmed or dismissed, on the page and in Close out", async () => {
    for (const [press, kind] of [
      ["Confirm all", "confirm_draft"],
      ["Dismiss and type instead", "dismiss_draft"],
    ] as const) {
      const page = await open();
      await page.synced(redrafted("Check the spare manifold", 3));
      await page.refused(press, DRAFT);
      await page.review();
      await page.job.press(press);
      assert.equal(page.sent()[0]?.fields.kind, kind);

      const sheet = await open();
      await sheet.job.press("Review close-out");
      await sheet.synced(redrafted("Check the spare manifold", 3));
      for (let i = 0; i < 3; i += 1) {
        await sheet.job.pressOnTop(press);
        await sheet.job.refresh();
        assert.deepEqual(sheet.sent(), []);
        assert.ok(says(sheet.job, DRAFT), sheet.job.says().join(" | "));
        assert.ok(!says(sheet.job, CLOSE_OUT));
      }
      await sheet.job.pressOnTop("Cancel");
      await sheet.job.press("Review close-out");
      await sheet.job.pressOnTop(press);
      assert.equal(sheet.sent()[0]?.fields.kind, kind);
    }
  });

  it("asks for a draft made from a newer note, though it was drawn as drafting between", async () => {
    const { job, synced, sent, refused, review } = await open();
    await synced(draft("drafting", 3));
    const next = redrafted("Check the spare manifold", 4);
    await synced({
      ...next,
      row: { ...next.row, source_digest: "cd".repeat(32) },
    });
    await refused("Confirm all", DRAFT);
    await review();
    await job.press("Confirm all");
    assert.equal(sent().length, 1);
  });

  it("doesn't take dismissing a draft as reading the note beside it, or the draft after it", async () => {
    for (const changed of [true, false]) {
      const { store, job, synced, refused, review } = await open();
      const text = changed
        ? "Marco: hose was cut."
        : "Hose leaks at the clamp.";
      await synced(note(text, 2));
      await job.press("Dismiss and type instead");
      store.applyReceipts(
        store.outbox().map(({ change }) => ({
          change_id: change.change_id,
          outcome: "applied" as const,
          record_version: 3,
          field_versions: {},
          conflicts: [],
        })),
      );
      await synced(note(text, 3), {
        ...draft("ready"),
        row: { ...draft("ready").row, state: "dismissed", version: 3 },
      });
      await synced(redrafted("Check the spare manifold", 5));
      await refused("Confirm all", changed ? CLOSE_OUT : DRAFT);
      await review();
      await job.press("Confirm all");
      assert.equal(closeOutDraftShown(store, ORDER)?.state, "confirmed");
    }
  });

  for (const drafted of [true, false])
    it(`keeps a stand-in from confirming what they haven't opened, ${drafted ? "with" : "without"} a draft`, async () => {
      const { job, synced, sent, refused, seen } = await open(
        "an Admin",
        drafted,
      );
      const submit = drafted ? "Confirm all for Dana" : "Confirm for Dana";
      const toReason = async () => {
        if (drafted) await leaveOutFollowUp(job);
        await job.press("Confirm for Dana");
        await job.press("Has left");
      };
      await toReason();
      await synced(note("Marco: hose was cut.", 2));
      for (let i = 0; i < 3; i += 1) {
        await job.pressOnTop(submit);
        await job.refresh();
        assert.deepEqual(sent(), []);
        assert.ok(says(job, CLOSE_OUT), job.says().join(" | "));
        assert.ok(!says(job, DRAFT), "it is the close-out that changed");
      }
      // Leaving the reason and coming back to it reads nothing.
      await job.press("Cancel");
      job.answer("Discard");
      await job.refresh();
      if (drafted) await leaveOutFollowUp(job);
      await refused("Confirm for Dana", CLOSE_OUT);
      await job.reopen();
      assert.ok(says(job, /^.*Marco: hose was cut\./), "the job shows it");
      await toReason();
      await job.pressOnTop(submit);
      assert.deepEqual(
        sent().map((c) => c.fields.kind),
        [drafted ? "confirm_draft_for" : "confirm_for"],
      );
      assert.equal(seen(), "Marco: hose was cut.");
    });

  it("tells a stand-in it is the draft that changed when it is", async () => {
    const { job, synced, sent, refused } = await open("an Admin");
    await leaveOutFollowUp(job);
    await job.press("Confirm for Dana");
    await job.press("Has left");
    await synced(redrafted("Check the spare manifold", 3));
    await job.press("Confirm all for Dana");
    assert.deepEqual(sent(), []);
    assert.ok(says(job, DRAFT) && !says(job, CLOSE_OUT));
    await job.press("Cancel");
    job.answer("Discard");
    await job.refresh();
    await leaveOutFollowUp(job);
    await refused("Confirm for Dana", DRAFT);
    await job.reopen();
    await leaveOutFollowUp(job);
    await job.press("Confirm for Dana");
    await job.press("Has left");
    await job.press("Confirm all for Dana");
    assert.equal(sent()[0]?.fields.kind, "confirm_draft_for");
  });

  it("names the close-out, then the draft, when both changed, and one review reads both", async () => {
    const { store, job, synced, sent, refused, review, seen } = await open();
    await job.press("Review close-out");
    await synced(
      note("Marco: hose was cut.", 2),
      redrafted("Check the spare manifold", 3),
    );
    for (let i = 0; i < 3; i += 1) await job.pressOnTop("Confirm all");
    assert.deepEqual(sent(), []);
    assert.ok(says(job, CLOSE_OUT));
    await job.pressOnTop("Cancel");
    await refused("Confirm all", CLOSE_OUT);
    await review();
    await job.press("Confirm all");
    assert.equal(seen(), "Marco: hose was cut.");
    const { fields } = sent()[0] ?? assert.fail("nothing queued");
    assert.equal(
      (fields.proposal as typeof PROPOSAL).follow_up.title,
      "Check the spare manifold",
    );
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "confirmed");
  });

  for (const platform of ["ios", "android"] as const) {
    for (const before of ["no draft", "one being drafted"]) {
      const arrives = async (by: "Dana" | "an Admin") => {
        const at = await open(by, false, platform);
        if (before !== "no draft") {
          await at.synced(draft("drafting", 1));
          await at.job.reopen();
        }
        return at;
      };

      it(`asks for Hum's first draft to be opened when it lands on an open page, after ${before}, ${platform}`, async () => {
        for (const press of ["Confirm all", "Dismiss and type instead"]) {
          const { store, job, synced, sent, refused, review } =
            await arrives("Dana");
          await synced(draft("ready", 2));
          await refused(press, DRAFT);
          assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
          await review();
          await job.press(press);
          assert.equal(sent().length, 1);
        }
      });

      it(`asks for Close out to be opened again when Hum's first draft lands in it, after ${before}, ${platform}`, async () => {
        const { store, job, synced, sent } = await arrives("Dana");
        // Close out opens before Hum has drafted anything.
        await job.press("Review close-out");
        await synced(draft("ready", 2));
        for (let i = 0; i < 3; i += 1) {
          await job.pressOnTop("Confirm all");
          await job.refresh();
          assert.deepEqual(sent(), []);
          assert.ok(says(job, DRAFT) && !says(job, CLOSE_OUT));
        }
        assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
        assert.equal(closeOutShown(store, ORDER)?.confirmed_at, null);
        await job.pressOnTop("Cancel");
        await job.press("Review close-out");
        await job.pressOnTop("Confirm all");
        assert.equal(sent()[0]?.fields.kind, "confirm_draft");
      });

      it(`gives a stand-in the review when Hum's first draft lands on the page, after ${before}, ${platform}`, async () => {
        const { store, job, synced, sent, refused } = await arrives("an Admin");
        await synced(draft("ready", 2));
        await job.press("Leave out follow-up");
        await refused("Confirm for Dana", DRAFT);
        assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
        await job.press("Review close-out");
        await job.goBack();
        await job.press("Confirm for Dana");
        await job.press("Has left");
        await job.pressOnTop("Confirm all for Dana");
        assert.equal(sent()[0]?.fields.kind, "confirm_draft_for");
        assert.deepEqual(sent()[0]?.fields.edits, { follow_up: null });
      });
    }

    it(`keeps a stand-in's reason when Hum's first draft lands behind it, ${platform}`, async () => {
      const { store, job, synced, sent } = await open(
        "an Admin",
        false,
        platform,
      );
      await job.press("Confirm for Dana");
      await job.press("Other");
      await job.type("Reason, Required", "Off sick today");
      const queue = store.outbox();
      await synced(draft("ready", 2));
      for (let i = 0; i < 3; i += 1) {
        await job.pressOnTop("Confirm for Dana");
        await job.refresh();
        assert.deepEqual(store.outbox(), queue);
        assert.ok(says(job, DRAFT), job.says().join(" | "));
      }
      await job.pressOnTop("Review close-out");
      await job.pressOnTop("Back");
      assert.deepEqual(store.outbox(), queue);
      await job.press("Confirm for Dana");
      await job.pressOnTop("Confirm all for Dana");
      const { fields } = sent()[0] ?? assert.fail("nothing queued");
      assert.deepEqual(
        [fields.kind, fields.reason, fields.note],
        ["confirm_draft_for", "other", "Off sick today"],
      );
    });

    it(`goes in one press for a draft that was there when the job was opened, ${platform}`, async () => {
      const { job, synced, sent } = await open("Dana", false, platform);
      await synced(draft("ready", 2));
      await job.reopen();
      await job.press("Confirm all");
      assert.deepEqual(job.told(), []);
      assert.equal(sent()[0]?.fields.kind, "confirm_draft");
    });
  }

  for (const platform of ["ios", "android"] as const) {
    const REVIEW = "[Review close-out";
    const offers = (job: Awaited<ReturnType<typeof jobOn>>, words: string) =>
      job.says().some((said) => said.startsWith(words));

    for (const drafted of [true, false]) {
      const kind = drafted ? "confirm_draft_for" : "confirm_for";
      const submit = drafted ? "Confirm all for Dana" : "Confirm for Dana";
      const to = drafted ? "with a draft" : "without a draft";
      /** The reason form, with a reason typed and the follow-up left out. */
      const atReason = async (may?: (action: string) => boolean) => {
        const at = await open("an Admin", drafted, platform, may);
        const { job, store, sent } = at;
        if (drafted) await job.press("Leave out follow-up");
        await job.press("Confirm for Dana");
        await job.press("Other");
        await job.type("Reason, Required", "Off sick today");
        assert.ok(!offers(job, REVIEW), "nothing changed yet");
        const queue = store.outbox();
        const untouched = () => assert.deepEqual(store.outbox(), queue);
        const confirmed = (note: string) => {
          const [confirm, ...more] = sent();
          assert.deepEqual(more, []);
          const { fields } = confirm ?? assert.fail("nothing queued");
          assert.deepEqual(
            [fields.kind, fields.for, fields.reason, fields.note],
            [kind, DANA, "other", "Off sick today"],
          );
          assert.equal((fields.seen as { note: string }).note, note);
          return fields;
        };
        return { ...at, untouched, confirmed };
      };

      it(`lets a stand-in read the change from the reason and come back to it, ${to}, ${platform}`, async () => {
        for (const leave of ["Back", "the phone's own way"]) {
          const { job, synced, untouched, confirmed } = await atReason();
          await synced(note("Marco: hose was cut.", 2));
          await job.pressOnTop(submit);
          await job.pressOnTop(submit);
          untouched();
          assert.ok(says(job, CLOSE_OUT));
          await job.pressOnTop("Review close-out");
          const read = job.says();
          const top = read.slice(read.lastIndexOf("# Review close-out"));
          assert.ok(top.some((said) => said.includes("Marco: hose was cut.")));
          assert.deepEqual(
            top.filter(
              (said) => /^\[/.test(said) && !/Show original/.test(said),
            ),
            ["[Back]"],
            "it can only be read",
          );
          if (leave === "Back") await job.pressOnTop("Back");
          else await job.goBack();
          assert.equal(
            job.asked(),
            0,
            "nothing typed is lost, so nothing asks",
          );
          untouched();
          assert.ok(!says(job, CLOSE_OUT), job.says().join(" | "));
          assert.ok(!offers(job, REVIEW));
          await job.pressOnTop(submit);
          const fields = confirmed("Marco: hose was cut.");
          if (drafted) assert.deepEqual(fields.edits, { follow_up: null });
        }
      });

      it(`asks a stand-in to read again what lands during the review, ${to}, ${platform}`, async () => {
        const { job, synced, untouched, confirmed } = await atReason();
        await synced(note("Marco: hose was cut.", 2));
        await job.pressOnTop("Review close-out");
        assert.ok(!says(job, CLOSE_OUT));
        await synced(note("Marco: clamp replaced.", 3));
        assert.ok(says(job, CLOSE_OUT), "the review says it moved on");
        await job.goBack();
        await job.pressOnTop(submit);
        await job.pressOnTop(submit);
        untouched();
        await job.pressOnTop("Review close-out");
        await job.pressOnTop("Back");
        await job.pressOnTop(submit);
        confirmed("Marco: clamp replaced.");
      });

      it(`gives a stand-in the review on the page once something changed, ${to}, ${platform}`, async () => {
        const { store, job, synced, sent, refused, seen } = await open(
          "an Admin",
          drafted,
          platform,
        );
        assert.ok(!offers(job, REVIEW), "nothing to read again");
        if (drafted) await job.press("Leave out follow-up");
        await synced(note("Marco: hose was cut.", 2));
        assert.ok(offers(job, REVIEW));
        await refused("Confirm for Dana", CLOSE_OUT);
        const queue = store.outbox();
        await job.press("Review close-out");
        await job.goBack();
        assert.deepEqual(store.outbox(), queue);
        assert.ok(!offers(job, REVIEW));
        await job.press("Confirm for Dana");
        await job.press("Has left");
        await job.pressOnTop(submit);
        assert.equal(sent()[0]?.fields.kind, kind);
        assert.equal(seen(), "Marco: hose was cut.");
        if (drafted)
          assert.deepEqual(sent()[0]?.fields.edits, { follow_up: null });
      });
    }

    it(`carries a stand-in's reason, but none of their edits, to a draft that replaced the one they read, ${platform}`, async () => {
      const { store, job, synced, sent } = await open(
        "an Admin",
        true,
        platform,
        (action) => action !== "planWorkOrders",
      );
      await job.press("Leave out follow-up");
      await job.press("Confirm for Dana");
      await job.press("Other");
      await job.type("Reason, Required", "Off sick today");
      const queue = store.outbox();
      await synced(redrafted("Check the spare manifold", 3));
      await job.pressOnTop("Confirm all for Dana");
      assert.ok(says(job, DRAFT) && !says(job, CLOSE_OUT));
      await job.pressOnTop("Review close-out");
      assert.ok(
        job.says().some((said) => said.includes("Check the spare manifold")),
      );
      await job.pressOnTop("Back");
      assert.deepEqual(store.outbox(), queue);
      assert.ok(!offers(job, "[Confirm all for Dana"), "back on the page");
      assert.ok(offers(job, "[Leave out follow-up"), "theirs to decide again");
      await job.press("Leave out follow-up");
      await job.press("Confirm for Dana");
      await job.pressOnTop("Confirm all for Dana");
      const { fields } = sent()[0] ?? assert.fail("nothing queued");
      assert.deepEqual(
        [fields.reason, fields.note, fields.edits],
        ["other", "Off sick today", { follow_up: null }],
      );
      assert.equal(
        (fields.proposal as typeof PROPOSAL).follow_up.title,
        "Check the spare manifold",
      );
    });

    it(`queues nothing for a stand-in who may no longer confirm for that person, ${platform}`, async () => {
      for (const reviewed of [true, false]) {
        const { store, job, synced } = await open("an Admin", false, platform);
        await job.press("Confirm for Dana");
        await job.press("Has left");
        const queue = store.outbox();
        const row = note("Marco: hose was cut.", 2);
        await synced(row);
        if (reviewed) await job.pressOnTop("Review close-out");
        // Dana confirmed it herself.
        await synced({
          ...row,
          row: {
            ...row.row,
            version: 3,
            confirmed_at: at("12:00"),
            confirmed_by: DANA,
          },
        });
        await job.pressOnTop(reviewed ? "Back" : "Confirm for Dana");
        assert.deepEqual(store.outbox(), queue);
        assert.match(job.told()[0] ?? "", /^You can’t confirm for Dana now/);
        assert.ok(!offers(job, "[Has left"), "back on the page");
      }
    });

    const CANT = /^You can’t confirm for Dana now/;
    /** The job as Hum has it now. */
    const jobNow = (fields: Record<string, Json>): SyncedRow => {
      const { table, row: was } = completed();
      return { table, row: { ...was, version: 9, ...fields } };
    };
    const NOBODY = "aa0c0000-0000-4000-8000-0000000000ff";
    const gone = {
      "was cancelled": jobNow({ status: "cancelled" }),
      "was closed": jobNow({ status: "closed" }),
    };

    for (const [what, lock] of Object.entries(gone))
      for (const drafted of [true, false]) {
        const submit = drafted ? "Confirm all for Dana" : "Confirm for Dana";
        const on = `${what}, ${drafted ? "with" : "without"} a draft, ${platform}`;
        const atReason = async () => {
          const at = await open("an Admin", drafted, platform);
          if (drafted) await at.job.press("Leave out follow-up");
          await at.job.press("Confirm for Dana");
          await at.job.press("Has left");
          const queue = at.store.outbox();
          const had = [
            closeOutShown(at.store, ORDER),
            closeOutDraftShown(at.store, ORDER),
          ];
          const untouched = () => {
            assert.deepEqual(at.store.outbox(), queue);
            assert.deepEqual(
              [
                closeOutShown(at.store, ORDER),
                closeOutDraftShown(at.store, ORDER),
              ],
              had,
            );
          };
          return { ...at, untouched };
        };

        it(`queues nothing from a reason that was open when the job ${on}`, async () => {
          for (const drawn of [true, false]) {
            const { job, landed, synced, untouched } = await atReason();
            if (drawn) await synced(lock);
            else landed(lock);
            await job.pressOnTop(submit);
            untouched();
            assert.match(job.told()[0] ?? "", CANT);
            await job.refresh();
            assert.ok(!offers(job, "[Has left"), "back on the page");
            assert.ok(!offers(job, "[Confirm"), "and nothing to confirm there");
          }
        });

        it(`queues nothing after a review that was open when the job ${on}`, async () => {
          for (const drawn of [true, false]) {
            const { store, job, landed, synced } = await atReason();
            await synced(note("Marco: hose was cut.", 2));
            await job.pressOnTop("Review close-out");
            const queue = store.outbox();
            if (drawn) await synced(lock);
            else landed(lock);
            await job.goBack();
            if (offers(job, `[${submit}`)) await job.pressOnTop(submit);
            assert.deepEqual(store.outbox(), queue);
            assert.match(job.told()[0] ?? "", CANT);
            await job.refresh();
            assert.ok(!offers(job, "[Has left"), job.says().join(" | "));
            assert.ok(!offers(job, "[Confirm"));
            assert.ok(!offers(job, REVIEW));
          }
        });

        it(`queues nothing from the page's own buttons when the job ${on}`, async () => {
          const { store, job, landed } = await open(
            "an Admin",
            drafted,
            platform,
          );
          if (drafted) await job.press("Leave out follow-up");
          const queue = store.outbox();
          landed(lock);
          await job.press("Confirm for Dana");
          assert.ok(!offers(job, "[Has left"), "refused before any reason");
          assert.deepEqual(store.outbox(), queue);
          assert.match(job.told()[0] ?? "", CANT);
        });
      }

    it(`queues nothing for a technician who confirms or dismisses a draft on a locked job, ${platform}`, async () => {
      for (const lock of Object.values(gone))
        for (const from of ["page", "Close out"])
          for (const press of ["Confirm all", "Dismiss and type instead"]) {
            const { store, job, landed } = await open("Dana", true, platform);
            if (from === "Close out") await job.press("Review close-out");
            const queue = store.outbox();
            landed(lock);
            await job.pressOnTop(press);
            assert.deepEqual(store.outbox(), queue, `${from}: ${press}`);
            assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
          }
    });

    it(`queues nothing for a technician who presses Confirm in Close out on a locked job, ${platform}`, async () => {
      for (const lock of Object.values(gone)) {
        for (const locked of [false, true]) {
          const { store, job, landed, synced, sent } = await open(
            "Dana",
            false,
            platform,
          );
          const { follow_up: _, ...answers } = PROPOSAL;
          const row = note("Hose leaks at the clamp.", 2);
          await synced({ ...row, row: { ...row.row, ...answers } });
          await job.reopen();
          await job.press("Review close-out");
          const queue = store.outbox();
          if (locked) landed(lock);
          await job.pressOnTop("Confirm close-out");
          if (locked) {
            assert.deepEqual(store.outbox(), queue);
            assert.ok(says(job, /^This close-out can’t be confirmed now/));
          } else assert.equal(sent().at(-1)?.fields.kind, "confirm");
        }
      }
    });

    const LOCKED = /^This close-out can’t be confirmed now/;
    const reopened = jobNow({ status: "in_progress", version: 9 });
    const lockedNow = (status: string) => jobNow({ status, version: 10 });
    /** Close out, opened from the page of a job that is `complete` or not. */
    const sheetOn = async (complete: boolean) => {
      const at = await open("Dana", false, platform);
      const { follow_up: _, ...answers } = PROPOSAL;
      const row = note("Hose leaks at the clamp.", 2);
      await at.synced({ ...row, row: { ...row.row, ...answers } });
      if (!complete) await at.synced(jobNow({ status: "in_progress" }));
      await at.job.reopen();
      await at.job.press(complete ? "Review close-out" : "Continue close out");
      return at;
    };
    type Sheet = Awaited<ReturnType<typeof sheetOn>>;
    const offersComplete = ({ job }: Sheet) =>
      offers(job, "[Slide") || offers(job, "[Complete");
    /** The reason is in the sheet's pinned bar, so it never scrolls away. */
    const saysLocked = ({ job }: Sheet) => {
      const drawn = job.drawn();
      const said = drawn.parts.filter(
        (part) =>
          part.type === "HumText" &&
          LOCKED.test([part.props.children].flat().join("")),
      );
      assert.equal(said.length, 1, job.says().join(" | "));
      const [reason] = said;
      assert.ok(reason);
      assert.ok(reason.path.includes("/PinnedActionBar"), reason.path);
      assert.equal(hiddenBecause(drawn, reason), null);
      assert.ok(!offersComplete({ job } as Sheet), "no Complete");
      assert.ok(!offers(job, "[Confirm close-out"), "no Confirm");
      assert.ok(!offers(job, "[Done"), "no Done");
    };

    it(`still confirms, never completes, when the job is reopened under Close out, ${platform}`, async () => {
      const at = await sheetOn(true);
      await at.synced(reopened);
      assert.ok(offers(at.job, "[Confirm close-out"));
      assert.ok(!offersComplete(at));
      const queue = at.store.outbox().length;
      await at.job.pressOnTop("Confirm close-out");
      assert.deepEqual(
        at.store
          .outbox()
          .slice(queue)
          .map(({ change }) => [change.table, change.op]),
        [["work_order_closeout", "command"]],
      );
      assert.equal(at.sent()[0]?.fields.kind, "confirm");
      // Opened again, it is the reopened job's own Complete.
      await at.job.press("Continue close out");
      assert.ok(offersComplete(at));
    });

    for (const status of ["cancelled", "closed"])
      it(`says why at once when a job is ${status} under Close out, ${platform}`, async () => {
        for (const [complete, through] of [
          [true, [reopened]],
          [true, []],
          [false, []],
        ] as const) {
          const at = await sheetOn(complete);
          await at.job.type("Note (optional)", "Clamp was loose.");
          for (const row of through) await at.synced(row);
          const queue = at.store.outbox();
          await at.synced(lockedNow(status));
          saysLocked(at);
          assert.deepEqual(at.store.outbox(), queue);
          // What they typed goes to the supervisor as a late entry (rule 18).
          await at.job.pressOnTop("Cancel");
          const late = at.sent();
          assert.equal(late.length, 1);
          assert.equal(late[0]?.op, "update");
          assert.equal(late[0]?.fields.note, "Clamp was loose.");
          assert.equal(at.store.outbox().length, queue.length + 1);
        }
      });

    for (const way of ["Slide", "Complete", "Confirm close-out"])
      it(`writes nothing from ${way} pressed as the job locks, ${platform}`, async () => {
        for (const status of ["cancelled", "closed"])
          for (const asked of [false, true]) {
            // Only the button asks first.
            if (asked && way !== "Complete") continue;
            const at = await sheetOn(way === "Confirm close-out");
            const queue = at.store.outbox();
            if (!asked) at.landed(lockedNow(status));
            await at.job.pressOnTop(way);
            if (asked) await at.synced(lockedNow(status));
            if (asked) at.job.answer("Complete");
            // Before the page hears of the sync, and after.
            if (!asked) {
              await at.job.idle();
              saysLocked(at);
            }
            await at.job.refresh();
            saysLocked(at);
            assert.deepEqual(at.store.outbox(), queue);
          }
      });

    /** The same close-out with a note this person hasn't read. */
    const revised = (): SyncedRow => {
      const { follow_up: _, ...answers } = PROPOSAL;
      const { table, row } = note("Marco: hose was cut.", 3);
      return { table, row: { ...row, ...answers } };
    };

    for (const way of ["Slide", "Complete", "Confirm close-out"])
      it(`says the job is locked, not that the note changed, when one sync brings both, from ${way}, ${platform}`, async () => {
        for (const status of ["cancelled", "closed"]) {
          const at = await sheetOn(way === "Confirm close-out");
          await at.job.type("Note (optional)", "Clamp was loose.");
          const queue = at.store.outbox();
          at.landed(lockedNow(status), revised());
          const asked = at.job.asked();
          await at.job.pressOnTop(way);
          await at.job.idle();
          assert.equal(at.job.asked(), asked, "nothing to ask");
          saysLocked(at);
          assert.ok(!says(at.job, CLOSE_OUT));
          assert.deepEqual(at.store.outbox(), queue);
        }
      });

    for (const way of ["Slide", "Complete"])
      it(`saves nothing from a refused ${way} with fields still missing, only on leaving, ${platform}`, async () => {
        for (const status of ["cancelled", "closed"]) {
          const at = await open("Dana", false, platform);
          await at.synced(jobNow({ status: "in_progress" }));
          await at.job.press("Continue close out");
          await at.job.type("Note (optional)", "Clamp was loose.");
          const queue = at.store.outbox();
          at.landed(lockedNow(status));
          await at.job.pressOnTop(way);
          assert.deepEqual(at.store.outbox(), queue, "the press wrote nothing");
          await at.job.idle();
          saysLocked(at);
          // Theirs to leave, which sends it as a late entry (rule 18).
          await at.job.pressOnTop("Cancel");
          assert.deepEqual(
            at.sent().map(({ op, fields }) => [op, fields.note]),
            [["update", "Clamp was loose."]],
          );
        }
      });

    it(`says the job is locked first from Hum's draft, ${platform}`, async () => {
      for (const lock of Object.values(gone))
        for (const from of ["page", "Close out"])
          for (const press of ["Confirm all", "Dismiss and type instead"]) {
            const { store, job, landed } = await open("Dana", true, platform);
            if (from === "Close out") {
              await job.press("Review close-out");
              await job.type("Note (optional)", "Clamp was loose.");
            }
            const queue = store.outbox();
            landed(lock, revised(), redrafted("Check the spare manifold", 3));
            await job.pressOnTop(press);
            await job.idle();
            const on = `${from}: ${press}`;
            assert.ok(says(job, LOCKED), `${on}: ${job.says().join(" | ")}`);
            assert.ok(!says(job, CLOSE_OUT) && !says(job, DRAFT), on);
            assert.deepEqual(job.told(), [], on);
            assert.deepEqual(store.outbox(), queue, on);
          }
    });

    for (const drafted of [true, false]) {
      const submit = drafted ? "Confirm all for Dana" : "Confirm for Dana";
      const both = [
        revised(),
        ...(drafted ? [redrafted("Check the spare manifold", 3)] : []),
      ];
      it(`tells a stand-in they can't confirm before anything else, ${drafted ? "with" : "without"} a draft, ${platform}`, async () => {
        for (const lock of Object.values(gone))
          for (const from of ["page", "reason", "no reason", "review"]) {
            const { store, job, landed, synced } = await open(
              "an Admin",
              drafted,
              platform,
            );
            if (drafted) await job.press("Leave out follow-up");
            if (from !== "page") {
              await job.press("Confirm for Dana");
              // Other needs a typed reason, which would be asked for next.
              await job.press(from === "no reason" ? "Other" : "Has left");
            }
            if (from === "review") {
              await synced(note("Marco: hose was cut.", 2));
              await job.pressOnTop("Review close-out");
            }
            const queue = store.outbox();
            job.told();
            landed(lock, ...both);
            if (from === "review") await job.goBack();
            else
              await job.pressOnTop(
                from === "page" ? "Confirm for Dana" : submit,
              );
            await job.idle();
            const told = job.told();
            assert.equal(told.length, 1, `${from}: ${told.join(" | ")}`);
            assert.match(told[0] ?? "", CANT, from);
            assert.ok(!offers(job, "[Has left"), `${from}: on the page`);
            assert.deepEqual(store.outbox(), queue, from);
          }
      });
    }

    for (const way of ["Slide", "Complete"])
      it(`completes a job in progress by ${way}, ${platform}`, async () => {
        const at = await sheetOn(false);
        assert.ok(!offers(at.job, "[Confirm close-out"));
        await at.job.pressOnTop(way);
        if (way === "Complete") at.job.answer("Complete");
        await at.job.refresh();
        assert.ok(
          at.store
            .outbox()
            .some(({ change }) => change.fields.kind === "complete"),
        );
      });

    it(`queues nothing for someone taken off the job, ${platform}`, async () => {
      for (const drafted of [true, false])
        for (const drawn of [true, false]) {
          const { store, job, landed, synced } = await open(
            "an Admin",
            drafted,
            platform,
            undefined,
            false,
          );
          if (drafted) await job.press("Leave out follow-up");
          await job.press("Confirm for Dana");
          await job.press("Has left");
          const queue = store.outbox();
          const off = jobNow({ lead_id: NOBODY, assignee_ids: [NOBODY] });
          if (drawn) await synced(off);
          else landed(off);
          await job.pressOnTop(
            drafted ? "Confirm all for Dana" : "Confirm for Dana",
          );
          assert.deepEqual(store.outbox(), queue);
          assert.match(job.told()[0] ?? "", CANT);
        }
    });

    it(`reads Hum's first draft before an ordinary confirm, even before the page draws it, ${platform}`, async () => {
      const { store, job, landed } = await open("an Admin", false, platform);
      await job.press("Confirm for Dana");
      await job.press("Has left");
      const queue = store.outbox();
      landed(draft("ready", 2));
      await job.pressOnTop("Confirm for Dana");
      assert.deepEqual(store.outbox(), queue);
      assert.ok(says(job, DRAFT), job.says().join(" | "));
    });

    const inShell = async (by: "Dana" | "an Admin", drafted = true) => {
      const at = await open(by, drafted, platform, undefined, true, true);
      await at.job.press("Open the job");
      return at;
    };
    /** The one message up says this, where a person sees it and can press OK. */
    const messageSeen = (
      job: Awaited<ReturnType<typeof jobOn>>,
      why: RegExp,
    ) => {
      const drawn = job.drawn();
      const [card, ...more] = messageCards(drawn);
      assert.ok(card, "a message is up");
      assert.equal(more.length, 0, "once");
      assert.match((card.props.message as { text: string }).text, why);
      assert.equal(hiddenBecause(drawn, card), null);
      const ok = drawn.parts.find(
        (part) =>
          part.path.startsWith(card.path) &&
          part.props.label === "OK" &&
          typeof part.props.onPress === "function",
      );
      assert.ok(ok, "with its OK");
      assert.equal(hiddenBecause(drawn, ok), null);
    };

    it(`shows the warning over the work order it is about, ${platform}`, async () => {
      for (const [change, why] of [
        [note("Marco: hose was cut.", 2), CLOSE_OUT],
        [redrafted("Check the spare manifold", 3), DRAFT],
      ] as const) {
        const { store, job, synced, sent, review } = await inShell("Dana");
        await synced(change);
        const queue = store.outbox();
        for (let i = 0; i < 2; i += 1) {
          await job.press("Confirm all");
          assert.deepEqual(store.outbox(), queue);
          messageSeen(job, why);
        }
        await job.pressOnTop("OK");
        assert.equal(messageCards(job.drawn()).length, 0);
        // OK isn't reading it.
        await job.press("Confirm all");
        assert.deepEqual(store.outbox(), queue);
        await review();
        await job.press("Confirm all");
        assert.equal(sent().length, 1);
      }
    });

    for (const drafted of [true, false])
      it(`shows a stand-in the page's warning over the work order after they discard a reason, ${drafted ? "with" : "without"} a draft, ${platform}`, async () => {
        const { store, job, synced } = await inShell("an Admin", drafted);
        if (drafted) await job.press("Leave out follow-up");
        await job.press("Confirm for Dana");
        await job.press("Has left");
        const queue = store.outbox();
        /** Said by what is open over the page itself, once, with no message card. */
        const saidOnTop = () => {
          const drawn = job.drawn();
          assert.equal(messageCards(drawn).length, 0);
          const said = drawn.parts.filter(
            (part) =>
              part.type === "HumText" &&
              CLOSE_OUT.test([part.props.children].flat().join("")) &&
              hiddenBecause(drawn, part) === null,
          );
          assert.equal(said.length, 1, job.says().join(" | "));
        };
        await synced(note("Marco: hose was cut.", 2));
        await job.pressOnTop(
          drafted ? "Confirm all for Dana" : "Confirm for Dana",
        );
        saidOnTop();
        await job.pressOnTop("Review close-out");
        await synced(note("Marco: clamp replaced.", 3));
        saidOnTop();
        await job.pressOnTop("Back");
        saidOnTop();
        await job.pressOnTop("Cancel");
        job.answer("Discard");
        await job.refresh();
        assert.ok(offers(job, REVIEW), "back on the page");
        for (let i = 0; i < 2; i += 1) {
          await job.press("Confirm for Dana");
          assert.deepEqual(store.outbox(), queue);
          messageSeen(job, CLOSE_OUT);
        }
      });

    it(`shows a stand-in the page's other messages over the work order, ${platform}`, async () => {
      const { store, job, landed, synced, sent } = await inShell(
        "an Admin",
        false,
      );
      await synced(note("Marco: hose was cut.", 2));
      const queue = store.outbox();
      await job.press("Confirm for Dana");
      messageSeen(job, CLOSE_OUT);
      // Doing what it asks takes it down.
      await job.press("Review close-out");
      assert.equal(messageCards(job.drawn()).length, 0);
      await job.goBack();
      assert.equal(messageCards(job.drawn()).length, 0);
      await job.press("Confirm for Dana");
      await job.press("Has left");
      landed(jobNow({ status: "cancelled" }));
      await job.pressOnTop("Confirm for Dana");
      assert.deepEqual(store.outbox(), queue);
      messageSeen(job, CANT);
      landed({ ...jobNow({}), row: { ...jobNow({}).row, version: 11 } });
      await job.refresh();
      await job.press("Confirm for Dana");
      await job.pressOnTop("Confirm for Dana");
      assert.equal(sent().length, 1);
      messageSeen(job, /^Confirmed for Dana/);
      // The same message stays up over the list they go back to.
      await job.press("Back to");
      assert.ok(offers(job, "[Open the job"));
      messageSeen(job, /^Confirmed for Dana/);
    });

    /** The proposal is replaced during the first review, which leaves them on the page. */
    const replacedInReview = async () => {
      const at = await open(
        "an Admin",
        true,
        platform,
        (action) => action !== "planWorkOrders",
      );
      const { job, synced } = at;
      await job.press("Leave out follow-up");
      await job.press("Confirm for Dana");
      await job.press("Other");
      await job.type("Reason, Required", "Off sick today");
      await synced(note("Marco: hose was cut.", 2));
      await job.pressOnTop("Review close-out");
      await synced(redrafted("Check the spare manifold", 3));
      await job.goBack();
      assert.ok(!offers(job, "[Confirm all for Dana"), "back on the page");
      return at;
    };
    const REASON = "Reason, Required = Off sick today";

    it(`keeps a stand-in's reason through one review after another, ${platform}`, async () => {
      const { store, job, synced, sent } = await replacedInReview();
      const queue = store.outbox();
      await job.press("Review close-out");
      // Replaced once more, so the page asks for a third.
      await synced(redrafted("Check the spare hose", 4));
      await job.pressOnTop("Back");
      await job.press("Review close-out");
      await job.goBack();
      assert.deepEqual(store.outbox(), queue);
      assert.ok(offers(job, "[Leave out follow-up"), "theirs to decide again");
      await job.press("Leave out follow-up");
      await job.press("Confirm for Dana");
      assert.ok(job.says().includes(REASON), job.says().join(" | "));
      await job.pressOnTop("Confirm all for Dana");
      const { fields } = sent()[0] ?? assert.fail("nothing queued");
      assert.deepEqual(
        [fields.kind, fields.reason, fields.note, fields.edits],
        ["confirm_draft_for", "other", "Off sick today", { follow_up: null }],
      );
      assert.equal(
        (fields.proposal as typeof PROPOSAL).follow_up.title,
        "Check the spare hose",
      );
    });

    it(`drops a stand-in's reason once they discard it, ${platform}`, async () => {
      const { store, job } = await replacedInReview();
      const queue = store.outbox();
      await job.press("Review close-out");
      await job.pressOnTop("Back");
      await job.press("Leave out follow-up");
      await job.press("Confirm for Dana");
      assert.ok(job.says().includes(REASON), job.says().join(" | "));
      await job.pressOnTop("Cancel");
      job.answer("Discard");
      await job.refresh();
      await job.press("Confirm for Dana");
      assert.ok(!job.says().some((said) => said.includes("Off sick today")));
      assert.deepEqual(store.outbox(), queue);
    });

    it(`carries no reason to another job, or to another person, ${platform}`, async () => {
      for (const to of ["job", "person"]) {
        const { job, synced } = await replacedInReview();
        const next = "5a1e0000-0000-4000-8000-000000001050";
        if (to === "job") {
          await synced(
            completed(next, "WO-1050"),
            note("Belt slipped.", 1, next),
          );
          await job.show(next);
          // The page is keyed by its job, which this harness doesn't model.
          await job.reopen();
          await job.press("Confirm for Dana");
        } else {
          // No draft now, and Marco leads it.
          await synced(
            {
              ...draft("ready"),
              row: { ...draft("ready").row, state: "dismissed", version: 5 },
            },
            jobNow({ lead_id: MARCO, assignee_ids: [DANA] }),
          );
          await job.press("Confirm for Marco");
        }
        assert.ok(offers(job, "[Has left"));
        assert.ok(!job.says().some((said) => said.includes("Off sick today")));
        if (to === "person") {
          await job.pressOnTop("Cancel");
          await synced(jobNow({ version: 11 }));
          await job.press("Confirm for Dana");
          assert.ok(
            !job.says().some((said) => said.includes("Off sick today")),
            "it was let go when the person changed",
          );
        }
      }
    });

    it(`offers the review to nobody who couldn't confirm, ${platform}`, async () => {
      for (const drafted of [true, false]) {
        const { job, synced } = await open("a Requester", drafted, platform);
        await synced(note("Marco: hose was cut.", 2));
        assert.ok(!offers(job, REVIEW));
        assert.ok(!offers(job, "[Confirm"));
      }
    });
  }

  it("doesn't take leaving Close out as reading what landed while it was up", async () => {
    const { job, synced, refused } = await open();
    await job.press("Review close-out");
    await synced(note("Marco: hose was cut.", 2));
    await job.pressOnTop("Cancel");
    await refused("Confirm all", CLOSE_OUT);
  });

  it("still knows what was read after a restored Hum downloads the site again under the page", async () => {
    const { store, job, synced, refused } = await open();
    store.beginSession("the first Hum");
    const rows = [completed(), note("Marco: hose was cut.", 2), draft("ready")];
    store.beginSession("the restored Hum");
    // The job is off the phone meanwhile, so its page is gone.
    await assert.rejects(job.refresh(), /draws nothing/);
    await synced(...rows);
    await refused("Confirm all", CLOSE_OUT);
  });

  it("goes in one press with no signal, through redraws and pulls that change nothing", async () => {
    const { job, synced, sent, seen } = await open();
    await job.refresh();
    await synced(note("Hose leaks at the clamp.", 2));
    await job.press("Confirm all");
    assert.deepEqual(job.told(), []);
    assert.equal(sent().length, 1);
    assert.equal(seen(), "Hose leaks at the clamp.");
  });

  it("starts over for another job on the same page", async () => {
    const { store, job, synced, sent } = await open();
    await synced(
      completed(OTHER, "WO-1049"),
      note("Belt frayed.", 1, OTHER),
      { ...draft("ready"), row: { ...draft("ready").row, id: OTHER } },
      note("Marco: hose was cut.", 2),
    );
    await job.show(OTHER);
    await job.press("Confirm all");
    assert.deepEqual(job.told(), []);
    assert.deepEqual(
      sent().map((c) => [
        c.record_id,
        (c.fields.seen as { note?: string }).note,
      ]),
      [[OTHER, "Belt frayed."]],
    );
    assert.equal(closeOutDraftShown(store, ORDER)?.state, "ready");
  });
});

/** A stand-in who can't plan work leaves Hum's follow-up out first. */
async function leaveOutFollowUp(job: Awaited<ReturnType<typeof jobOn>>) {
  if (job.says().some((said) => said.startsWith("[Leave out follow-up")))
    await job.press("Leave out follow-up");
}
