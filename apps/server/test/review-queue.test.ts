import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditEntryView,
  type AuditPage,
  parsePersonWithLink,
  parsePhoneSignIn,
  parseReviewRow,
  type ReviewDetail,
  type Role,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import {
  AccessEnded,
  createSyncService,
  REVIEW_UNDO_GRACE_MS,
} from "../src/sync.ts";
import { assertWordsOnly, entryValues } from "./audit-words.ts";
import { count, type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * The review queue on the server (#77, WO rule 18, Foundation rules 5, 8
 * and 14): a change that arrives after its asset was Retired, or that was
 * queued before its author's access ended, is kept whole as one late entry,
 * never dropped and never applied silently, and a Supervisor, Manager or
 * Admin accepts it or rejects it with a reason its author sees.
 */
describe("review queue on the server (#77)", () => {
  let h: SyncHarness;
  let site: Site;
  let yard: string;
  let ADA: string;
  let PIA: string;
  let SAM: string;
  let TOM: string;
  const tokens = new Map<string, string>();
  const NEW_PASSWORD = "brass flange washer six";
  // Hum's clock, moved past an Undo time by `pastUndo`.
  let skew = 0;
  const humNow = () => Date.now() + skew;

  async function member(person: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      }),
    );
  }

  before(async () => {
    h = await startSyncHarness({ now: humNow });
    ADA = h.admin;
    PIA = await h.person("Pia Planner");
    SAM = await h.person("Sam Supervisor");
    TOM = await h.person("Tom Technician");
    site = await h.createSite("Late Plant", []);
    await member(PIA, ["Planner"]);
    await member(SAM, ["Supervisor"]);
    await member(TOM, ["Technician"]);
    for (const p of [ADA, PIA, SAM, TOM])
      tokens.set(p, (await h.signIn(p)).token);
    yard = (
      await withActor(h.pool, ADA, (tx) =>
        createRecord<RecordFields>(tx, "location", {
          site_id: site.id,
          name: "Yard",
        }),
      )
    ).id;
  });
  after(() => h.close());

  const token = (person: string) => tokens.get(person) ?? "";
  const call = (method: string, url: string, person: string, body?: unknown) =>
    h.app.request(`http://hum.test${url}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...h.bearer(token(person)),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  async function pushAs(
    bearer: string,
    change: Omit<Change, "change_id" | "made_at" | "site_id"> & {
      change_id?: string;
    },
  ): Promise<Receipt> {
    const { receipts } = await h.httpTransport(bearer).push({
      changes: [
        {
          change_id: randomUUID(),
          made_at: new Date().toISOString(),
          site_id: site.id,
          ...change,
        },
      ],
    });
    const receipt = receipts[0];
    assert.ok(receipt);
    return receipt;
  }
  const push = (person: string, change: Parameters<typeof pushAs>[1]) =>
    pushAs(token(person), change);

  async function newAsset(name: string): Promise<string> {
    return (
      await withActor(h.pool, ADA, (tx) =>
        createRecord<RecordFields>(tx, "asset", {
          site_id: site.id,
          location_id: yard,
          name,
        }),
      )
    ).id;
  }

  async function asset(id: string) {
    const res = await h.pool.query<{
      name: string;
      make: string | null;
      model: string | null;
      state: string;
      version: number;
      field_versions: Record<string, number>;
    }>(
      "SELECT name, make, model, state, version, field_versions FROM asset WHERE id = $1",
      [id],
    );
    const row = res.rows[0];
    assert.ok(row);
    return row;
  }

  async function retire(id: string) {
    const res = await call("POST", `/api/assets/${id}/retire`, ADA, {
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });
    assert.equal(res.status, 200, await res.clone().text());
  }

  async function pulledRow(person: string, id: string) {
    const { pages } = await h.httpTransport(token(person)).pull({
      cursors: {},
    });
    return pages
      .flatMap((p) => p.rows)
      .find((r) => r.table === "sync_conflict" && r.row.id === id)?.row;
  }

  const decide = (
    person: string,
    review: string,
    fields: Record<string, string | number>,
  ) =>
    push(person, {
      table: "sync_conflict",
      record_id: review,
      op: "command",
      fields,
      base: {},
    });

  function refused(
    r: Receipt,
    reason: string,
    detail?: string,
    message?: string,
  ): void {
    assert.deepEqual(
      r.outcome === "refused" ? [r.reason, r.detail] : [r.outcome],
      [reason, detail],
      message,
    );
  }

  /** Moves Hum's clock past every Undo time so far and makes the decisions final. */
  async function pastUndo(): Promise<number> {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  }

  const lateId = (receipt: Receipt): string => {
    assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
    return receipt.outcome === "late" ? receipt.review_id : "";
  };

  async function trail(person: string, record: string) {
    const res = await call(
      "GET",
      `/api/sites/${site.id}/audit?record=${record}&table=asset`,
      person,
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      entries: Array<{
        action: string;
        actorName: string;
        activityKind: string;
        fields: Array<{ name: string; after: string | null }>;
      }>;
    };
    return body.entries;
  }

  it("keeps a late edit to a Retired asset whole and once, in the review queue only, even when it clashes", async () => {
    const id = await newAsset("Brine pump");
    const seen = await asset(id);
    await withActor(h.pool, ADA, (tx) =>
      updateRecord(tx, "asset", id, { make: "Server make" }),
    );
    await retire(id);
    const change_id = randomUUID();
    const change = {
      change_id,
      table: "asset",
      record_id: id,
      op: "update" as const,
      fields: { make: "Pia make", name: "Pia's brine pump" },
      base: {
        make: seen.field_versions.make ?? 0,
        name: seen.field_versions.name ?? 0,
      },
    };
    const receipt = await push(PIA, change);
    const review = lateId(receipt);
    assert.deepEqual(await push(PIA, change), { ...receipt, replayed: true });
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM sync_conflict WHERE record_id = $1",
        [id],
      ),
      1,
      "one late entry, no clash",
    );
    const after = await asset(id);
    assert.deepEqual(
      [after.name, after.make, after.state],
      ["Brine pump", "Server make", "retired"],
    );

    const own = parseReviewRow(await pulledRow(PIA, review));
    assert.equal(own?.detail, true);
    const entry = own as ReviewDetail;
    assert.equal(entry.late_reason, "retired");
    assert.deepEqual(entry.fields, change.fields);
    assert.deepEqual(entry.late_was, {
      make: "Server make",
      name: "Brine pump",
    });
    assert.equal(entry.client_name, "Pia Planner");
    const retired = await h.pool.query<{ at: Date }>(
      "SELECT created_at AS at FROM asset_event WHERE asset_id = $1 AND to_state = 'retired'",
      [id],
    );
    assert.equal(
      Date.parse(entry.late_at),
      retired.rows[0]?.at.getTime(),
      "late since the retire, by Hum's clock",
    );
    assert.equal(
      parseReviewRow(await pulledRow(SAM, review))?.detail,
      true,
      "a Supervisor sees it whole",
    );
    const marker = await pulledRow(TOM, review);
    assert.deepEqual(parseReviewRow(marker), {
      detail: false,
      id: review,
      site_id: site.id,
      table_name: "asset",
      record_id: id,
      status: "open",
      version: 1,
    });
    assert.equal("entry_fields" in (marker ?? {}), false);
    assert.equal("late_was" in (marker ?? {}), false);

    const inbox = await call("GET", `/api/sites/${site.id}/conflicts`, SAM);
    const view = (await inbox.json()) as {
      open: Array<{ row: { id: string } }>;
      review: Array<{
        row: { id: string; detail: boolean };
        record: { state: string; version: number };
      }>;
    };
    assert.equal(
      view.open.some((o) => o.row.id === review),
      false,
      "not in the Conflict Inbox",
    );
    const queued = view.review.find((r) => r.row.id === review);
    assert.equal(queued?.row.detail, true);
    assert.equal(queued?.record.state, "retired");
    assert.equal(queued?.record.version, after.version);
  });

  it("keeps a late entry on a Retired asset as a note when accepted, even after the asset is restored, and the trail shows it to the author and reviewers only", async () => {
    const id = await newAsset("Glycol chiller");
    await retire(id);
    const review = lateId(
      await push(PIA, {
        table: "asset",
        record_id: id,
        op: "update",
        fields: { model: "GC-9" },
        base: {},
      }),
    );
    const lifecycle = lateId(
      await push(PIA, {
        table: "asset",
        record_id: id,
        op: "command",
        fields: {
          kind: "state",
          from: "in_service",
          to: "out_of_service",
          reason: null,
        },
        base: {},
      }),
    );
    const restored = await call("POST", `/api/assets/${id}/restore`, ADA, {
      reason: "Back from the workshop",
    });
    assert.equal(restored.status, 200, await restored.clone().text());
    const now = await asset(id);
    assert.equal(now.state, "in_storage");
    for (const entry of [review, lifecycle]) {
      const r = await decide(SAM, entry, { kind: "accept", seen: now.version });
      assert.equal(r.outcome, "applied", JSON.stringify(r));
    }
    const kept = await asset(id);
    assert.deepEqual(
      [kept.model, kept.state, kept.version],
      [null, "in_storage", now.version],
      "fields and state unchanged",
    );
    const resolutions = await h.pool.query<{ resolution: string }>(
      "SELECT resolution FROM sync_conflict WHERE id = ANY ($1) ORDER BY created_at",
      [[review, lifecycle]],
    );
    assert.deepEqual(
      resolutions.rows.map((r) => r.resolution),
      ["noted", "noted"],
    );

    for (const person of [PIA, SAM]) {
      const actions = (await trail(person, id)).map((e) => e.action);
      assert.equal(
        actions.filter((a) => a === "Late entry received").length,
        2,
        person,
      );
      assert.equal(
        actions.filter((a) => a === "Late entry kept as note").length,
        2,
        person,
      );
    }
    const decision = (await trail(PIA, id)).find(
      (e) => e.action === "Late entry kept as note",
    );
    assert.equal(decision?.actorName, "Sam Supervisor");
    assert.equal(decision?.activityKind, "Conflicts");
    assert.ok(
      (await trail(SAM, id)).some(
        (entry) =>
          entry.action === "Late entry kept as note" &&
          entry.fields.some(
            (field) => field.name === "Model" && field.after === "GC-9",
          ),
      ),
      "the asset's Activity keeps the readable note",
    );
    assert.deepEqual(
      (await trail(TOM, id))
        .map((e) => e.action)
        .filter((a) => a.startsWith("Late entry")),
      [],
      "another Technician doesn't see someone else's late entries",
    );
  });

  it("rejects only with a reason the author sees, lets only Supervisors, Managers and Admins decide, and the first decision stands", async () => {
    const id = await newAsset("Ammonia valve");
    await retire(id);
    const review = lateId(
      await push(PIA, {
        table: "asset",
        record_id: id,
        op: "update",
        fields: { make: "Valveco" },
        base: {},
      }),
    );
    refused(
      await decide(TOM, review, { kind: "accept", seen: 0 }),
      "not_allowed",
    );
    refused(
      await decide(PIA, review, { kind: "reject", reason: "Mine" }),
      "not_allowed",
    );
    refused(
      await decide(SAM, review, { kind: "reject", reason: "   " }),
      "invalid",
      "bad_request",
    );
    refused(
      await decide(SAM, review, {
        kind: "reject",
        reason: "x".repeat(501),
      }),
      "invalid",
      "bad_request",
    );
    refused(
      await decide(SAM, review, { kind: "settle", keep: "device", seen: 0 }),
      "invalid",
      "bad_request",
      "a clash's choice doesn't decide a late entry",
    );

    const seen = (await asset(id)).version;
    const [rejected, accepted] = await Promise.all([
      decide(SAM, review, {
        kind: "reject",
        reason: "That valve was scrapped",
      }),
      decide(ADA, review, { kind: "accept", seen }),
    ]);
    const outcomes = [rejected?.outcome, accepted?.outcome].sort();
    assert.deepEqual(outcomes, ["applied", "refused"]);
    const loser = [rejected, accepted].find((r) => r?.outcome === "refused");
    assert.equal(
      loser?.outcome === "refused" ? loser.reason : null,
      "settled_first",
    );
    assert.equal((await asset(id)).make, null);

    const row = parseReviewRow(await pulledRow(PIA, review));
    assert.equal(row?.status, "resolved");
    if (row?.detail && row.resolution === "rejected") {
      assert.equal(row.reject_reason, "That valve was scrapped");
      assert.equal(row.resolved_name, "Sam Supervisor");
    } else assert.equal(row?.detail && row.resolution, "noted");
  });

  it("never refuses an edit that races a retire: it applies before the retire or waits as late after it", async () => {
    for (let round = 0; round < 6; round++) {
      const id = await newAsset(`Racing fan ${round}`);
      const [receipt] = await Promise.all([
        push(PIA, {
          table: "asset",
          record_id: id,
          op: "update",
          fields: { make: "Racer" },
          base: {},
        }),
        retire(id),
      ]);
      const now = await asset(id);
      assert.equal(now.state, "retired");
      if (receipt.outcome === "applied") assert.equal(now.make, "Racer");
      else {
        assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
        assert.equal(now.make, null);
      }
    }
  });

  it("routes a restored person's changes queued before access ended to review, applies an accepted one as theirs through the normal checks, and leaves fresh edits alone", async () => {
    const RIA = await h.person("Ria Planner");
    await member(RIA, ["Planner"]);
    const device = randomUUID();
    const first = await h.signIn(RIA, device);
    const pulled = await h.httpTransport(first.token).pull({ cursors: {} });
    assert.equal(pulled.access, 0);
    const id = await newAsset("Ria's conveyor");
    const firstSession = await h.pool.query<{ id: string }>(
      "SELECT id FROM auth_session WHERE person_id = $1 AND device_id = $2",
      [RIA, device],
    );
    const sessionId = firstSession.rows[0]?.id;
    assert.ok(sessionId);
    const staleIdentity = {
      session_id: sessionId,
      person_id: RIA,
      device_id: device,
      client: "phone" as const,
    };
    const staleChange = {
      change_id: randomUUID(),
      table: "asset",
      record_id: id,
      site_id: site.id,
      op: "update" as const,
      fields: { model: "Never sent" },
      base: {},
      made_at: new Date().toISOString(),
      access: 0,
    };

    const ended = await call("POST", `/api/people/${RIA}/end-access`, ADA);
    assert.equal(ended.status, 200, await ended.clone().text());
    await assert.rejects(
      h.sync.push(staleIdentity, [staleChange]),
      AccessEnded,
      "a session whose access ended uploads nothing, even past the session check",
    );
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM sync_change WHERE person_id = $1",
        [RIA],
      ),
      0,
    );

    const { link } = parsePersonWithLink(
      await (await call("POST", `/api/people/${RIA}/restore`, ADA)).json(),
    );
    const used = await h.app.request(
      `http://hum.test/api/links/${link.token}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          password: NEW_PASSWORD,
          client: "phone",
          device_id: device,
        }),
      },
    );
    assert.equal(used.status, 200, await used.clone().text());
    const { token: restored } = parsePhoneSignIn(await used.json());
    assert.equal(
      (await h.httpTransport(restored).pull({ cursors: {} })).access,
      1,
    );
    await assert.rejects(
      h.sync.push(staleIdentity, [staleChange]),
      AccessEnded,
      "a request already authenticated by a revoked session cannot upload after restore",
    );
    const pendingId = randomUUID();
    const editBeforeCreate = lateId(
      await pushAs(restored, {
        table: "asset",
        record_id: pendingId,
        op: "update",
        fields: { model: "Waiting for the asset to be accepted" },
        base: {},
        access: 0,
      }),
    );
    const pending = parseReviewRow(await pulledRow(SAM, editBeforeCreate));
    assert.equal(
      pending?.detail && pending.fields.model,
      "Waiting for the asset to be accepted",
    );
    refused(
      await decide(SAM, editBeforeCreate, { kind: "accept", seen: 0 }),
      "unknown_record",
    );

    const edit = (fields: Record<string, string>, access?: number) =>
      pushAs(restored, {
        table: "asset",
        record_id: id,
        op: "update",
        fields,
        base: {},
        ...(access === undefined ? {} : { access }),
      });
    const queued = await edit({ model: "Queued model" }, 0);
    const review = lateId(queued);
    const entry = parseReviewRow(await pulledRow(SAM, review));
    assert.equal(entry?.detail && entry.late_reason, "access_ended");
    assert.equal((await edit({ make: "Fresh make" }, 1)).outcome, "applied");
    const older = lateId(await edit({ name: "Older phone build" }));

    const out = await h.app.request("http://hum.test/api/auth/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json", ...h.bearer(restored) },
    });
    assert.equal(out.status, 204);
    const again = await h.app.request("http://hum.test/api/auth/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "ria.planner@example.test",
        password: NEW_PASSWORD,
        client: "phone",
        device_id: device,
      }),
    });
    assert.equal(again.status, 200, await again.clone().text());
    const { token: later } = parsePhoneSignIn(await again.json());
    const unstamped = await pushAs(later, {
      table: "asset",
      record_id: id,
      op: "update",
      fields: { serial_number: "SN-1" },
      base: {},
    });
    assert.equal(
      unstamped.outcome,
      "late",
      "a later legacy sign-in cannot establish when an unstamped edit was queued",
    );

    const before = await asset(id);
    assert.equal(before.model, null);
    refused(
      await decide(SAM, review, { kind: "accept", seen: before.version - 1 }),
      "invalid",
      "review_changed",
    );
    assert.equal(
      (await decide(SAM, review, { kind: "accept", seen: before.version }))
        .outcome,
      "applied",
    );
    assert.equal(
      (await asset(id)).version,
      before.version,
      "nothing is written while the decision can be undone",
    );
    await pastUndo();
    const accepted = await asset(id);
    assert.equal(accepted.model, "Queued model");
    assert.equal(accepted.make, "Fresh make");
    const written = await h.pool.query<{
      created_by: string;
      change_id: string;
    }>(
      `SELECT created_by, change_id FROM audit_entry
       WHERE table_name = 'asset' AND record_id = $1
         AND (after_value ->> 'version')::int = $2`,
      [id, accepted.version],
    );
    assert.deepEqual(written.rows, [
      { created_by: RIA, change_id: queued.change_id },
    ]);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM sync_conflict WHERE record_id = $1 AND route = 'conflict_inbox'",
        [id],
      ),
      0,
      "accepting opens no clash",
    );

    await withActor(h.pool, ADA, async (tx) => {
      const m = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site.id, RIA],
      );
      await updateRecord(tx, "site_member", m.rows[0]?.id ?? "", {
        roles: ["Technician"],
      });
    });
    refused(
      await decide(SAM, older, {
        kind: "accept",
        seen: (await asset(id)).version,
      }),
      "not_allowed",
      "author_not_allowed",
      "the author's roles now must still allow the change",
    );
    const stillOpen = parseReviewRow(await pulledRow(SAM, older));
    assert.equal(stillOpen?.status, "open");
    assert.equal(
      (await decide(SAM, older, { kind: "reject", reason: "Roles changed" }))
        .outcome,
      "applied",
    );
  });

  it("holds each decision for its Undo time: undoing a note, a reject, an accepted edit or an accepted create changes no record and opens the entry again", async () => {
    const reopened = async (entry: string) =>
      assert.equal(parseReviewRow(await pulledRow(SAM, entry))?.status, "open");
    const retiredId = await newAsset("Undo chiller");
    await retire(retiredId);
    const noteEntry = lateId(
      await push(PIA, {
        table: "asset",
        record_id: retiredId,
        op: "update",
        fields: { model: "N-1" },
        base: {},
      }),
    );
    const retired = await asset(retiredId);
    const noted = await decide(SAM, noteEntry, {
      kind: "accept",
      seen: retired.version,
    });
    assert.equal(noted.outcome, "applied");
    const pending = await pulledRow(SAM, noteEntry);
    assert.equal(pending?.status, "resolved");
    assert.equal(typeof pending?.undo_until, "string", "pending until final");
    const undoNote = await decide(SAM, noteEntry, {
      kind: "undo",
      change_id: noted.change_id,
    });
    assert.equal(undoNote.outcome, "applied", JSON.stringify(undoNote));
    await reopened(noteEntry);
    const rejected = await decide(SAM, noteEntry, {
      kind: "reject",
      reason: "Scrapped",
    });
    assert.equal(rejected.outcome, "applied");
    assert.equal(
      (
        await decide(SAM, noteEntry, {
          kind: "undo",
          change_id: rejected.change_id,
        })
      ).outcome,
      "applied",
    );
    await reopened(noteEntry);
    assert.deepEqual(
      await asset(retiredId),
      retired,
      "the note changed nothing",
    );

    const id = await newAsset("Undo conveyor");
    const before = await asset(id);
    const editEntry = lateId(
      await push(PIA, {
        table: "asset",
        record_id: id,
        op: "update",
        fields: { model: "Late model" },
        base: {},
        access: 7,
      }),
    );
    const accepted = await decide(SAM, editEntry, {
      kind: "accept",
      seen: before.version,
    });
    assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
    assert.deepEqual(await asset(id), before, "nothing written before final");
    assert.equal(
      (
        await decide(SAM, editEntry, {
          kind: "undo",
          change_id: accepted.change_id,
        })
      ).outcome,
      "applied",
    );
    await reopened(editEntry);

    const newId = randomUUID();
    const createEntry = lateId(
      await push(PIA, {
        table: "asset",
        record_id: newId,
        op: "create",
        fields: { name: "Late pump", location_id: yard },
        base: {},
        access: 7,
      }),
    );
    const assets = () =>
      count(h.pool, "SELECT count(*) AS n FROM asset WHERE id = $1", [newId]);
    const create = await decide(SAM, createEntry, { kind: "accept", seen: 0 });
    assert.equal(create.outcome, "applied", JSON.stringify(create));
    assert.equal(await assets(), 0, "no asset before final");
    assert.equal(
      (
        await decide(SAM, createEntry, {
          kind: "undo",
          change_id: create.change_id,
        })
      ).outcome,
      "applied",
    );
    await pastUndo();
    assert.equal(await assets(), 0, "an undone create never lands");
    assert.deepEqual(await asset(id), before, "an undone edit never lands");
    await reopened(createEntry);
    await reopened(editEntry);
    const actions = (await trail(SAM, id)).map((e) => e.action);
    assert.ok(actions.includes("Late entry accepted"), actions.join());
    assert.ok(actions.includes("Decision undone"), actions.join());

    const again = await decide(SAM, createEntry, { kind: "accept", seen: 0 });
    assert.equal(again.outcome, "applied");
    assert.equal(await pastUndo(), 1);
    assert.equal(await assets(), 1, "accepted again, it lands once final");
    const made = await h.pool.query<{ created_by: string }>(
      "SELECT created_by FROM asset WHERE id = $1",
      [newId],
    );
    assert.equal(made.rows[0]?.created_by, PIA, "as its author's change");
  });

  it("lets only its maker undo, only within its Undo time; the first decision stands meanwhile, and it becomes final once, even after a restart", async () => {
    const id = await newAsset("Final valve");
    const before = await asset(id);
    const entry = lateId(
      await push(PIA, {
        table: "asset",
        record_id: id,
        op: "update",
        fields: { make: "Final make" },
        base: {},
        access: 7,
      }),
    );
    const decision = {
      change_id: randomUUID(),
      table: "sync_conflict",
      record_id: entry,
      op: "command" as const,
      fields: { kind: "accept", seen: before.version },
      base: {},
    };
    const first = await push(SAM, decision);
    assert.equal(first.outcome, "applied", JSON.stringify(first));
    refused(
      await decide(ADA, entry, { kind: "reject", reason: "Mine" }),
      "settled_first",
      undefined,
      "the first decision stands while it can be undone",
    );
    refused(
      await decide(ADA, entry, { kind: "undo", change_id: first.change_id }),
      "invalid",
      "undo_unavailable",
      "only its maker undoes it",
    );
    refused(
      await decide(PIA, entry, { kind: "undo", change_id: first.change_id }),
      "not_allowed",
    );
    const hold = (on: boolean) =>
      call("POST", `/api/conflicts/${entry}/undo-hold`, SAM, {
        change_id: first.change_id,
        hold: on,
      });
    const held = await hold(true);
    assert.equal(held.status, 200, await held.clone().text());
    assert.deepEqual(
      Object.keys((await held.json()) as object).sort(),
      ["held", "left_ms"],
      "its maker's device pauses the Undo time like a clash choice",
    );
    assert.equal((await hold(false)).status, 200);
    assert.equal(
      (
        await call("POST", `/api/conflicts/${entry}/undo-hold`, ADA, {
          change_id: first.change_id,
          hold: true,
        })
      ).status,
      409,
    );

    skew += REVIEW_UNDO_GRACE_MS + 1;
    const restarted = createSyncService({ pool: h.appPool, now: humNow });
    assert.equal(
      await restarted.finalizeDue(),
      1,
      "a restarted server makes it final",
    );
    assert.equal(await h.sync.finalizeDue(), 0, "final once");
    refused(
      await decide(SAM, entry, { kind: "undo", change_id: first.change_id }),
      "invalid",
      "undo_unavailable",
      "too late on Hum's clock",
    );
    const final = await asset(id);
    assert.equal(final.make, "Final make");
    assert.equal(final.version, before.version + 1);
    assert.equal(
      parseReviewRow(await pulledRow(SAM, entry))?.status,
      "resolved",
    );
    assert.equal((await pulledRow(SAM, entry))?.undo_until, null);
    assert.deepEqual(
      await push(SAM, decision),
      { ...first, replayed: true },
      "a resent decision gets its stored receipt",
    );
    assert.equal((await asset(id)).version, final.version);
    const written = await h.pool.query<{ created_by: string }>(
      `SELECT created_by FROM audit_entry
       WHERE table_name = 'asset' AND record_id = $1 AND action = 'update'`,
      [id],
    );
    assert.deepEqual(
      written.rows.map((r) => r.created_by),
      [PIA],
    );
  });

  it("opens an accepted entry again, as Hum, when its record changed before the decision was final", async () => {
    const id = await newAsset("Moving target");
    const before = await asset(id);
    const entry = lateId(
      await push(PIA, {
        table: "asset",
        record_id: id,
        op: "update",
        fields: { model: "Too late" },
        base: {},
        access: 7,
      }),
    );
    const accepted = await decide(SAM, entry, {
      kind: "accept",
      seen: before.version,
    });
    assert.equal(accepted.outcome, "applied");
    await withActor(h.pool, ADA, (tx) =>
      updateRecord(tx, "asset", id, { name: "Renamed meanwhile" }),
    );
    assert.equal(await pastUndo(), 1);
    const row = parseReviewRow(await pulledRow(SAM, entry));
    assert.equal(row?.status, "open", "nothing is overwritten unseen");
    assert.equal((await asset(id)).model, null);
    const again = (await trail(SAM, id)).find(
      (e) => e.action === "Late entry opened again",
    );
    assert.equal(again?.actorName, "Hum");
  });

  describe("a clash choice queued before access ended (#240)", () => {
    async function clash(name: string, author = PIA) {
      const id = await newAsset(name);
      await withActor(h.pool, ADA, (tx) =>
        updateRecord(tx, "asset", id, { model: "Server model" }),
      );
      const sent = await push(author, {
        table: "asset",
        record_id: id,
        op: "update",
        fields: { model: "Device model" },
        base: { model: 0 },
      });
      assert.equal(sent.outcome, "conflict", JSON.stringify(sent));
      const conflict =
        sent.outcome === "conflict" ? (sent.conflicts[0]?.id ?? "") : "";
      return {
        id,
        conflict,
        seen: (await asset(id)).field_versions.model ?? 0,
      };
    }

    async function clashRow(id: string) {
      const res = await h.pool.query<{
        status: string;
        resolution: string | null;
        resolved_by: string | null;
        resolved_change_id: string | null;
        resolved_value: unknown;
      }>(
        "SELECT status, resolution, resolved_by, resolved_change_id, resolved_value FROM sync_conflict WHERE id = $1",
        [id],
      );
      const row = res.rows[0];
      assert.ok(row);
      return row;
    }

    const choose = (
      conflict: string,
      fields: Record<string, Json>,
      access?: number,
    ) => ({
      change_id: randomUUID(),
      table: "sync_conflict",
      record_id: conflict,
      op: "command" as const,
      fields,
      base: {},
      ...(access === undefined ? {} : { access }),
    });

    it("keeps the choice once as a late entry on the record naming the value picked; Accept settles the clash with it, as its author, over a field changed since, after the Undo time", async () => {
      const { id, conflict, seen } = await clash("Late choice pump");
      const late = choose(
        conflict,
        { kind: "settle", keep: "device", seen },
        7,
      );
      const receipt = await push(PIA, late);
      const review = lateId(receipt);
      assert.deepEqual(
        await push(PIA, late),
        { ...receipt, replayed: true },
        "a resent choice gets its stored receipt",
      );
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM sync_conflict WHERE record_id = $1 AND route = 'review_queue'",
          [id],
        ),
        1,
        "one late entry, on the asset",
      );
      assert.equal((await clashRow(conflict)).status, "open");
      assert.equal((await asset(id)).model, "Server model");

      const entry = parseReviewRow(await pulledRow(SAM, review));
      assert.equal(entry?.detail, true);
      const detail = entry as ReviewDetail;
      assert.deepEqual(
        [detail.table_name, detail.record_id, detail.late_reason],
        ["asset", id, "access_ended"],
      );
      assert.equal(detail.op, "choice");
      assert.deepEqual(detail.fields, { model: "Device model" });
      assert.deepEqual(detail.choice, { field: "model", keep: "device" });
      assert.deepEqual(detail.late_was, { model: "Server model" });
      assert.equal(
        JSON.stringify(detail).includes(conflict),
        false,
        "the late entry never names the clash's id",
      );
      const marker = await pulledRow(TOM, review);
      assert.equal(parseReviewRow(marker)?.detail, false);
      assert.equal("late_choice" in (marker ?? {}), false);

      const inbox = await call("GET", `/api/sites/${site.id}/conflicts`, SAM);
      const view = (await inbox.json()) as {
        open: Array<{ row: { id: string } }>;
        review: Array<{
          row: { id: string };
          record: { current_fields: Record<string, unknown> };
        }>;
      };
      assert.equal(
        view.open.some((o) => o.row.id === conflict),
        true,
        "the clash still needs review",
      );
      assert.equal(
        view.open.some((o) => o.row.id === review),
        false,
        "the late entry adds nothing to Needs review",
      );
      assert.deepEqual(
        view.review.find((r) => r.row.id === review)?.record.current_fields,
        { model: "Server model" },
      );

      await withActor(h.pool, ADA, (tx) =>
        updateRecord(tx, "asset", id, { model: "Changed meanwhile" }),
      );
      const before = await asset(id);
      refused(
        await decide(TOM, review, { kind: "accept", seen: before.version }),
        "not_allowed",
      );
      refused(
        await decide(PIA, review, { kind: "accept", seen: before.version }),
        "not_allowed",
        undefined,
        "a Planner settles only their own clash and works no review queue",
      );
      refused(
        await decide(SAM, review, {
          kind: "accept",
          seen: before.version - 1,
        }),
        "invalid",
        "review_changed",
      );
      const first = await decide(SAM, review, {
        kind: "accept",
        seen: before.version,
      });
      assert.equal(first.outcome, "applied", JSON.stringify(first));
      assert.equal((await asset(id)).version, before.version);
      assert.equal((await clashRow(conflict)).status, "open");
      assert.equal(
        (
          await decide(SAM, review, {
            kind: "undo",
            change_id: first.change_id,
          })
        ).outcome,
        "applied",
      );
      assert.equal(
        parseReviewRow(await pulledRow(SAM, review))?.status,
        "open",
      );
      const accepted = await decide(SAM, review, {
        kind: "accept",
        seen: before.version,
      });
      assert.equal(accepted.outcome, "applied");
      const hold = (on: boolean) =>
        call("POST", `/api/conflicts/${review}/undo-hold`, SAM, {
          change_id: accepted.change_id,
          hold: on,
        });
      assert.equal((await hold(true)).status, 200);
      assert.equal((await hold(false)).status, 200);

      await pastUndo();
      const after = await asset(id);
      assert.equal(after.model, "Device model", "the picked value stands");
      assert.equal(after.version, before.version + 1);
      const settled = await clashRow(conflict);
      assert.deepEqual(
        [
          settled.status,
          settled.resolution,
          settled.resolved_by,
          settled.resolved_change_id,
          settled.resolved_value,
        ],
        ["resolved", "device", PIA, late.change_id, "Device model"],
      );
      assert.equal(
        parseReviewRow(await pulledRow(SAM, review))?.status,
        "resolved",
      );
      const written = await h.pool.query<{
        created_by: string;
        change_id: string;
      }>(
        `SELECT created_by, change_id FROM audit_entry
         WHERE table_name = 'asset' AND record_id = $1
           AND (after_value ->> 'version')::int = $2`,
        [id, after.version],
      );
      assert.deepEqual(written.rows, [
        { created_by: PIA, change_id: late.change_id },
      ]);
      refused(
        await decide(PIA, conflict, {
          kind: "undo",
          change_id: late.change_id,
        }),
        "invalid",
        "undo_unavailable",
        "the review's Undo time was the choice's Undo time",
      );
      const activity = (await trail(SAM, id)).map((e) => e.action);
      for (const kind of [
        "Late entry received",
        "Late entry accepted",
        "Conflict settled",
      ])
        assert.ok(activity.includes(kind), `${kind} in ${activity}`);
    });

    it("reopens a pending choice when its reviewer loses permission before Undo expires", async () => {
      const reviewer = await h.person("Hal Supervisor");
      await member(reviewer, ["Supervisor"]);
      tokens.set(reviewer, (await h.signIn(reviewer)).token);
      const queued = await clash("Permission changed pump");
      const review = lateId(
        await push(
          PIA,
          choose(
            queued.conflict,
            { kind: "settle", keep: "device", seen: queued.seen },
            7,
          ),
        ),
      );
      const before = await asset(queued.id);
      assert.equal(
        (
          await decide(reviewer, review, {
            kind: "accept",
            seen: before.version,
          })
        ).outcome,
        "applied",
      );
      await withActor(h.pool, ADA, async (tx) => {
        const membership = await tx.client.query<{ id: string }>(
          "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
          [reviewer, site.id],
        );
        const row = membership.rows[0];
        assert.ok(row);
        await updateRecord(tx, "site_member", row.id, { roles: ["Planner"] });
      });
      await pastUndo();
      assert.equal((await asset(queued.id)).version, before.version);
      assert.equal((await clashRow(queued.conflict)).status, "open");
      assert.equal(
        parseReviewRow(await pulledRow(SAM, review))?.status,
        "open",
      );
    });

    it("leaves the clash open on Reject, lets a settle that reaches Hum first stand, and needs the reviewer and the author to be allowed now", async () => {
      const rejected = await clash("Rejected choice pump");
      await withActor(h.pool, ADA, (tx) =>
        updateRecord(tx, "asset", rejected.id, { model: null }),
      );
      const seen = (await asset(rejected.id)).field_versions.model;
      assert.ok(seen !== undefined);
      await withActor(h.pool, ADA, (tx) =>
        updateRecord(tx, "asset", rejected.id, { model: "New model" }),
      );
      const current = (await asset(rejected.id)).field_versions.model;
      assert.ok(current !== undefined);
      const review = lateId(
        await push(
          PIA,
          choose(
            rejected.conflict,
            { kind: "settle", keep: "server", seen },
            7,
          ),
        ),
      );
      const shown = parseReviewRow(await pulledRow(PIA, review));
      assert.deepEqual(
        shown?.detail && [shown.fields, shown.choice],
        [{ model: null }, { field: "model", keep: "server" }],
        "keeping Hum's value names the value the author saw",
      );
      assert.equal(
        (
          await decide(SAM, review, {
            kind: "reject",
            reason: "Talk to Ada first",
          })
        ).outcome,
        "applied",
      );
      await pastUndo();
      assert.equal((await clashRow(rejected.conflict)).status, "open");
      const own = parseReviewRow(await pulledRow(PIA, review));
      assert.equal(own?.detail && own.reject_reason, "Talk to Ada first");
      assert.equal(
        (
          await push(
            PIA,
            choose(
              rejected.conflict,
              { kind: "settle", keep: "device", seen: current },
              0,
            ),
          )
        ).outcome,
        "applied",
        "a fresh choice settles on the direct path",
      );
      assert.equal((await asset(rejected.id)).model, "Device model");

      const raced = await clash("Raced choice pump");
      const racing = lateId(
        await push(
          PIA,
          choose(
            raced.conflict,
            {
              kind: "settle",
              keep: "corrected",
              value: "Fixed",
              seen: raced.seen,
            },
            7,
          ),
        ),
      );
      const shownRace = parseReviewRow(await pulledRow(SAM, racing));
      assert.deepEqual(shownRace?.detail && shownRace.fields, {
        model: "Fixed",
      });
      assert.equal(
        (
          await decide(SAM, racing, {
            kind: "accept",
            seen: (await asset(raced.id)).version,
          })
        ).outcome,
        "applied",
      );
      assert.equal(
        (
          await push(
            ADA,
            choose(raced.conflict, {
              kind: "settle",
              keep: "server",
              seen: raced.seen,
            }),
          )
        ).outcome,
        "applied",
        "a pending accept has written nothing, so a settle meanwhile stands",
      );
      await pastUndo();
      assert.equal((await asset(raced.id)).model, "Server model");
      assert.deepEqual(
        [
          (await clashRow(raced.conflict)).resolution,
          (await clashRow(raced.conflict)).resolved_by,
        ],
        ["server", ADA],
      );
      assert.equal(
        parseReviewRow(await pulledRow(SAM, racing))?.status,
        "open",
        "the accepted choice no longer applies, so it opens again",
      );
      refused(
        await decide(SAM, racing, {
          kind: "accept",
          seen: (await asset(raced.id)).version,
        }),
        "settled_first",
      );
      refused(
        await push(
          PIA,
          choose(
            raced.conflict,
            { kind: "settle", keep: "device", seen: raced.seen },
            7,
          ),
        ),
        "settled_first",
        undefined,
        "a late choice on a settled clash is refused as a later choice",
      );

      const LEA = await h.person("Lea Planner");
      await member(LEA, ["Planner"]);
      tokens.set(LEA, (await h.signIn(LEA)).token);
      const demoted = await clash("Demoted choice pump", LEA);
      const leas = lateId(
        await push(
          LEA,
          choose(
            demoted.conflict,
            { kind: "settle", keep: "device", seen: demoted.seen },
            7,
          ),
        ),
      );
      await withActor(h.pool, ADA, async (tx) => {
        const m = await tx.client.query<{ id: string }>(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site.id, LEA],
        );
        await updateRecord(tx, "site_member", m.rows[0]?.id ?? "", {
          roles: ["Viewer"],
        });
      });
      refused(
        await decide(SAM, leas, {
          kind: "accept",
          seen: (await asset(demoted.id)).version,
        }),
        "not_allowed",
        "author_not_allowed",
        "the author's roles now must still let them settle it",
      );
      assert.equal((await clashRow(demoted.conflict)).status, "open");
    });
  });

  it("words every late entry, decision and refusal in the site trail, never as stored (#238)", async () => {
    const entries: AuditEntryView[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const query: string = cursor ? `?cursor=${cursor}` : "";
      const res = await call("GET", `/api/sites/${site.id}/audit${query}`, ADA);
      assert.equal(res.status, 200);
      const page = (await res.json()) as AuditPage;
      entries.push(...page.entries);
      cursor = page.nextCursor;
    }
    assert.ok(entries.some((e) => e.action === "Late entry kept as note"));
    assertWordsOnly(entryValues(entries));
  });
});
