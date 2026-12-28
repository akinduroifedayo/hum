import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import type {
  Change,
  PullPage,
  PullResponse,
  PushResponse,
  Receipt,
} from "@hum/sync";
import { SyncEngine } from "@hum/sync/device";
import { PHOTO_PAGE_LIMIT } from "../src/sync.ts";
import {
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// A database restored into another PostgreSQL cluster keeps rows whose
// transaction IDs can be far ahead of that cluster's (#1487, Import rule 8).
// Every phone downloads its site once more, then only what changes.

const PEOPLE = ["Planner", "Technician", "Requester", "Guest"] as const;
/** More than one pull's photos, so the photo limit ends a page first. */
const PAGE = PHOTO_PAGE_LIMIT + 4;
type Person = (typeof PEOPLE)[number];
type Cursors = Record<string, string>;

let h: SyncHarness;
let site = "";
let bay = "";
let dock = "";
let packer = "";
const tokens = {} as Record<Person, string>;
/** What each person downloaded before the restore, and their cursor then. */
const original = {} as Record<Person, { rows: string[]; cursors: Cursors }>;

async function call<Answer>(
  token: string,
  path: string,
  body: unknown,
  expected: number,
): Promise<Answer> {
  const res = await h.app.request(`http://hum.test${path}`, {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.equal(res.status, expected, text);
  return JSON.parse(text) as Answer;
}

async function pull(who: Person, from: Cursors): Promise<PullPage> {
  const { pages } = await call<PullResponse>(
    tokens[who],
    "/api/sync/pull",
    { cursors: from },
    200,
  );
  const page = pages.find((p) => p.site_id === site);
  assert.ok(page);
  return page;
}

async function download(who: Person, from: Cursors = {}) {
  const pages: PullPage[] = [];
  let at = from;
  do {
    pages.push(await pull(who, at));
    at = { [site]: pages.at(-1)?.cursor ?? "" };
  } while (pages.at(-1)?.more);
  const rows = pages.flatMap((p) => p.rows);
  return { pages, rows, cursors: at };
}

const endsAtPhotoLimit = (page: PullPage) =>
  page.more &&
  page.rows.length < PAGE &&
  page.rows.filter((r) => r.table === "equipment_flag_photo").length ===
    PHOTO_PAGE_LIMIT;

async function addPhotos(tx: ActorTx, count: number): Promise<string[]> {
  const made: string[] = [];
  for (let i = 0; i < count; i++) {
    const photo = await createRecord(tx, "equipment_flag_photo", {
      site_id: site,
      data: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP////8=",
    });
    made.push(`equipment_flag_photo ${photo.id}`);
  }
  return made.sort();
}

const ids = (rows: PullPage["rows"]) =>
  rows.map(({ table, row }) => `${table} ${row.id}`).sort();

const names = (rows: PullPage["rows"]) => rows.map(({ row }) => row.name);

async function push(
  who: Person,
  change: Partial<Change>,
): Promise<Receipt | undefined> {
  const { receipts } = await call<PushResponse>(
    tokens[who],
    "/api/sync/push",
    {
      changes: [
        {
          change_id: randomUUID(),
          made_at: new Date().toISOString(),
          site_id: site,
          base: {},
          ...change,
        },
      ],
    },
    200,
  );
  return receipts[0];
}

/** Leaves the database as a restore into a new cluster does. */
async function restore(): Promise<void> {
  const { rows: tables } = await h.pool.query<{ name: string }>(
    `SELECT table_name AS name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'sync_txid'`,
  );
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const { name } of tables)
      await client.query(
        `UPDATE "${name}" SET sync_txid = (sync_txid::text::bigint + 1000000000000)::text::xid8`,
      );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
}

before(async () => {
  h = await startSyncHarness({ pageSize: PAGE });
  site = (await h.createSite("Lakeside Plant", [])).id;
  const people = {
    Planner: await h.person("Priya Nair"),
    Technician: await h.person("Tom Reyes"),
    Requester: await h.person("Rosa Diaz"),
  };
  for (const who of ["Planner", "Technician", "Requester"] as const)
    tokens[who] = (await h.signIn(people[who])).token;
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person_id] of Object.entries(people))
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    const place = (name: string) =>
      createRecord(tx, "location", { site_id: site, name });
    bay = (await place("Bay 1")).id;
    dock = (await place("Dock")).id;
    await addPhotos(tx, PAGE + PHOTO_PAGE_LIMIT);
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      name: "Case Packer CP-04",
      location_id: bay,
    });
    packer = asset.id;
  });

  const invited = await call<{
    guest: { id: string };
    link: { token: string };
  }>(
    tokens.Planner,
    `/api/sites/${site}/guests`,
    {
      name: "Kai Brandt",
      email: "kai.brandt@northside.example",
      ends_on: "2099-12-31",
    },
    201,
  );
  const joined = await call<{ token: string }>(
    "",
    `/api/links/${invited.link.token}`,
    { password: PASSWORD, client: "phone", device_id: randomUUID() },
    200,
  );
  tokens.Guest = joined.token;
  const order = await call<{ work_order: { id: string } }>(
    tokens.Planner,
    `/api/sites/${site}/work-orders`,
    {
      asset_id: packer,
      location_id: null,
      title: "Realign conveyor drive",
      work_type: "corrective",
      urgency: "normal",
    },
    201,
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "work_order", order.work_order.id, {
      assignee_ids: JSON.stringify([invited.guest.id]),
    }),
  );

  const refused = { table: "location", record_id: bay } as const;
  const changeId = randomUUID();
  const edit = await push("Technician", {
    ...refused,
    change_id: changeId,
    op: "update",
    fields: { name: "Bay One" },
    base: { name: 0 },
  });
  assert.equal(edit?.outcome, "refused", JSON.stringify(edit));
  const discarded = await push("Technician", {
    ...refused,
    op: "discard",
    fields: { change_id: changeId },
  });
  assert.equal(discarded?.outcome, "applied", JSON.stringify(discarded));

  for (const who of PEOPLE) {
    const { rows, cursors } = await download(who);
    original[who] = { rows: ids(rows), cursors };
  }
  await restore();
});
after(() => h.close());

describe("phones after a restore into a new cluster (#1487)", () => {
  for (const who of PEOPLE)
    it(`${who}: the old cursor is refused, one download sends everything, later pulls send nothing`, async () => {
      const stale = await call<{ error: string; sites: string[] }>(
        tokens[who],
        "/api/sync/pull",
        { cursors: original[who].cursors },
        400,
      );
      assert.deepEqual(stale, { error: "cursor_refused", sites: [site] });

      const first = await download(who);
      assert.ok(first.rows.length > 0);
      assert.deepEqual(ids(first.rows), original[who].rows);
      if (who === "Planner") assert.ok(first.pages.some(endsAtPhotoLimit));
      if (who === "Technician")
        assert.ok(first.rows.some((r) => r.table === "sync_refusal_ack"));

      let at = first.cursors;
      for (let i = 0; i < 2; i++) {
        const again = await download(who, at);
        assert.deepEqual(ids(again.rows), []);
        at = again.cursors;
      }
    });

  it("sends a write made during the first download, one that commits after newer ones, and new photos over two pages", async () => {
    const start = await pull("Planner", {});
    assert.equal(start.more, true);
    let at: Cursors = { [site]: start.cursor };
    const next = async () => {
      const got = await download("Planner", at);
      at = got.cursors;
      return got.rows;
    };

    // Two tables: Hum takes one location change at a site at a time.
    const rename = (
      table: "asset" | "location",
      id: string,
      name: string,
      then = async () => {},
    ) =>
      withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, table, id, { name });
        await then();
      });
    await rename("asset", packer, "Packer late", async () => {
      await rename("location", dock, "Dock new");
      const rest = names(await next());
      assert.ok(rest.includes("Dock new"));
      assert.ok(!rest.includes("Packer late"));
      assert.ok(!names(await next()).includes("Packer late"));
    });
    const { rows } = await h.pool.query<{ low: boolean }>(
      `SELECT sync_txid < (SELECT max(sync_txid) FROM location) AS low
       FROM asset WHERE id = $1`,
      [packer],
    );
    assert.equal(rows[0]?.low, true);
    assert.ok(names(await next()).includes("Packer late"));

    // A write another test file has open on this server can repeat these two.
    for (const end = Date.now() + 120_000; ; await setTimeout(100)) {
      const again = ids(await next());
      if (again.length === 0) break;
      assert.ok(Date.now() < end, "pulls kept sending unchanged rows");
      for (const id of again)
        assert.ok([`asset ${packer}`, `location ${dock}`].includes(id), id);
    }

    const added = await withActor(h.pool, h.admin, (tx) =>
      addPhotos(tx, PHOTO_PAGE_LIMIT + 1),
    );
    const later = await download("Planner", at);
    assert.ok(later.pages.some(endsAtPhotoLimit));
    assert.deepEqual(ids(later.rows), added);
  });

  it("still sends a waiting edit after the identity is written back unchanged", async () => {
    const { cursors } = await download("Planner");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", packer, { name: "Packer waiting" }),
    );
    await h.pool.query("UPDATE sync_epoch SET id = id");
    const { rows } = await download("Planner", cursors);
    assert.ok(names(rows).includes("Packer waiting"));
  });
});

describe("a phone returning to an export (#1487)", () => {
  async function version(token: string) {
    const answer = await h.app.request("/api/session", {
      headers: h.bearer(token),
    });
    assert.equal(answer.status, 200);
    const { sync_identity } = (await answer.json()) as {
      sync_identity: string;
    };
    assert.ok(sync_identity);
    return sync_identity;
  }

  it("rejects stale sync before a write, even without a session row, and distinguishes successive restores", async () => {
    const phone = await h.signIn(h.admin);
    const first = await version(phone.token);
    assert.equal(await version((await h.signIn(h.admin)).token), first);
    const guestVersion = await version(tokens.Guest);
    assert.notEqual(guestVersion, first);
    const mismatch = await h.app.request("/api/session", {
      headers: {
        ...h.bearer(phone.token),
        "x-hum-sync-identity": guestVersion,
      },
    });
    assert.equal(mismatch.status, 401);
    assert.deepEqual(await mismatch.json(), { error: "signed_out" });
    for (const identity of [
      first,
      guestVersion,
      `${"0".repeat(64)}.${"1".repeat(64)}`,
    ]) {
      const anonymous = await h.app.request("/api/session", {
        headers: { "x-hum-sync-identity": identity },
      });
      assert.equal(anonymous.status, 401);
      assert.deepEqual(await anonymous.json(), { error: "signed_out" });
    }
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM sync_epoch",
    );
    assert.equal(first.includes(rows[0]?.id ?? ""), false);
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const second = await version(phone.token);
    assert.notEqual(second, first);
    for (const identity of [
      guestVersion,
      `${"0".repeat(64)}.${"1".repeat(64)}`,
    ]) {
      const other = await h.app.request("/api/session", {
        headers: {
          ...h.bearer(phone.token),
          "x-hum-sync-identity": identity,
        },
      });
      assert.equal(other.status, 401);
      assert.deepEqual(await other.json(), { error: "signed_out" });
    }
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const third = await version(phone.token);
    assert.notEqual(third, first);
    assert.notEqual(third, second);
    for (const token of [phone.token, "x".repeat(43)]) {
      for (const identity of [first, second]) {
        const answer = await h.app.request("/api/sync/push", {
          method: "POST",
          headers: {
            ...h.bearer(token),
            "content-type": "application/json",
            "x-hum-sync-identity": identity,
          },
          body: JSON.stringify({ changes: [] }),
        });
        assert.equal(answer.status, 401);
        assert.deepEqual(await answer.json(), {
          error: "session_ended",
          restored: true,
        });
      }
    }
  });

  it("says nothing is restored while Hum has no organisation", async () => {
    const phone = await h.signIn(h.admin);
    const copied = await version(phone.token);
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const told = async () => {
      const answer = await h.app.request("/api/session", {
        headers: { ...h.bearer(phone.token), "x-hum-sync-identity": copied },
      });
      return [answer.status, await answer.json()];
    };
    const removed = (at: string) =>
      withActor(h.pool, h.admin, (tx) =>
        tx.client.query(`UPDATE organisation SET deleted_at = ${at}`),
      );
    const restored = [401, { error: "session_ended", restored: true }];
    assert.deepEqual(await told(), restored);
    await removed("now()");
    assert.deepEqual(await told(), [401, { error: "signed_out" }]);
    await removed("NULL");
    assert.deepEqual(await told(), restored);
  });

  it("does not grant a guest or technician a planner's edit with future stamps", async () => {
    for (const who of ["Guest", "Technician"] as const) {
      const receipt = await push(who, {
        table: "location",
        record_id: bay,
        op: "update",
        before_restore: true,
        access: 99,
        base: { name: 99 },
        fields: { name: "Restricted edit" },
      });
      assert.equal(receipt?.outcome, "refused");
    }
    const { rows } = await h.pool.query(
      "SELECT name FROM location WHERE id=$1",
      [bay],
    );
    assert.deepEqual(rows, [{ name: "Bay 1" }]);
  });

  it("keeps a queued move and remove from overwriting restored records", async () => {
    const remove = await push("Planner", {
      table: "location",
      record_id: bay,
      op: "remove",
      fields: {},
      before_restore: true,
    });
    assert.equal(remove?.outcome, "refused");
    const move = await push("Planner", {
      table: "asset",
      record_id: packer,
      op: "command",
      before_restore: true,
      fields: {
        kind: "move",
        from: { location_id: bay, parent_id: null },
        to: { location_id: dock, parent_id: null },
      },
    });
    assert.equal(move?.outcome, "refused");
    assert.equal(
      (
        await h.pool.query("SELECT location_id FROM asset WHERE id=$1", [
          packer,
        ])
      ).rows[0]?.location_id,
      bay,
    );
  });

  for (const timing of ["before", "after"]) {
    it(`settles only explicit discard and resend decisions made ${timing} a restore`, async () => {
      const d = await h.device(h.admin, `refused-${timing}`);
      d.store.beginSession(await version(d.token));
      await d.engine.syncUntilDrained();
      const create = (name: string) =>
        d.store.create("location", site, { name });
      const drop = create("Discarded");
      const fix = create("Uncorrected");
      const keep = create("Waiting for a person");
      // The restored database predates all three refusals.
      d.store.applyReceipts(
        [drop, fix, keep].map(({ change_id }) => ({
          change_id,
          outcome: "refused",
          reason: "not_allowed",
        })),
      );
      const choose = () => {
        d.store.discard(drop.change_id);
        d.store.resend(fix.change_id, { name: `Corrected ${timing}` });
      };
      if (timing === "before") choose();
      await h.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
      d.store.beginSession(await version(d.token));
      d.restart();
      if (timing === "after") {
        await d.engine.syncUntilDrained();
        assert.equal(d.store.notApplied().length, 3);
        choose();
      }
      await d.engine.syncUntilDrained();
      assert.deepEqual(
        d.store.notApplied().map((x) => x.change.change_id),
        [keep.change_id],
      );
      const ids = [drop, fix, keep];
      assert.deepEqual(
        (
          await h.pool.query("SELECT name FROM location WHERE id=ANY($1)", [
            ids.map((x) => x.record_id),
          ])
        ).rows,
        [{ name: `Corrected ${timing}` }],
      );
      assert.equal(
        (
          await h.pool.query(
            "SELECT 1 FROM sync_change WHERE change_id=ANY($1)",
            [ids.map((x) => x.change_id)],
          )
        ).rowCount,
        0,
      );
    });
  }

  it("does not let a restored decision claim another person or device's refusal", async () => {
    const d = await h.device(h.admin, "other-device");
    const source = d.store.create("location", site, {
      name: "Bad",
      unwritable: true,
    });
    const refused = await d.transport.push({
      changes: d.store.unansweredChanges(1),
    });
    assert.equal(refused.receipts[0]?.outcome, "refused");
    const other = await h.signIn(h.admin);
    for (const token of [tokens.Planner, other.token]) {
      const decision: Change = {
        table: "location",
        site_id: site,
        record_id: source.record_id,
        change_id: randomUUID(),
        op: "discard",
        base: {},
        fields: { change_id: source.change_id },
        made_at: new Date().toISOString(),
        before_restore: true,
      };
      const result = await h.httpTransport(token).push({
        changes: [
          decision,
          {
            ...decision,
            op: "create",
            change_id: randomUUID(),
            resends: source.change_id,
            fields: { name: "Hijacked" },
          },
        ],
      });
      assert.deepEqual(
        result.receipts.map((r) => r.outcome),
        ["refused", "refused"],
      );
    }
    d.store.applyReceipts(refused.receipts);
    d.store.discard(source.change_id);
    await d.engine.syncUntilDrained();
    assert.deepEqual(d.store.notApplied(), []);
  });

  it("pulls all sites before retrying unanswered edits, including an existing receipt and matching or newer bases", async () => {
    const other = await h.createSite("Orchard", []);
    const d = await h.device(h.admin, "returning");
    const originalIdentity = await version(d.token);
    d.store.beginSession(originalIdentity);
    await d.engine.syncUntilDrained();
    const first = d.store.create("location", site, { name: "North Dock" });
    const second = d.store.create("location", other.id, { name: "East Dock" });
    await d.engine.syncUntilDrained();
    const confirmed = d.store.create("location", site, { name: "Later" });
    // Its confirmation came after the export. Only the phone has it.
    d.store.applyReceipts([
      {
        change_id: confirmed.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: { name: 1 },
        conflicts: [],
      },
    ]);
    const unanswered = d.store.create("location", site, { name: "Waiting" });
    const lost = await d.transport.push({
      changes: d.store.unansweredChanges(1),
    });
    assert.equal(lost.receipts[0]?.outcome, "applied");
    const offline = d.store.create("location", site, { name: "Offline bay" });
    const equal = d.store.update("location", first.record_id, {
      name: "Changed north",
    });
    // Only this phone saw a later version on the old server.
    d.store.applyPull({
      sites: Object.keys(d.store.cursors()),
      pages: [
        {
          site_id: other.id,
          cursor: "old",
          more: false,
          rows: [
            {
              table: "location",
              row: {
                id: second.record_id,
                site_id: other.id,
                version: 9,
                field_versions: { name: 9 },
                name: "Later east",
              },
            },
          ],
        },
      ],
    });
    const newer = d.store.update("location", second.record_id, {
      name: "Changed east",
    });
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    // The old session is still open on the phone until its next answer.
    const matching = d.store.update("location", second.record_id, {
      name: "East Dock",
    });
    const afterRebase = d.store.update("location", second.record_id, {
      name: "Last east",
    });
    const pending = d.store.unansweredChanges(50);
    assert.equal(
      pending.find((c) => c.change_id === afterRebase)?.base.name,
      9,
    );
    const old = await h.app.request("/api/sync/push", {
      method: "POST",
      headers: {
        ...h.bearer(d.token),
        "x-hum-sync-identity": originalIdentity,
        "content-type": "application/json",
      },
      body: JSON.stringify({ changes: pending }),
    });
    assert.equal(old.status, 401);
    assert.deepEqual(await old.json(), {
      error: "session_ended",
      restored: true,
    });
    assert.equal(
      (
        await h.pool.query(
          "SELECT change_id FROM sync_change WHERE change_id = ANY($1)",
          [[equal, newer, matching, afterRebase]],
        )
      ).rowCount,
      0,
    );
    const next = await h.auth.signIn({
      email: "ada@example.test",
      password: PASSWORD,
      client: "phone",
      device_id: d.id,
    });
    assert.ok(next.ok);
    assert.equal(next.view.sync_identity, await version(next.token));
    assert.ok(next.view.sync_identity);
    d.store.beginSession(next.view.sync_identity);
    assert.deepEqual(d.store.cursors(), {});
    assert.equal(d.store.record("location", confirmed.record_id), undefined);
    d.restart();
    const http = h.httpTransport(next.token);
    let complete = false;
    const engine = new SyncEngine(d.store, {
      async pull(request) {
        const answer = await http.pull(request);
        complete = answer.pages.every((p) => !p.more);
        return answer;
      },
      async push(request) {
        assert.ok(complete);
        assert.ok(request.changes.every((c) => c.before_restore));
        assert.ok(d.store.cursors()[other.id]);
        assert.ok(d.store.cursors()[site]);
        assert.ok(
          !request.changes.some((c) => c.change_id === confirmed.change_id),
        );
        const [answer, retry] = await Promise.all([
          http.push(request),
          http.push(request),
        ]);
        for (const { change_id: id } of request.changes) {
          if (id === unanswered.change_id) continue;
          const replies = [answer, retry].map((r) =>
            r.receipts.find((c) => c.change_id === id),
          );
          assert.equal(replies.filter((r) => r?.replayed).length, 1);
        }
        return answer;
      },
    });
    assert.equal(await engine.push(), true);
    const receipt = (id: string) =>
      d.store.outbox().find((e) => e.change.change_id === id)?.receipt;
    assert.equal(receipt(unanswered.change_id)?.replayed, true);
    assert.equal(receipt(offline.change_id)?.outcome, "applied");
    assert.equal(receipt(matching)?.outcome, "applied");
    const rebased = d.store
      .outbox()
      .find((e) => e.change.change_id === afterRebase)?.change;
    assert.ok(rebased?.before_restore);
    assert.notEqual(rebased.base.name, 9);
    for (const id of [equal, newer, afterRebase])
      assert.equal(receipt(id)?.outcome, "conflict");
    const result = await h.pool.query(
      `SELECT (SELECT count(*)::int FROM sync_change WHERE change_id = ANY($1)) AS receipts,
      (SELECT count(*)::int FROM sync_conflict WHERE change_id = ANY($1)) AS conflicts`,
      [
        [
          equal,
          newer,
          matching,
          afterRebase,
          unanswered.change_id,
          offline.change_id,
        ],
      ],
    );
    assert.deepEqual(result.rows, [{ receipts: 6, conflicts: 3 }]);
    assert.ok(await engine.pull());
    assert.equal(d.store.restorePending(), false);
    assert.equal(d.store.record("location", confirmed.record_id), undefined);
    assert.equal(
      d.store.record("location", offline.record_id)?.data.name,
      "Offline bay",
    );
    assert.equal(
      d.store.record("location", first.record_id)?.data.name,
      "North Dock",
    );
    assert.equal(
      d.store.record("location", second.record_id)?.data.name,
      "East Dock",
    );
  });
});
