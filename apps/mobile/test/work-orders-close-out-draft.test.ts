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

  async function open(by: "Dana" | "an Admin" = "Dana", drafted = true) {
    const store = phone(
      [SITE],
      [
        completed(),
        note("Hose leaks at the clamp.", 1),
        ...(drafted ? [draft("ready")] : []),
      ],
    );
    const job = await jobOn({ store }, ORDER, {
      site: { id: SITE, code: "DAL2", name: "Dallas Plant 02" },
      person: by === "Dana" ? DANA_R : { id: OTHER, name: "Ana Admin" },
      people: [DANA_R, MARCO_V],
      roles: [by === "Dana" ? "Technician" : "Admin"],
      speaker: DANA,
    });
    let pulls = 1;
    /** Hum's rows land and the page draws them by itself. */
    const synced = async (...rows: SyncedRow[]) => {
      pulls += 1;
      store.applyPull({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: `c${pulls}`, more: false, rows }],
        close_out_drafting: [SITE],
      });
      await job.refresh();
    };
    const sent = () =>
      store
        .outbox()
        .filter((e) => e.change.table === "work_order_closeout")
        .map(({ change }) => change);
    /** The press wrote nothing, and the page said why in one line. */
    const refused = async (press: string, why: RegExp) => {
      await job.press(press);
      assert.deepEqual(sent(), []);
      const told = job.told();
      assert.equal(told.length, 1, told.join(" | "));
      assert.match(told[0] ?? "", why);
    };
    const seen = () =>
      (sent()[0]?.fields.seen as { note?: string } | undefined)?.note;
    return { store, job, synced, sent, refused, seen };
  }

  it("counts no redraw as reading: each sync since asks again, then the note read is the one confirmed", async () => {
    const { job, synced, sent, refused, seen } = await open();
    await synced(note("Marco: hose was cut.", 2));
    await refused("Confirm all", CLOSE_OUT);
    await synced(note("Marco: hose and clamp replaced.", 3));
    await synced(note("Marco: hose and clamp replaced twice.", 4));
    await refused("Confirm all", CLOSE_OUT);
    await job.press("Confirm all");
    assert.equal(sent()[0]?.fields.kind, "confirm_draft");
    assert.equal(seen(), "Marco: hose and clamp replaced twice.");
  });

  it("asks again when the draft itself was replaced on screen, to confirm it or dismiss it", async () => {
    for (const [press, kind] of [
      ["Confirm all", "confirm_draft"],
      ["Dismiss and type instead", "dismiss_draft"],
    ] as const) {
      const { job, synced, sent, refused } = await open();
      await synced(redrafted("Check the spare manifold", 3));
      await refused(press, DRAFT);
      await job.press(press);
      assert.equal(sent()[0]?.fields.kind, kind);
    }
  });

  it("asks again for a draft made from a newer note, though it was drawn as drafting between", async () => {
    const { job, synced, sent, refused } = await open();
    await synced(draft("drafting", 3));
    const next = redrafted("Check the spare manifold", 4);
    await synced({
      ...next,
      row: { ...next.row, source_digest: "cd".repeat(32) },
    });
    await refused("Confirm all", DRAFT);
    await job.press("Confirm all");
    assert.equal(sent().length, 1);
  });

  it("doesn't take dismissing Hum's draft as reading the note that came with it", async () => {
    const { store, job, synced } = await open();
    await synced(note("Marco: hose was cut.", 2));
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
    await synced(note("Marco: hose was cut.", 3), {
      ...draft("ready"),
      row: { ...draft("ready").row, state: "dismissed", version: 3 },
    });
    await synced(redrafted("Check the spare manifold", 5));
    const before = store.outbox().length;
    await job.press("Confirm all");
    assert.equal(store.outbox().length, before);
    assert.match(job.told()[0] ?? "", CLOSE_OUT);
  });

  it("names the close-out, then the draft, when both changed", async () => {
    const { job, synced, sent, refused } = await open();
    await synced(
      note("Marco: hose was cut.", 2),
      redrafted("Check the spare manifold", 3),
    );
    await refused("Confirm all", CLOSE_OUT);
    await refused("Confirm all", DRAFT);
    await job.press("Confirm all");
    assert.equal(sent().length, 1);
  });

  for (const drafted of [true, false])
    it(`opens and sends a stand-in's confirm only for what was read, ${drafted ? "with" : "without"} a draft`, async () => {
      const { job, synced, sent, refused, seen } = await open(
        "an Admin",
        drafted,
      );
      const start = async () => {
        if (drafted) await leaveOutFollowUp(job);
        await job.press("Confirm for Dana");
      };
      if (drafted) await leaveOutFollowUp(job);
      await synced(note("Marco: hose was cut.", 2));
      await refused("Confirm for Dana", CLOSE_OUT);
      await job.press("Confirm for Dana");
      // Another one lands behind the reason.
      await job.press("Has left");
      await synced(note("Marco: clamp replaced.", 3));
      const submit = drafted ? "Confirm all for Dana" : "Confirm for Dana";
      await job.press(submit);
      await job.press(submit);
      assert.deepEqual(sent(), [], "the same reason is not a second reading");
      await job.press("Cancel");
      job.answer("Discard");
      await start();
      await job.press("Has left");
      await job.press(submit);
      assert.equal(
        sent()[0]?.fields.kind,
        drafted ? "confirm_draft_for" : "confirm_for",
      );
      assert.equal(seen(), "Marco: clamp replaced.");
    });

  it("takes Review close-out and what is saved there as reading it", async () => {
    const { job, synced, sent, seen } = await open();
    await synced(note("Marco: hose was cut.", 2));
    await job.press("Review close-out");
    await job.press("Cancel");
    await job.press("Confirm all");
    assert.equal(seen(), "Marco: hose was cut.");
    assert.equal(sent().length, 1);
    assert.deepEqual(job.told(), []);

    // One that lands while the sheet is up is not read by leaving it.
    const late = await open();
    await late.job.press("Review close-out");
    await late.synced(note("Marco: hose was cut.", 2));
    await late.job.press("Cancel");
    await late.refused("Confirm all", CLOSE_OUT);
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
