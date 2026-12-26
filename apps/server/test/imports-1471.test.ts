import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportField,
  type ImportPreview,
  type ImportReport,
  importTotal,
  parseAgentWithKey,
  parseAssetsView,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  type Role,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { MCP_TOOL_NAMES } from "../src/mcp.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import { fixtures } from "./import-fixtures/cases.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;
type Send = Record<string, unknown>;
type Answered = { status: number; body: unknown };

/** What a refused call answers, and the new preview it brings when the site changed. */
function refused({ body }: Answered) {
  assert.ok(typeof body === "object" && body !== null, JSON.stringify(body));
  assert.ok("error" in body, JSON.stringify(body));
  return {
    error: body.error,
    preview: "preview" in body ? parseImportPreview(body.preview) : null,
  };
}

const fixture = (name: string) =>
  readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url));

const HEADS: Record<string, ImportField> = {
  Name: "name",
  "Parent Location": "parent",
  "Parent Asset": "parent",
  "Location Name": "location",
  "Serial Number": "serial_number",
};

function request(
  kind: "asset" | "location",
  file: Buffer | string,
  identify: string | null = "ID",
  file_name = `${kind}s.csv`,
): Send {
  const bytes = Buffer.from(file);
  const heads = bytes.toString().split(/\r?\n/)[0]?.split(",") ?? [];
  return {
    file_name,
    file: bytes.toString("base64"),
    mapping: {
      kind,
      columns: heads.map((head) => HEADS[head] ?? null),
      identify: identify === null ? null : heads.indexOf(identify),
    },
  };
}

describe("importing one CSV file by hand (#1471)", () => {
  let h: SyncHarness;
  let ada: Headers;
  let site: string;

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: Send,
  ): Promise<Answered> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...who },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  const imports = (at = site) => `/api/sites/${at}/imports`;

  async function preview(send: Send, at = site): Promise<ImportPreview> {
    const res = await call(ada, "POST", `${imports(at)}/preview`, send);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }

  const confirm = (
    send: Send,
    digest: string,
    { id = randomUUID() as string, at = site, who = ada } = {},
  ) => call(who, "POST", imports(at), { ...send, id, digest });

  async function run(send: Send, at = site): Promise<ImportReport> {
    const res = await confirm(send, (await preview(send, at)).digest, { at });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }

  const atSite = async (table: "asset" | "location", at = site) =>
    (
      await h.pool.query(
        `SELECT * FROM ${table} WHERE site_id = $1 ORDER BY code`,
        [at],
      )
    ).rows;

  const written = async () =>
    (
      await h.pool.query(`SELECT
        (SELECT count(*) FROM asset) AS assets,
        (SELECT count(*) FROM location) AS locations,
        (SELECT count(*) FROM import_batch) AS batches,
        (SELECT count(*) FROM import_batch_row) AS rows,
        (SELECT count(*) FROM audit_entry) AS audit`)
    ).rows[0];

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  beforeEach(async () => {
    site = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
  });

  const locationFile = () =>
    request("location", fixture("atlas-location.csv"), "ID", "atlas.csv");
  const assetFile = () => request("asset", fixture("atlas-asset.csv"));

  it("brings in the location file, then the asset file, as their answer keys say", async () => {
    const first = await run(locationFile());
    assert.equal(first.number, 1);
    assert.deepEqual(first.counts, {
      new: 2,
      no_change: 0,
      skipped: 0,
      error: 0,
    });
    const [hall, bay] = await atSite("location");
    assert.equal(hall.name, "Glintkiln Hall");
    assert.equal(bay.name, "Coil Bay");
    assert.equal(bay.parent_id, hall.id);

    const second = await run(assetFile());
    assert.equal(second.number, 2);
    const key = fixtures["atlas-asset.csv"].rows;
    assert.deepEqual(
      second.outcomes.map((o) => [o.source_id, o.result]),
      key.map((row) => [row.id, row.result]),
    );
    assert.equal(importTotal(second.counts), key.length);
    const made = await atSite("asset");
    assert.deepEqual(
      made.map((a) => [a.name, a.location_id, a.serial_number, a.state]),
      [
        ["Coil pump", bay.id, "GL-001", "in_service"],
        ["Coil pump", bay.id, "GL-002", "in_service"],
        ["Quench fan", bay.id, null, "in_service"],
      ],
    );
    const errors = second.outcomes.filter((o) => o.result === "error");
    assert.deepEqual(
      errors.map((o) => [o.source_id, o.rows, o.reason]),
      [
        [
          "A3",
          [4],
          {
            code: "ambiguous",
            field: "parent",
            value: "Coil pump",
            matches: [
              { by: "source", value: "A1" },
              { by: "source", value: "A2" },
            ],
          },
        ],
        [
          "A4",
          [5],
          {
            code: "parent_error",
            value: "Sample valve",
            parent: { by: "source", value: "A3" },
          },
        ],
      ],
    );
    assert.equal(errors[0]?.cells?.[0]?.[1], "Sample valve");
  });

  it("lists the site's imports with who ran each, when and its counts, and opens each again", async () => {
    const made = await run(locationFile());
    const { status, body } = await call(ada, "GET", imports());
    assert.equal(status, 200);
    const [batch] = parseImportBatches(body);
    assert.deepEqual(batch, {
      id: made.id,
      number: 1,
      kind: "location",
      file_name: "atlas.csv",
      created_at: made.created_at,
      created_by: "Ada Admin",
      counts: made.counts,
      undone: null,
    });
    const again = await call(ada, "GET", `${imports()}/${made.id}`);
    assert.deepEqual(parseImportReport(again.body), made);
  });

  it("saves nothing until it is confirmed, whatever the preview says", async () => {
    const before = await written();
    await preview(locationFile());
    await preview(assetFile());
    assert.deepEqual(await written(), before);
  });

  it("puts the person and the batch on every record's audit entry", async () => {
    const made = await run(locationFile());
    const entries = await h.pool.query(
      `SELECT table_name, source, source_id, source_name, source_by_id,
              source_by_name, source_by_role, actor_role, created_by
       FROM audit_entry WHERE source_id = $1 ORDER BY id`,
      [made.id],
    );
    assert.deepEqual(
      entries.rows.map((r) => r.table_name),
      ["import_batch", "location", "location"],
    );
    for (const row of entries.rows)
      assert.deepEqual(
        [
          row.source,
          row.source_name,
          row.source_by_id,
          row.source_by_name,
          row.source_by_role,
          row.actor_role,
          row.created_by,
        ],
        [
          "import",
          "atlas.csv",
          h.admin,
          "Ada Admin",
          "Admin",
          "Admin",
          h.admin,
        ],
      );
    const trail = await call(
      ada,
      "GET",
      `/api/sites/${site}/audit?source=Import`,
    );
    const shown = parseAuditPage(trail.body).entries;
    assert.equal(shown.length, 2);
    assert.equal(shown[0]?.sourceBy?.name, "Ada Admin");
  });

  it("is quiet: no event, notification or mail", async () => {
    const noise = () =>
      Promise.all(
        ["hum_event", "notification", "notification_item", "mail_queue"].map(
          (table) => count(h.pool, `SELECT count(*) AS n FROM ${table}`),
        ),
      );
    const before = await noise();
    await run(locationFile());
    await run(assetFile());
    assert.deepEqual(await noise(), before);
  });

  it("raises one event, the person's own, for the next ordinary edit of an imported record", async () => {
    await run(locationFile());
    await run(assetFile());
    const [fan] = (await atSite("asset")).slice(-1);
    const events = async () =>
      (
        await h.pool.query(
          "SELECT * FROM hum_event WHERE site_id = $1 ORDER BY id",
          [site],
        )
      ).rows;
    assert.deepEqual(await events(), []);

    const edit = await call(ada, "PATCH", `/api/assets/${fan.id}`, {
      name: "Quench fan 2",
    });
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    const raised = await events();
    assert.deepEqual(
      raised.map((e) => [e.kind, e.record_id, e.actor_person_id, e.source]),
      [["asset_changed", fan.id, h.admin, "person"]],
    );
    assert.deepEqual(raised[0].changes[0].fields, {
      name: { before: "Quench fan", after: "Quench fan 2" },
    });
    const entry = await h.pool.query(
      `SELECT source, source_id, source_name FROM audit_entry
       WHERE record_id = $1 ORDER BY id DESC LIMIT 1`,
      [fan.id],
    );
    assert.deepEqual(entry.rows, [
      { source: "person", source_id: null, source_name: null },
    ]);
  });

  it("makes ordinary records: listed, printed as QR labels and synced to a phone", async () => {
    await run(locationFile());
    await run(assetFile());
    const tech = await h.person(`Tess ${randomUUID().slice(0, 6)}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: tech,
        roles: ["Technician"],
      }),
    );
    const phone = await h.device(tech, randomUUID());
    await phone.engine.syncUntilDrained();
    const held = (table: "asset" | "location") =>
      phone.store
        .records(table)
        .map((r) => r.data.name)
        .sort();
    assert.deepEqual(held("location"), ["Coil Bay", "Glintkiln Hall"]);
    assert.deepEqual(held("asset"), ["Coil pump", "Coil pump", "Quench fan"]);

    const listed = await call(ada, "GET", `/api/sites/${site}/assets`);
    assert.equal(parseAssetsView(listed.body).assets.length, 3);
    const [fan] = (await atSite("asset")).slice(-1);
    const labels = await h.app.request(
      `http://hum.test/api/sites/${site}/labels`,
      {
        method: "POST",
        headers: { "content-type": "application/json", ...ada },
        body: JSON.stringify({
          entries: [{ kind: "asset", id: fan.id, copies: 1 }],
          options: { size: "sheet", stock: "avery_5163", cut_guides: false },
          handoff: "print",
        }),
      },
    );
    assert.equal(labels.status, 200);
    assert.equal(labels.headers.get("x-hum-labels"), "1");
  });

  it("refuses the real key of an agent or integration that is Admin, HEAD included, and has no MCP tool", async () => {
    const send = locationFile();
    const { digest } = await preview(send);
    const made = await run(send);
    const saved = () =>
      count(h.pool, "SELECT count(*) AS n FROM import_batch_row");
    const before = await saved();
    for (const kind of ["agent", "integration"]) {
      const added = await call(ada, "POST", "/api/agents", {
        kind,
        name: `Import ${kind} ${randomUUID().slice(0, 6)}`,
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Admin"] }],
        company_role: null,
      });
      assert.equal(added.status, 201, JSON.stringify(added.body));
      const { key } = parseAgentWithKey(added.body).key;
      const ask = (method: string, path: string, body?: Send) =>
        h.app.request(`http://hum.test${path}`, {
          method,
          headers: callHeaders({ authorization: `Bearer ${key}` }),
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const list = await ask("GET", `/api/sites/${site}/locations`);
      assert.equal(list.status, 200, `the ${kind}'s key works`);
      for (const [method, path, body] of [
        ["GET", imports()],
        ["HEAD", imports()],
        ["GET", `${imports()}/${made.id}`],
        ["HEAD", `${imports()}/${made.id}`],
        ["POST", `${imports()}/preview`, send],
        ["POST", imports(), { ...send, id: randomUUID(), digest }],
      ] as [string, string, Send?][]) {
        const res = await ask(method, path, body);
        assert.equal(res.status, 403, `${kind} ${method} ${path}`);
        const text = await res.text();
        if (method === "HEAD") assert.equal(text, "");
        else assert.equal(JSON.parse(text).error, "person_only");
      }
    }
    assert.equal(await saved(), before);
    assert.deepEqual(
      [...MCP_TOOL_NAMES, ...MCP_READS.map((read) => read.path)].filter(
        (name) => /import/i.test(name),
      ),
      [],
    );
  });

  it("lets only an Admin of the site in, and gives nobody else a word about it", async () => {
    const other: Role[] = ["Manager", "Planner", "Supervisor"];
    const person = await h.person(`Mona ${randomUUID().slice(0, 6)}`);
    const mine = await h.createSite("Mona's plant", [person], other);
    const elsewhere = await h.createSite("Mona's other plant", []);
    const mona = h.bearer((await h.signIn(person)).token);
    const send = locationFile();
    const { digest } = await preview(send, mine.id);
    const made = await run(send, elsewhere.id);
    for (const [at, status] of [
      [mine.id, 403],
      [elsewhere.id, 404],
    ] as const) {
      const body = { ...send, id: randomUUID(), digest };
      for (const [method, path, sent] of [
        ["GET", imports(at), undefined],
        ["GET", `${imports(at)}/${made.id}`, undefined],
        ["POST", `${imports(at)}/preview`, send],
        ["POST", imports(at), body],
      ] as const)
        assert.equal((await call(mona, method, path, sent)).status, status);
    }
    assert.equal((await atSite("location", mine.id)).length, 0);
    // A batch answers at its own site only, even to an Admin of both.
    assert.equal(
      (await call(ada, "GET", `${imports(mine.id)}/${made.id}`)).status,
      404,
    );
  });

  it("a site's own Admin can import, and the trail names that role and no other they hold", async () => {
    const person = await h.person(`Sol ${randomUUID().slice(0, 6)}`);
    const plant = await h.createSite(
      "Sol's plant",
      [person],
      ["Planner", "Admin"],
    );
    const sol = h.bearer((await h.signIn(person)).token);
    const send = locationFile();
    const seen = await call(sol, "POST", `${imports(plant.id)}/preview`, send);
    const made = await confirm(send, parseImportPreview(seen.body).digest, {
      at: plant.id,
      who: sol,
    });
    assert.equal(made.status, 201);
    const roles = await h.pool.query(
      `SELECT DISTINCT actor_role, actor_company_role, source_by_role
       FROM audit_entry WHERE source_id = $1`,
      [parseImportReport(made.body).id],
    );
    assert.deepEqual(roles.rows, [
      {
        actor_role: "Admin",
        actor_company_role: false,
        source_by_role: "Admin",
      },
    ]);
  });

  it("sent twice, or by two tabs at once, it runs once", async () => {
    const send = locationFile();
    const { digest } = await preview(send);
    const id = randomUUID();
    const both = await Promise.all([
      confirm(send, digest, { id }),
      confirm(send, digest, { id }),
    ]);
    assert.deepEqual(
      both.map((r) => r.status),
      [201, 201],
    );
    const [one, two] = both.map((r) => parseImportReport(r.body));
    assert.deepEqual(one, two);

    const tab = await confirm(send, digest);
    assert.equal(tab.status, 409);
    const changed = refused(tab);
    assert.equal(changed.error, "preview_changed");
    assert.deepEqual(changed.preview?.counts, {
      new: 0,
      no_change: 2,
      skipped: 0,
      error: 0,
    });
    assert.equal((await atSite("location")).length, 2);
    const none = await confirm(send, changed.preview?.digest ?? "");
    assert.equal(refused(none).error, "nothing_new");
  });

  it("a batch id that names another import is refused", async () => {
    const made = await run(locationFile());
    const send = request("location", "ID,Name\nZ1,Yard\n");
    const { digest } = await preview(send);
    const taken = await confirm(send, digest, { id: made.id });
    assert.deepEqual([taken.status, taken.body], [409, { error: "id_taken" }]);
  });

  it("a site that changed since the preview gets a new preview, and nothing is saved", async () => {
    await run(locationFile());
    const send = assetFile();
    const { digest } = await preview(send);
    const bay = (await atSite("location")).find((l) => l.name === "Coil Bay");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "location", bay.id, { name: "Coil Bay North" }),
    );
    const before = await written();
    const stale = await confirm(send, digest);
    assert.equal(stale.status, 409);
    const changed = refused(stale);
    assert.equal(changed.error, "preview_changed");
    assert.equal(changed.preview?.counts.new, 0);
    assert.deepEqual(await written(), before);
  });

  it("a parent moved while the import runs puts everything back", async () => {
    await run(locationFile());
    await run(request("asset", "ID,Name,Location Name\nQ1,Press,Coil Bay\n"));
    const [press] = await atSite("asset");
    const [hall] = await atSite("location");
    const send = request(
      "asset",
      "ID,Name,Location Name,Parent Asset\nQ2,Guard,Coil Bay,\nQ3,Ram,Coil Bay,Press\n",
    );
    const { digest } = await preview(send);
    const before = (await written()).assets;
    let running: ReturnType<typeof confirm> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('asset:' || $1::text, 0))",
        [site],
      );
      running = confirm(send, digest);
      // The import has planned and waits here to write its first asset.
      while (
        (await count(
          h.pool,
          `SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
        )) === 0
      )
        await new Promise((done) => setTimeout(done, 5));
      await updateRecord(tx, "asset", press.id, { location_id: hall.id });
    });
    const stale = await running;
    assert.ok(stale);
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    const changed = refused(stale);
    assert.equal(changed.error, "preview_changed");
    assert.equal(
      changed.preview?.outcomes[1]?.reason?.code,
      "parent_elsewhere",
    );
    assert.equal((await written()).assets, before);
  });

  it("a different file or mapping under a confirmed digest is never written", async () => {
    const send = request("location", "ID,Name,Note\n1,Hall,Bay\n");
    const { digest } = await preview(send);
    const before = await written();
    const otherFile = request("location", "ID,Name,Note\n1,Vault,Bay\n");
    const otherMatch = {
      ...send,
      mapping: { kind: "location", columns: [null, null, "name"], identify: 0 },
    };
    for (const body of [otherFile, otherMatch, send])
      assert.equal(
        refused(await confirm(body, body === send ? "0".repeat(64) : digest))
          .error,
        "preview_changed",
      );
    assert.deepEqual(await written(), before);
  });

  it("refuses a request that isn't an import", async () => {
    const send = locationFile();
    const { mapping } = send as { mapping: { columns: unknown[] } };
    const bad: Send[] = [
      { ...send, site_id: randomUUID() },
      { ...send, file: "not base64!" },
      { ...send, file_name: " " },
      { ...send, file_name: "a\nb.csv" },
      { ...send, mapping: { ...mapping, columns: mapping.columns.slice(1) } },
      {
        ...send,
        mapping: { ...mapping, columns: mapping.columns.map(() => "name") },
      },
      { ...send, mapping: { ...mapping, columns: mapping.columns.fill(null) } },
      { ...send, mapping: { ...mapping, kind: "person" } },
      { ...send, mapping: { ...mapping, identify: 99 } },
    ];
    for (const body of bad)
      assert.equal(
        (await call(ada, "POST", `${imports()}/preview`, body)).status,
        400,
        JSON.stringify(body).slice(0, 200),
      );
    const broken = await call(ada, "POST", `${imports()}/preview`, {
      ...send,
      file: Buffer.from('ID,Name\n1,"Hall\n').toString("base64"),
    });
    assert.deepEqual(broken, {
      status: 422,
      body: { error: "file", problem: "bad_quote", row: 2 },
    });
  });

  it("matches a later file by the old number, adds only what is new and changes nothing in Hum", async () => {
    await run(locationFile());
    await run(assetFile());
    const before = await atSite("asset");
    const again = await run(
      request("asset", fixture("refresh-assets.csv"), "ID", "newer.csv"),
    );
    assert.deepEqual(
      again.outcomes.map((o) => [o.source_id, o.result]),
      [
        ["A1", "skipped"],
        ["A2", "skipped"],
        ["A6", "new"],
      ],
    );
    const now = await atSite("asset");
    assert.deepEqual(now.slice(0, before.length), before);
    assert.equal(now.length, before.length + 1);
  });

  it("another site's records and imports never touch this one", async () => {
    const other = (await h.createSite("Other plant", [])).id;
    await run(locationFile(), other);
    const here = await preview(assetFile());
    assert.equal(here.counts.new, 0, "Coil Bay is only at the other site");
    assert.equal((await run(locationFile())).counts.new, 2);
  });

  it("a kind that came in once needs its identifying column, and the same one", async () => {
    const send = (file: string, identify: string | null) =>
      request("location", file, identify);
    await run(send("Name,Ref\nHall,H1\n", null));
    const refusal = async (body: Send) =>
      (await call(ada, "POST", `${imports()}/preview`, body)).body;
    assert.deepEqual(await refusal(send("Name,Ref\nBay,B1\n", null)), {
      error: "needs_identifying_column",
    });
    assert.deepEqual(await refusal(send("Name,Ref\nHall,H1\n", "Ref")), {
      error: "imported_without_ids",
      batch: 1,
    });
    await run(send("ID,Name,Ref\n1,Dock,D1\n", "ID"));
    assert.deepEqual(await refusal(send("ID,Name,Ref\n1,Dock,D1\n", "Ref")), {
      error: "identified_by_other_column",
      batch: 2,
      column: 0,
    });
  });
});
