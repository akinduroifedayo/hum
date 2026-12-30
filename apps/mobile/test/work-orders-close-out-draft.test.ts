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
  confirmCloseOutDraft,
  dismissCloseOutDraft,
  logTime,
  moveWithCloseOut,
  saveCloseOut,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { jobOn } from "./close-out-race-1725.ts";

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
function phone(drafting: string[] | undefined, extra: SyncedRow[] = []) {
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
});
