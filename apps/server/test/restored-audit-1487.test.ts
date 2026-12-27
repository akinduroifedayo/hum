import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createRecord, migrationFiles, withActor } from "@hum/db";
import {
  type AuditEntryView,
  roles as allRoles,
  type Role,
  sitePhotoTime,
} from "@hum/session";
import type pg from "pg";
import { createApp } from "../src/app.ts";
import { openSession } from "../src/auth.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { assertWordsOnly, csvValues, entryValues } from "./audit-words.ts";
import { restoreDatabase } from "./restore-db.ts";
import { editArchive, limits, readArchive } from "./restore-fixture.ts";
import { callHeaders, services, startSyncHarness } from "./sync-harness.ts";

const RESTORED = "Restored from an export";
const EXPORTED = "Full export made";
const MCP = "2026-07-28";

// biome-ignore lint/suspicious/noExplicitAny: answers of several routes
type Answer = any;
type Install = ReturnType<typeof install>;

/** Hum's real app on one database, called over HTTP. */
function install(pool: pg.Pool, superuser: pg.Pool) {
  const api = services(pool);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  const tokens = new Map<string, string>();
  async function send(
    who: string,
    method: string,
    path: string,
    body?: object,
    more: Record<string, string> = {},
  ): Promise<Response> {
    let token = tokens.get(who);
    if (!token) {
      const { organisation_id } = (
        await pool.query("SELECT organisation_id FROM person WHERE id=$1", [
          who,
        ])
      ).rows[0];
      token = await withActor(pool, who, (tx) =>
        openSession(tx, organisation_id, who, "phone", randomUUID()),
      );
      tokens.set(who, token);
    }
    return app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders({ authorization: `Bearer ${token}`, ...more }),
        ...(body && { body: JSON.stringify(body) }),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
  }
  async function ok(...call: Parameters<typeof send>): Promise<Answer> {
    const res = await send(...call);
    const answer = await res.json();
    assert.ok(res.status < 300, `${call[2]}: ${JSON.stringify(answer)}`);
    return answer;
  }
  return { pool, superuser, api, tokens, send, ok };
}

let dir = "";
let closers: (() => Promise<unknown>)[] = [];
let ada = "";
let ivo = "";
let organisation = "";
const sites: { id: string; zone: string }[] = [];
const people = new Map<Role, string>();
let order = "";
let was: AuditEntryView[] = [];
/** The install after both restores. */
let hum: Install;
const restores: { id: string; admin: string; at: string }[] = [];

async function trail(on: Install, who: string, site: string, query = "") {
  const entries: AuditEntryView[] = [];
  let cursor = "";
  do {
    const page = await on.ok(
      who,
      "GET",
      `/api/sites/${site}/audit?${query}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`,
    );
    entries.push(...page.entries);
    cursor = page.nextCursor ?? "";
  } while (cursor);
  return entries;
}

/** Makes a full export through Hum, as `who`, and downloads it. */
async function exportFrom(on: Install, who: string, path: string) {
  const { latest } = await on.ok(who, "GET", "/api/full-exports");
  await on.ok(who, "POST", "/api/full-exports", {
    site_id: null,
    after: latest?.id ?? null,
  });
  await on.api.fullExports.idle();
  const made = await on.ok(who, "GET", "/api/full-exports");
  assert.equal(made.latest.state, "ready");
  const file = await on.send(
    who,
    "GET",
    `/api/full-exports/${made.latest.id}/file`,
  );
  assert.equal(file.status, 200);
  await writeFile(path, new Uint8Array(await file.arrayBuffer()));
}

async function restore(path: string, admin: string): Promise<Install> {
  const check = await checkRestore(
    path,
    { version: "v1.0.0", migrations: migrationFiles() },
    limits,
  );
  assert.ok(check.ok, JSON.stringify(check));
  const db = await restoreDatabase();
  closers.push(db.close);
  const client = await db.owner.connect();
  const restoreId = randomUUID();
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId,
      admin: {
        personId: admin,
        passwordHash: await hashPassword("Sample red pin 2026!"),
      },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  restores.push({ id: restoreId, admin, at: check.manifest.made_at });
  return install(db.app, db.admin);
}

/** Gives the transaction that last wrote `order` ID 0, a restore entry's own. */
async function sameIdAsRestores(on: Install) {
  const { xid } = (
    await on.pool.query(
      "SELECT sync_txid::text AS xid FROM work_order WHERE id=$1",
      [order],
    )
  ).rows[0];
  const db = await on.superuser.connect();
  try {
    await db.query("BEGIN; SET LOCAL session_replication_role=replica");
    for (const table of ["audit_entry", "work_order", "work_order_event"])
      await db.query(
        `UPDATE ${table} SET sync_txid='0'::xid8 WHERE sync_txid=$1::xid8`,
        [xid],
      );
    await db.query("COMMIT");
  } finally {
    db.release();
  }
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-restored-audit-"));
  const h = await startSyncHarness();
  closers.push(() => h.close());
  ada = h.admin;
  ivo = await h.person("Ivo West", "Admin");
  for (const role of allRoles)
    people.set(role, await h.person(`Sample ${role}`));
  for (const zone of ["Europe/Berlin", "Asia/Tokyo"]) {
    const { id } = await h.createSite(zone, [ada, ivo], ["Admin"], zone);
    sites.push({ id, zone });
  }
  const [first] = sites;
  assert.ok(first);
  const source = install(h.appPool, h.pool);
  const location = await withActor(h.pool, ada, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: first.id,
        person_id: person,
        roles: [role],
      });
    return createRecord(tx, "location", { site_id: first.id, name: "Hall 1" });
  });
  organisation = (await h.pool.query("SELECT id FROM organisation")).rows[0].id;
  const planner = people.get("Planner") as string;
  const supervisor = people.get("Supervisor") as string;
  const made = await source.ok(
    planner,
    "POST",
    `/api/sites/${first.id}/work-orders`,
    {
      asset_id: null,
      location_id: location.id,
      title: "Replace the infeed belt",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2,
      urgency: "normal",
    },
  );
  order = made.work_order.id;
  // Two eras whose writes share an ID with each other and with both restores.
  for (const [who, reason] of [
    [supervisor, "No belt in stock"],
    [planner, "Wrong belt width"],
  ] as const) {
    await source.ok(planner, "POST", `/api/work-orders/${order}/plan`, {
      from: "approved",
    });
    await source.ok(who, "POST", `/api/work-orders/${order}/back`, {
      from: "planned",
      reason,
    });
    await sameIdAsRestores(source);
    await h.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
  }
  const zip = join(dir, "first.zip");
  await exportFrom(source, ada, zip);
  // The export is taken before its own entry is written.
  was = (await trail(source, ada, first.id)).filter(
    (e) => e.action !== EXPORTED,
  );
  // Two exports in one minute would read the same, so the first is dated back.
  const dated = await editArchive(await readArchive(zip), dir, (about) => {
    about.made_at = "2026-12-05T22:45:10.250Z";
  });
  const once = await restore(dated, ada);
  const again = join(dir, "second.zip");
  await exportFrom(once, ada, again);
  hum = await restore(again, ivo);
  await exportFrom(hum, ivo, join(dir, "third.zip"));
});
after(async () => {
  for (const close of closers.reverse()) await close();
  closers = [];
  await rm(dir, { recursive: true, force: true });
});

/** No stored name, ID, version or time as stored, in what a reader is given. */
function assertNothingLeaks(text: string) {
  for (const stored of [
    "restore_completion",
    "package_at",
    "after_value",
    "sync_txid",
    "undo_cutoff",
    "0.0.0",
    ...restores.flatMap((r) => [r.id, r.at]),
  ])
    assert.ok(!text.includes(stored), stored);
}

describe("a restore in the audit trail (#1487)", () => {
  it("shows each restore with its own Admin and its own point, on each site's clock", async () => {
    for (const { id, zone } of sites) {
      const shown = (await trail(hum, ivo, id)).filter(
        (e) => e.action === RESTORED,
      );
      assert.deepEqual(
        shown.map((e) => ({
          kind: e.kind,
          who: e.actorName,
          role: e.actorRole,
          company: e.companyRole,
          source: e.source,
          name: e.name,
          reason: e.reason,
          companyWide: e.companyWide,
          created: e.created,
          restored: e.restored,
          fields: e.fields,
        })),
        [
          ["Ivo West", restores[1]],
          ["Ada Admin", restores[0]],
        ].map(([who, r]) => ({
          kind: "Settings",
          who,
          role: "Admin",
          company: true,
          source: "Person",
          name: "Example Foods Ltd",
          reason: null,
          companyWide: true,
          created: false,
          restored: true,
          fields: [
            {
              name: "Went back to",
              before: null,
              after: sitePhotoTime((r as { at: string }).at, zone),
            },
          ],
        })),
      );
      assert.equal(
        shown[1]?.fields[0]?.after,
        zone === "Asia/Tokyo" ? "6 Dec 2026, 07:45" : "5 Dec 2026, 23:45",
      );
      assertWordsOnly(entryValues(shown));
      assertNothingLeaks(JSON.stringify(shown));
      const others = (await trail(hum, ivo, id)).filter(
        (e) => e.action !== RESTORED,
      );
      assert.ok(others.length && others.every((e) => !("restored" in e)));
    }
  });

  it("is found by the filters that find a full export, and no other", async () => {
    const site = sites[0]?.id as string;
    const actions = async (query: string) =>
      (await trail(hum, ivo, site, query))
        .map((e) => [e.action, e.actorName])
        .filter(([action]) => action === RESTORED || action === EXPORTED);
    const all = await actions("");
    assert.deepEqual(all, [
      [EXPORTED, "Ivo West"],
      [RESTORED, "Ivo West"],
      [RESTORED, "Ada Admin"],
    ]);
    assert.deepEqual(await actions("kind=Settings"), all);
    assert.deepEqual(await actions("source=Person"), all);
    assert.deepEqual(await actions("q=Example%20Foods"), all);
    assert.deepEqual(await actions(`actor=${ada}`), [[RESTORED, "Ada Admin"]]);
    for (const none of ["kind=Assets", "source=Hum", "q=restore_completion"])
      assert.deepEqual(await actions(none), [], none);
    const { activityCounts, entries } = await hum.ok(
      ivo,
      "GET",
      `/api/sites/${site}/audit?kind=Settings`,
    );
    assert.equal(activityCounts.Settings, entries.length);
  });

  it("is in the CSV once each, in words", async () => {
    for (const { id, zone } of sites) {
      const res = await hum.send(
        ivo,
        "POST",
        `/api/sites/${id}/audit/exports`,
        {
          kind: "Settings",
        },
      );
      assert.equal(res.status, 200);
      const csv = await res.text();
      const lines = csv.split("\r\n").filter((l) => l.includes(RESTORED));
      assert.equal(lines.length, 2);
      for (const [i, who] of ["Ivo West", "Ada Admin"].entries()) {
        assert.ok(lines[i]?.includes(who));
        assert.ok(
          lines[i]?.includes(
            `"Went back to","","${sitePhotoTime(restores[1 - i]?.at ?? "", zone)}"`,
          ),
          lines[i],
        );
      }
      assertWordsOnly(csvValues(csv));
      assertNothingLeaks(csv);
    }
  });

  it("leaves every earlier entry reading as it did, though their transaction IDs repeat", async () => {
    const { rows } = await hum.pool.query(
      `SELECT count(DISTINCT hum_sync_era(sync_seq))::int AS eras FROM audit_entry
       WHERE sync_txid='0'::xid8`,
    );
    assert.deepEqual(rows, [{ eras: 4 }]);
    const now = await trail(hum, ada, sites[0]?.id as string);
    const known = new Set(was.map((e) => e.id));
    assert.deepEqual(
      now.filter((e) => known.has(e.id)),
      was,
    );
    assert.deepEqual(
      now.filter((e) => e.reason).map((e) => [e.reason, e.actorName]),
      [
        ["Wrong belt width", "Sample Planner"],
        ["No belt in stock", "Sample Supervisor"],
      ],
    );
  });

  it("is read by whoever reads a full export's entry, and nobody else", async () => {
    const site = sites[0]?.id as string;
    const seen: Record<string, string> = {};
    const paths = {
      trail: `/api/sites/${site}/audit?kind=Settings`,
      activity: `/api/sites/${site}/audit?table=organisation&record=${organisation}`,
    };
    const agents = new Map<string, string>();
    for (const role of ["Admin", "Planner"]) {
      const { agent, key } = await hum.ok(ivo, "POST", "/api/agents", {
        name: `Belt Watch ${role}`,
        acts_for_id: null,
        sites: [{ site_id: site, roles: [role] }],
        company_role: null,
      });
      hum.tokens.set(agent.id, key.key);
      agents.set(`Agent with ${role}`, agent.id);
    }
    // One install holds one organisation. A second one here stands for a leak:
    // its Admin gets nothing, and its own restore shows to nobody above.
    const outsider = await withActor(hum.pool, "system:test", async (tx) => {
      const { id } = await createRecord(tx, "organisation", {
        name: "Harbour Mills",
      });
      await tx.client.query(
        `INSERT INTO audit_entry(organisation_id,table_name,record_id,action,after_value,sync_seq,created_at,created_by)
         VALUES($1,'restore_completion',$2,'restore',$3,nextval('hum_sync_seq'),clock_timestamp(),'system:test')`,
        [
          id,
          randomUUID(),
          { package_at: "2026-12-01T08:00:00.000Z", version: "0.0.0" },
        ],
      );
      const person = await createRecord(tx, "person", {
        organisation_id: id,
        name: "Noor Haddad",
        company_role: "Admin",
      });
      return person.id;
    });
    for (const [name, who] of [
      ["Admin · all sites", ivo],
      ...people,
      ...agents,
      ["Another organisation’s Admin", outsider],
    ] as const)
      for (const [place, path] of Object.entries(paths)) {
        const res = await hum.send(who, "GET", path);
        const text = await res.text();
        const entries: AuditEntryView[] = JSON.parse(text).entries ?? [];
        const n = (action: string) =>
          entries.filter((e) => e.action === action).length;
        assert.equal(n(RESTORED) > 0, n(EXPORTED) > 0, `${name} ${place}`);
        assertNothingLeaks(text);
        seen[`${name}, ${place}`] = `${res.status} ${n(RESTORED)}`;
      }
    const csv = async (who: string) =>
      (await hum.send(who, "POST", `/api/sites/${site}/audit/exports`, {}))
        .status;
    for (const role of allRoles)
      assert.equal(
        await csv(people.get(role) as string),
        role === "Manager" || role === "Admin"
          ? 200
          : role === "Requester"
            ? 404
            : 403,
        role,
      );
    const both = (trail: string, activity: string) => ({ trail, activity });
    const can = both("200 2", "200 2");
    const record = both("403 0", "200 2");
    const cannot = both("404 0", "404 0");
    const expected = Object.entries({
      "Admin · all sites": can,
      Requester: cannot,
      Viewer: record,
      Technician: record,
      "Team lead": record,
      Planner: record,
      Storekeeper: record,
      Supervisor: record,
      Manager: can,
      Admin: can,
      "Agent with Admin": can,
      "Agent with Planner": record,
      "Another organisation’s Admin": both("401 0", "401 0"),
    }).flatMap(([name, places]) =>
      Object.entries(places).map(([place, saw]) => [`${name}, ${place}`, saw]),
    );
    assert.deepEqual(seen, Object.fromEntries(expected));
    const mcp = async (who: string) => {
      const res = await hum.send(
        who,
        "POST",
        "/api/mcp",
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "list_audit_entries",
            arguments: { site_id: site, kind: "Settings" },
            _meta: {
              "io.modelcontextprotocol/protocolVersion": MCP,
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        },
        {
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": MCP,
          "mcp-method": "tools/call",
          "mcp-name": "list_audit_entries",
        },
      );
      const text = await res.text();
      assertNothingLeaks(text);
      return text.split(RESTORED).length - 1;
    };
    assert.ok((await mcp(agents.get("Agent with Admin") as string)) >= 2);
    assert.equal(await mcp(agents.get("Agent with Planner") as string), 0);
  });
});
