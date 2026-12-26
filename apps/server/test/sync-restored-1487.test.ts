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
