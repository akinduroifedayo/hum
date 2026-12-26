import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportField,
  type ImportPreview,
  type ImportReport,
  type ImportSelection,
  importTotal,
  parseAgentWithKey,
  parseAssetsView,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  parseImportSources,
  type Role,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { MCP_TOOL_NAMES } from "../src/mcp.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import { asked, from, needed, takingSuggestions } from "./import-answers.ts";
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
    problem: "problem" in body ? body.problem : null,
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

  const answering = new Map<string, ReturnType<typeof takingSuggestions>>();
  const answersAt = (at: string) => {
    const made =
      answering.get(at) ??
      takingSuggestions((send) =>
        call(ada, "POST", `${imports(at)}/preview`, send),
      );
    answering.set(at, made);
    return made;
  };
  async function preview(send: Send, at = site): Promise<ImportPreview> {
    const res = await answersAt(at).preview(send);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }

  const confirm = (
    send: Send,
    digest: string,
    { id = randomUUID() as string, at = site, who = ada } = {},
  ) =>
    call(who, "POST", imports(at), {
      ...answersAt(at).sent(send),
      id,
      digest,
    });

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

  const part = (
    name: string,
    send: Send,
    header_row = 1,
    answer: { continues?: string | null } = {},
  ) => ({
    file_name: name,
    file: send.file,
    sources: [{ sheet: null, header_row, mappings: [send.mapping], ...answer }],
  });
  const bundle = () => ({
    files: [
      part("atlas-asset.csv", assetFile()),
      part(
        "duplicate-assets.csv",
        request("asset", fixture("duplicate-assets.csv")),
      ),
      part("atlas-location.csv", locationFile()),
    ],
  });

  it("reads an Admin's workbook without saving and refuses legacy files", async () => {
    const before = await written();
    const read = (file_name: string) =>
      call(ada, "POST", imports() + "/read", {
        file_name,
        file: fixture("plant-review.xlsx").toString("base64"),
      });
    const result = await read("plant.xlsx");
    assert.deepEqual(
      parseImportSources(result.body).map((s: { name: string }) => s.name),
      ["plant.xlsx › People", "plant.xlsx › Mixed"],
    );
    assert.equal(refused(await read("old.xls")).problem, "xls");
    assert.deepEqual(await written(), before);
  });

  it("one preview, one id and one report retain both rows of identical and conflicting records", async () => {
    const send = bundle();
    const p = await preview(send);
    assert.deepEqual(p.counts, {
      new: 4,
      error: 3,
      refreshed: 0,
      no_change: 0,
      left_out: 0,
      skipped: 0,
    });
    const id = randomUUID();
    const first = await confirm(send, p.digest, { id });
    assert.equal(first.status, 201);
    const report = parseImportReport(first.body);
    assert.deepEqual(
      parseImportReport((await confirm(send, p.digest, { id })).body),
      report,
    );
    const a1 = report.outcomes.find((o) => o.source_id === "A1");
    assert.deepEqual(a1?.origins, [
      { source: "atlas-asset.csv", row: 2 },
      { source: "duplicate-assets.csv", row: 2 },
    ]);
    const a2 = report.outcomes.find((o) => o.source_id === "A2");
    assert.equal(a2?.reason?.code, "rows_differ");
    assert.equal(a2?.cells?.length, 2);
    assert.equal((await atSite("asset")).length, 2);
    assert.equal((await atSite("location")).length, 2);
    assert.equal((await preview(send)).counts.no_change, 4);
    const audit = await h.pool.query(
      "SELECT table_name,source_name FROM audit_entry WHERE source_id=$1 AND table_name IN ('asset','location') ORDER BY table_name",
      [id],
    );
    assert.deepEqual(
      audit.rows.map((r) => r.source_name),
      [
        "atlas-asset.csv",
        "atlas-asset.csv",
        "atlas-location.csv",
        "atlas-location.csv",
      ],
    );
    const refused = await call(ada, "POST", `${imports()}/preview`, {
      files: [
        part(
          "other.csv",
          request("asset", "Name,Location Name\nCooler,Coil Bay", null),
        ),
      ],
    });
    assert.deepEqual(refused.body, {
      error: "needs_identifying_column",
      source: "other.csv",
      kind: "asset",
    });
  });

  it("uses the chosen header and links assets to one repeated location in a mixed sheet", async () => {
    const file = Buffer.from(
      "Mill log\n\nPlace,Machine\nDock,Arm\nDock,Lathe",
    ).toString("base64");
    const send = {
      files: [
        {
          file_name: "mill.csv",
          file,
          sources: [
            {
              sheet: null,
              header_row: 3,
              mappings: [
                { kind: "asset", columns: [null, "name"], identify: 1 },
                { kind: "location", columns: ["name", null], identify: 0 },
              ],
            },
          ],
        },
      ],
    };
    type Answer = Pick<ImportSelection, "continues" | "system">;
    const rooms = (id: string, answer?: Answer) =>
      part("rooms.csv", request("location", `ID,Name\n${id},Dock`), 1, answer);
    const withDock = (id: string, answer?: Answer, first: Answer = {}) => ({
      files: [
        ...send.files.map((f) => ({
          ...f,
          sources: f.sources.map((s) => ({ ...s, ...first })),
        })),
        rooms(id, answer),
      ],
    });
    assert.equal((await preview(withDock("Dock"))).counts.new, 3);
    assert.equal((await preview(withDock("L1"))).counts.new, 4);
    const report = await run(send);
    assert.equal(report.counts.new, 3);
    assert.deepEqual(report.outcomes[0]?.rows, [4, 5]);
    const same = { continues: report.id };
    assert.equal(
      (await preview(withDock("Dock", same, same))).counts.no_change,
      3,
    );
    // Beside a file of the first system, one of a new system says so by a key.
    for (const answer of [undefined, { continues: null }])
      assert.equal(
        refused(
          await call(
            ada,
            "POST",
            `${imports()}/preview`,
            withDock("L1", answer, same),
          ),
        ).error,
        "sources_needed",
      );
    const own = { continues: null, system: "rooms" };
    assert.equal((await preview(withDock("L1", own, same))).counts.new, 1);
    const alone = { files: [rooms("L1", { continues: null })] };
    assert.equal((await preview(alone)).counts.new, 1);
    const [dock] = await atSite("location");
    assert.deepEqual(
      (await atSite("asset")).map((a) => a.location_id),
      [dock.id, dock.id],
    );
  });

  it("a changed site invalidates the whole set", async () => {
    const p = await preview(bundle());
    await run(locationFile());
    const before = await written();
    // It needs an answer now, and one it gets doesn't make the old preview hold.
    assert.equal(
      refused(await confirm(bundle(), p.digest)).error,
      "sources_needed",
    );
    const send = bundle();
    await preview(send);
    const result = await confirm(send, p.digest);
    assert.equal(refused(result).error, "preview_changed");
    assert.equal(refused(result).preview?.counts.no_change, 2);
    assert.deepEqual(await written(), before);
  });

  it("checks the row budget across files", async () => {
    const send = {
      files: ["a.csv", "b.csv"].map((name) =>
        part(name, request("location", "ID,Name\n" + "1,Room\n".repeat(1001))),
      ),
    };
    assert.equal(
      refused(await call(ada, "POST", `${imports()}/preview`, send)).problem,
      "too_many_rows",
    );
  });

  const source = "plant-review.xlsx › Mixed";
  const mixed = (target?: unknown, answer: { continues?: null } = {}) => {
    const choices = [
      ["Location", "location"],
      ["Asset", "asset"],
      ["Meter", "left_out"],
      ["PM", "left_out"],
    ].map(([value, kind]) => ({ value, kind }));
    return {
      file_name: "plant-review.xlsx",
      file: fixture("plant-review.xlsx").toString("base64"),
      sources: [
        {
          sheet: "Mixed",
          header_row: 1,
          split: { column: 0, choices },
          mappings: ["location", "asset"].map((kind) => ({
            kind,
            identify: 1,
            columns: [null, "name", null, null, null],
          })),
          ...(target ? { placements: [{ row: 3, target }] } : {}),
          ...answer,
        },
      ],
    };
  };
  it("splits Mixed before mapping, places only the missing asset and retains the full report", async () => {
    const before = await preview({ files: [mixed()] });
    assert.deepEqual(before.counts, {
      new: 1,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
      left_out: 2,
      error: 1,
    });
    assert.equal(
      before.outcomes.find((o) => o.name === "Resin tumbler")?.reason?.code,
      "location_missing",
    );
    const omit = await preview({ files: [mixed("left_out")] });
    assert.equal(omit.counts.left_out, 3);
    const target = { source, row: 2 };
    const send = { files: [mixed(target)] };
    const p = await preview(send);
    assert.notEqual(p.digest, before.digest);
    assert.equal(p.counts.new, 2);
    assert.equal(importTotal(p.counts), 4);
    const report = await run(send);
    assert.deepEqual(
      report.sources?.[0]?.split,
      send.files[0]?.sources[0]?.split,
    );
    assert.deepEqual(
      report.sources?.find((s) => s.mapping?.kind === "asset")?.placements,
      [{ row: 3, target }],
    );
    assert.deepEqual(
      report.outcomes.map((o) => [
        o.name,
        o.kind,
        o.result,
        !!o.record_id,
        o.origins,
      ]),
      [
        ["Resin Annex", "location", "new", true, [{ source, row: 2 }]],
        ["Resin tumbler", "asset", "new", true, [{ source, row: 3 }]],
        ["Meter", undefined, "left_out", false, [{ source, row: 4 }]],
        ["PM", undefined, "left_out", false, [{ source, row: 5 }]],
      ],
    );
    assert.equal(
      (await atSite("asset"))[0].location_id,
      (await atSite("location"))[0].id,
    );
    const reopened = await call(ada, "GET", imports() + "/" + report.id);
    assert.deepEqual(parseImportReport(reopened.body), report);
    assert.equal(
      parseImportBatches((await call(ada, "GET", imports())).body)[0]?.counts
        .left_out,
      2,
    );
  });

  it("refuses incomplete, invented or unsupported split decisions and bogus placements", async () => {
    type Answer = Omit<
      ReturnType<typeof mixed>["sources"][number],
      "placements"
    > & { placements?: unknown };
    for (const edit of [
      (s: Answer) => s.split.choices.pop(),
      (s: Answer) => s.split.choices.push({ value: "Other", kind: "location" }),
      (s: Answer) =>
        s.split.choices.splice(0, 1, { value: "Location", kind: "thing" }),
      (s: Answer) =>
        s.split.choices.splice(2, 1, { value: "Meter", kind: "asset" }),
      (s: Answer) =>
        s.split.choices.splice(3, 1, { value: "PM", kind: "location" }),
      (s: Answer) => s.mappings.pop(),
      (s: Answer) => (s.split.column = 8),
      (s: Answer) => (s.placements = [{ row: 2, target: "left_out" }]),
      (s: Answer) => (s.placements = [{ row: 3, target: { source, row: 3 } }]),
    ]) {
      const f = mixed();
      assert.ok(f.sources[0]);
      edit(f.sources[0]);
      assert.deepEqual(
        (await call(ada, "POST", imports() + "/preview", { files: [f] })).body,
        { error: "bad_request" },
        String(edit),
      );
    }
  });

  it("a left-out or errored location blocks its dependent, with no record id for errors", async () => {
    const excluded = await preview({ files: [mixed({ source, row: 4 })] });
    assert.equal(excluded.outcomes[1]?.reason?.code, "parent_error");
    const rooms = part(
      "rooms.csv",
      request("location", "ID,Name,Parent Location\n1,Bay,Absent"),
    );
    const report = await run({
      files: [rooms, mixed({ source: "rooms.csv", row: 2 })],
    });
    assert.equal(
      report.outcomes.find((o) => o.kind === "asset")?.reason?.code,
      "parent_error",
    );
    assert.ok(
      report.outcomes.every((o) => !!o.record_id === (o.result === "new")),
    );
  });

  it("keeps the same plan in every order of a split source and two other files", async () => {
    const machine = mixed({ source, row: 2 });
    const hall = part("rooms.csv", request("location", "ID,Name\nQ1,Quay"));
    const fan = part(
      "fans.csv",
      request("asset", "ID,Name,Location Name\nQ2,Fan,Quay"),
    );
    const files = [machine, hall, fan];
    const expected = await preview({ files });
    assert.equal(expected.counts.new, 4);
    for (const order of [files, [...files].reverse()]) {
      for (let i = 0; i < 3; i++) {
        const actual = await preview({
          files: [...order.slice(i), ...order.slice(0, i)],
        });
        assert.deepEqual(actual.outcomes, expected.outcomes);
      }
    }
  });

  it("ignores placements on an asset with its own location but still validates target rows", async () => {
    const hall = part("rooms.csv", request("location", "ID,Name\nQ1,Quay"));
    const fan = part(
      "fans.csv",
      request("asset", "ID,Name,Location Name\nQ2,Fan,Quay"),
    );
    const placed = (target: unknown) => ({
      files: [
        hall,
        {
          ...fan,
          sources: fan.sources.map((s) => ({
            ...s,
            placements: [{ row: 2, target }],
          })),
        },
      ],
    });
    const p = await preview(placed("left_out"));
    assert.deepEqual(
      p.outcomes,
      (await preview({ files: [hall, fan] })).outcomes,
    );
    assert.equal(p.outcomes[1]?.location, "Quay");
    assert.equal(
      refused(
        await call(
          ada,
          "POST",
          `${imports()}/preview`,
          placed({ source: "fans.csv", row: 2 }),
        ),
      ).error,
      "bad_request",
    );
  });

  it("a location from another site is indistinguishable from an unknown id", async () => {
    const other = (await h.createSite("Other quay", [])).id;
    await run(locationFile(), other);
    const [away] = await atSite("location", other);
    const unknown = await preview({ files: [mixed({ id: randomUUID() })] });
    const foreign = await preview({ files: [mixed({ id: away.id })] });
    assert.equal(unknown.outcomes[1]?.reason?.code, "location_missing");
    assert.deepEqual(foreign.outcomes, unknown.outcomes);
    assert.deepEqual(foreign.locations, []);
    assert.deepEqual(foreign.counts, unknown.counts);
  });

  it("replans a placement after another import creates the same asset", async () => {
    await run(request("location", "ID,Name\nL1,Hall"));
    const [hall] = await atSite("location");
    const [batch] = parseImportBatches(
      (await call(ada, "GET", imports())).body,
    );
    const upload = part(
      "press.csv",
      request("asset", "ID,Name,Location Name\nA1,Press,\nA2,Fan,Hall"),
      1,
      { continues: batch?.id },
    );
    const send = {
      files: [
        {
          ...upload,
          sources: upload.sources.map((s) => ({
            ...s,
            placements: [{ row: 2, target: { id: hall.id } }],
          })),
        },
      ],
    };
    const first = await preview(send);
    assert.equal(first.counts.new, 2);
    assert.equal(first.outcomes[0]?.location, "Hall");
    await run(request("asset", "ID,Name,Location Name\nA1,Press,Hall"));
    const before = await written();
    const id = randomUUID();
    const stale = await confirm(send, first.digest, { id });
    assert.equal(
      refused(stale).error,
      "preview_changed",
      JSON.stringify(stale.body),
    );
    assert.deepEqual(await written(), before);
    const next = await preview(send);
    assert.deepEqual(refused(stale).preview, next);
    assert.equal(next.counts.new, 1);
    assert.equal(next.counts.no_change, 1);
    const saved = await confirm(send, next.digest, { id });
    assert.equal(saved.status, 201);
    assert.deepEqual(parseImportReport(saved.body).counts, next.counts);
    assert.equal((await atSite("asset")).length, 2);
  });

  it("a placement uses this site's exact id and a vanished target cancels confirmation", async () => {
    await run(request("location", "ID,Name\n1,Hall"));
    const [hall] = await atSite("location");
    const send = { files: [mixed({ id: hall.id }, { continues: null })] };
    const p = await preview(send);
    assert.equal(p.outcomes[1]?.location, "Hall");
    await withActor(h.pool, h.admin, async (tx) => {
      await removeRecord(tx, "location", hall.id);
    });
    const before = await written();
    const stale = await confirm(send, p.digest);
    assert.equal(refused(stale).error, "preview_changed");
    assert.equal(
      refused(stale).preview?.outcomes[1]?.reason?.code,
      "location_missing",
    );
    assert.deepEqual(await written(), before);
    const again = await preview(send);
    assert.equal(again.digest, refused(stale).preview?.digest);
    assert.equal((await confirm(send, again.digest)).status, 201);
  });
  it("previews every Mixed row as the chosen kind regardless of Record kind", async () => {
    const before = await written();
    const names = [
      "Resin Annex",
      "Resin tumbler",
      "Tumbler cycles",
      "Tumbler review",
    ];
    for (const kind of ["asset", "location"]) {
      const result = await preview({
        files: [
          {
            file_name: "plant-review.xlsx",
            file: fixture("plant-review.xlsx").toString("base64"),
            sources: [
              {
                sheet: "Mixed",
                header_row: 1,
                mappings: [
                  {
                    kind,
                    identify: 1,
                    columns: [null, "name", null, null, null],
                  },
                ],
              },
            ],
          },
        ],
      });
      assert.deepEqual(
        result.outcomes.map((o) => [
          o.name,
          o.result,
          o.reason?.code,
          o.origins,
        ]),
        names.map((name, i) => [
          name,
          kind === "asset" ? "error" : "new",
          kind === "asset" ? "location_missing" : undefined,
          [{ source: "plant-review.xlsx › Mixed", row: i + 2 }],
        ]),
      );
    }
    assert.deepEqual(await written(), before);
  });

  it("accepts a 4 MiB CSV through both read and preview", async () => {
    const notes = "a".repeat(4096);
    const csv =
      "ID,Name,Notes\n" +
      Array.from(
        { length: 1024 },
        (_, i) => i + ",Dock " + i + "," + notes,
      ).join("\n");
    const upload = part("yards.csv", request("location", csv));
    const read = await call(ada, "POST", imports() + "/read", {
      file_name: upload.file_name,
      file: upload.file,
    });
    assert.equal(read.status, 200);
    assert.equal(parseImportSources(read.body)[0]?.rows[1024]?.cells[2], notes);
    assert.equal((await preview({ files: [upload] })).counts.new, 1024);
  });

  it("brings in the location file, then the asset file, as their answer keys say", async () => {
    const first = await run(locationFile());
    assert.equal(first.number, 1);
    assert.deepEqual(first.counts, {
      new: 2,
      refreshed: 0,
      no_change: 0,
      left_out: 0,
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
        ["GET", `/api/sites/${site}/import-matches`],
        ["HEAD", `/api/sites/${site}/import-matches`],
        [
          "POST",
          `/api/sites/${site}/import-matches`,
          { id: randomUUID(), name: null },
        ],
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
        ["GET", `/api/sites/${at}/import-matches`, undefined],
        [
          "POST",
          `/api/sites/${at}/import-matches`,
          { id: randomUUID(), name: null },
        ],
        ["POST", `${imports(at)}/read`, send],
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

    assert.equal(refused(await confirm(send, digest)).error, "sources_needed");
    await preview(send);
    const tab = await confirm(send, digest);
    assert.equal(tab.status, 409);
    const changed = refused(tab);
    assert.equal(changed.error, "preview_changed");
    assert.deepEqual(changed.preview?.counts, {
      new: 0,
      refreshed: 0,
      no_change: 2,
      left_out: 0,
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

  for (const multi of [false, true])
    it(
      "a parent moved while the import runs puts everything back" +
        (multi ? " across sources" : ""),
      async () => {
        await run(locationFile());
        await run(
          request("asset", "ID,Name,Location Name\nQ1,Press,Coil Bay\n"),
        );
        const [press] = await atSite("asset");
        const [hall, bay] = await atSite("location");
        const send = !multi
          ? request(
              "asset",
              "ID,Name,Location Name,Parent Asset\nQ2,Guard,Coil Bay,\nQ3,Ram,Coil Bay,Press\n",
            )
          : {
              // Another source's records are found by their Hum codes alone.
              files: [
                mixed({ source, row: 2 }, { continues: null }),
                part(
                  "one.csv",
                  request(
                    "asset",
                    `ID,Name,Location Name\nQ2,Guard,${bay.code}\n`,
                  ),
                  1,
                  { continues: null },
                ),
                part(
                  "two.csv",
                  request(
                    "asset",
                    `ID,Name,Location Name,Parent Asset\nQ3,Ram,${bay.code},${press.code}\n`,
                  ),
                  1,
                  { continues: null },
                ),
              ],
            };
        const { digest } = await preview(send);
        const before = await written();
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
          changed.preview?.outcomes.find((o) => o.name === "Ram")?.reason?.code,
          "parent_elsewhere",
        );
        const after = await written();
        if (!multi)
          assert.equal(
            changed.preview?.outcomes[1]?.reason?.code,
            "parent_elsewhere",
          );
        // Only the separate move was committed.
        assert.deepEqual(after, {
          ...before,
          audit: String(Number(before.audit) + 1),
        });
      },
    );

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

  it("matches a later file by the old number, refreshes what it changes and leaves the rest alone", async () => {
    await run(locationFile());
    await run(assetFile());
    const before = await atSite("asset");
    const again = await run(
      request("asset", fixture("refresh-assets.csv"), "ID", "newer.csv"),
    );
    assert.deepEqual(
      again.outcomes.map((o) => [o.source_id, o.result]),
      [
        ["A1", "refreshed"],
        ["A2", "refreshed"],
        ["A6", "new"],
      ],
    );
    const now = await atSite("asset");
    const inFile = new Set(again.outcomes.map((o) => o.record_id));
    const alone = before.filter((r) => !inFile.has(r.id));
    assert.deepEqual(
      now.filter((r) => !inFile.has(r.id)),
      alone,
    );
    assert.deepEqual(
      again.missing.map((m) => m.id),
      alone.map((r) => r.id),
    );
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
    // The one-file request can't say what a file is from, so these are asked too.
    const [batch] = parseImportBatches(
      (await call(ada, "GET", imports())).body,
    );
    const at = { source: "locations.csv", kind: "location" };
    const plain = send("Name,Ref\nHall,H1\n", "Ref");
    assert.deepEqual(
      await refusal(plain),
      needed(
        asked(
          "locations.csv",
          ["location"],
          [
            from(
              { id: batch?.id ?? "", number: 1 },
              "locations.csv",
              ["locations.csv"],
              ["location"],
              false,
            ),
          ],
        ),
      ),
    );
    const said = (file: Send, continues?: string) => ({
      files: [part("locations.csv", file, 1, { continues })],
    });
    assert.deepEqual(await refusal(said(plain, batch?.id)), {
      error: "imported_without_ids",
      batch: 1,
      ...at,
    });
    const docks = send("ID,Name,Ref\n1,Dock,D1\n", "ID");
    const own = await run({
      files: [part("docks.csv", docks, 1, { continues: null })],
    });
    assert.deepEqual(
      await refusal(said(send("ID,Name,Ref\n1,Dock,D1\n", "Ref"), own.id)),
      {
        error: "identified_by_other_column",
        batch: 2,
        column: 0,
        ...at,
      },
    );
  });
});
