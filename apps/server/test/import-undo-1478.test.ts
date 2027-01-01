import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type AssetEvent,
  type AssetPlace,
  assetEventLine,
  type ImportField,
  type ImportReport,
  type ImportUndo,
  type LabelRef,
  labelToken,
  parseAgentWithKey,
  parseApprovalRules,
  parseAssetActivity,
  parseAssetsView,
  parseAssetWorkView,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  parseLocationsView,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { PDFDocument } from "pdf-lib";
import { assetEventsOf, placeNamesOf } from "../../mobile/src/assets/store.ts";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { parseConflictsView } from "../../web/src/conflicts-view.ts";
import { applyAssetCommand } from "../src/assets.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { takingSuggestions } from "./import-answers.ts";
import { ImportModel, type MappedRow } from "./import-model.ts";
import {
  conflictsBy,
  count,
  type Device,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;
type Kind = "asset" | "location";
type Values = Record<string, unknown>;
type Answered = { status: number; body: unknown };

const HEADS: Record<string, ImportField> = {
  Name: "name",
  Parent: "parent",
  Location: "location",
};

const JOB = {
  title: "Replace the seal",
  work_type: "corrective",
  urgency: "normal",
  priority: 3,
  target_from: "2026-12-01T00:00:00Z",
  finish_by: "2026-12-31T00:00:00Z",
};

const NOT_FOUND = { status: 404, body: { error: "not_found" } };

/** What a refused undo answers: what undoing it would do now. */
function changed({ status, body }: Answered): ImportUndo {
  assert.equal(status, 409, JSON.stringify(body));
  assert.ok(typeof body === "object" && body !== null && "undo" in body);
  assert.ok("error" in body && body.error === "undo_changed");
  return parseImportUndo(body.undo);
}

describe("undoing an import (#1478)", () => {
  let h: SyncHarness;
  let ada: Headers;
  let site: string;
  // Hum's clock, moved past the Undo time by `pastUndo`.
  let skew = 0;

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: Values,
  ): Promise<Answered> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...who },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  const imports = () => `/api/sites/${site}/imports`;

  const file = (kind: Kind, csv: string, identify: string | null = "ID") => {
    const heads = csv.split("\n")[0]?.split(",") ?? [];
    return {
      file_name: `${kind}s.csv`,
      file: Buffer.from(csv).toString("base64"),
      mapping: {
        kind,
        columns: heads.map((head) => HEADS[head] ?? null),
        identify: identify === null ? null : heads.indexOf(identify),
      },
    };
  };

  const answers = takingSuggestions((send) =>
    call(ada, "POST", `${imports()}/preview`, send),
  );
  async function load(send: Values): Promise<ImportReport> {
    const seen = await answers.preview(send);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const made = await call(ada, "POST", imports(), {
      ...answers.sent(send),
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return parseImportReport(made.body);
  }

  const run = (kind: Kind, csv: string, identify?: string | null) =>
    load(file(kind, csv, identify));

  const undoPath = (batch: { id: string }) => `${imports()}/${batch.id}/undo`;

  async function look(batch: { id: string }): Promise<ImportUndo> {
    const res = await call(ada, "GET", undoPath(batch));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportUndo(res.body);
  }

  const send = (batch: { id: string }, undo: ImportUndo, who = ada) =>
    call(who, "POST", undoPath(batch), {
      digest: undo.state === "ready" ? undo.digest : "0".repeat(64),
    });

  async function undo(batch: { id: string }): Promise<ImportReport> {
    const res = await send(batch, await look(batch));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }

  const make = async (table: string, values: Values): Promise<string> =>
    (
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, table, { site_id: site, ...values }),
      )
    ).id;

  const idOf = (report: ImportReport, source: string): string => {
    const id = report.outcomes.find((o) => o.source_id === source)?.record_id;
    assert.ok(id, `${source} came in`);
    return id;
  };

  const rowOf = async (table: Kind | "import_batch", id: string) =>
    (await h.pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];

  const order = (values: Values) => make("work_order", { ...JOB, ...values });

  const command = async (id: string, { kind, ...body }: Values) => {
    const res = await call(ada, "POST", `/api/assets/${id}/${kind}`, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const retire = (id: string) =>
    command(id, {
      kind: "retire",
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });

  const placeOf = async (id: string): Promise<AssetPlace> => {
    const { location_id, parent_id } = await rowOf("asset", id);
    return { location_id, parent_id };
  };
  const move = async (id: string, location_id: string, parent_id?: string) =>
    command(id, {
      kind: "move",
      from: await placeOf(id),
      to: { location_id, parent_id: parent_id ?? null },
    });

  /** Every row at the site a person can see, less when it was written. */
  const everything = async () =>
    (
      await h.pool.query(
        `SELECT to_jsonb(x) AS row FROM asset x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM location x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch_kept x WHERE site_id = $1
         UNION ALL SELECT jsonb_build_object('audit', count(*)) FROM audit_entry WHERE site_id = $1
         ORDER BY 1`,
        [site],
      )
    ).rows;

  const listed = async (kind: Kind): Promise<string[]> => {
    const { body } = await call(ada, "GET", `/api/sites/${site}/${kind}s`);
    const rows =
      kind === "asset"
        ? parseAssetsView(body).assets
        : parseLocationsView(body).locations;
    return rows.map((r) => r.name).sort();
  };

  async function phoneOf(roles: string[]) {
    const person = await h.person(`Tess ${randomUUID().slice(0, 6)}`);
    await make("site_member", { person_id: person, roles });
    const phone = await h.device(person, randomUUID());
    await phone.engine.syncUntilDrained();
    return { person, phone };
  }

  before(async () => {
    h = await startSyncHarness({ now: () => Date.now() + skew });
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  beforeEach(async () => {
    site = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
  });

  const HALLS = "ID,Name,Parent\nL1,Kiln Hall,\nL2,Coil Bay,Kiln Hall\n";
  const PUMPS =
    "ID,Name,Location,Parent\nA1,Coil press,Coil Bay,\nA2,Coil pump,Coil Bay,Coil press\nA3,Quench fan,Kiln Hall,\n";

  const sourceFile = (
    sent: ReturnType<typeof file>,
    file_name = sent.file_name,
  ) => ({
    file_name,
    file: sent.file,
    sources: [{ sheet: null, header_row: 1, mappings: [sent.mapping] }],
  });
  const mixedFiles = () => ({
    files: [
      sourceFile(file("location", HALLS)),
      sourceFile(file("asset", PUMPS)),
    ],
  });
  const see = (body: Values) => call(ada, "POST", `${imports()}/preview`, body);
  it("mixed undo removes both trees and a lost import reply still returns the undone report", async () => {
    const set = mixedFiles();
    const request = {
      ...set,
      id: randomUUID(),
      digest: parseImportPreview((await see(set)).body).digest,
    };
    const first = parseImportReport(
      (await call(ada, "POST", imports(), request)).body,
    );
    const plan = await look(first);
    assert.ok(plan.state === "ready");
    assert.equal(plan.removed, 5);
    const done = await undo(first);
    const audit = await h.pool.query(
      "SELECT DISTINCT source_name FROM audit_entry WHERE source_id=$1 AND (table_name='import_batch' OR action='remove')",
      [first.id],
    );
    assert.deepEqual(audit.rows, [
      { source_name: "locations.csv, assets.csv" },
    ]);
    assert.deepEqual(
      parseImportReport((await call(ada, "POST", imports(), request)).body),
      done,
    );
    assert.deepEqual(await listed("asset"), []);
    assert.deepEqual(await listed("location"), []);
    assert.equal((await see(file("location", HALLS, "Name"))).status, 200);
    assert.equal((await see(file("asset", PUMPS, null))).status, 200);
  });
  it("serialises mixed undo with another import at its location", async () => {
    const first = await load(mixedFiles());
    const next = file("asset", "ID,Name,Location,Parent\nA4,Fan,Coil Bay,");
    const { digest } = parseImportPreview((await answers.preview(next)).body);
    const plan = await look(first);
    const [removed, added] = await Promise.all([
      send(first, plan),
      call(ada, "POST", imports(), {
        ...answers.sent(next),
        id: randomUUID(),
        digest,
      }),
    ]);
    if (removed.status === 200) {
      assert.equal(added.status, 409);
      assert.equal((added.body as Values).error, "sources_needed");
      assert.deepEqual(await listed("asset"), []);
      assert.deepEqual(await listed("location"), []);
    } else {
      assert.equal(removed.status, 409);
      assert.equal(added.status, 201);
      assert.equal((await listed("asset")).length, 4);
      assert.equal((await listed("location")).length, 2);
    }
  });
  it("mixed undo retains a retired asset, parent, location and its ancestors only", async () => {
    const set = mixedFiles();
    const first = await load(set);
    await retire(idOf(first, "A2"));
    const done = await undo(first);
    assert.deepEqual(done.kept.map((k) => k.name).sort(), [
      "Coil Bay",
      "Coil press",
      "Coil pump",
      "Kiln Hall",
    ]);
    assert.equal(
      done.kept.find((k) => k.id === idOf(first, "A2"))?.location,
      "Coil Bay",
    );
    for (const id of ["L1", "L2"])
      assert.ok((await rowOf("location", idOf(first, id))).undone_at);
    assert.deepEqual(await listed("location"), []);
    for (const id of ["L1", "L2"]) {
      const ref: LabelRef = { kind: "location", id: idOf(first, id) };
      assert.deepEqual(
        await call(ada, "GET", `/api/labels/${labelToken(ref)}`),
        {
          status: 200,
          body: { outcome: "unknown" },
        },
      );
      assert.deepEqual(
        await call(ada, "POST", `/api/sites/${site}/labels`, {
          entries: [{ ...ref, copies: 1 }],
          options: { size: "small", stock: "avery_l7173", cut_guides: false },
          handoff: "print",
        }),
        { status: 409, body: { error: "labels_missing", missing: [ref] } },
      );
      assert.deepEqual(
        await call(
          ada,
          "GET",
          `/api/sites/${site}/part-costs?location_id=${ref.id}`,
        ),
        NOT_FOUND,
      );
    }
    const again = parseImportPreview((await answers.preview(set)).body);
    assert.equal(
      again.outcomes.filter(
        ({ reason }) => reason?.code === "refreshed" && reason.revived,
      ).length,
      4,
    );
    assert.equal((await see(file("location", HALLS, null))).status, 409);
  });
  it("mixed undo with only a kept asset frees location mappings and leaves its original site location untouched", async () => {
    const yard = await make("location", { name: "Yard" });
    const first = await load({
      files: [
        sourceFile(file("asset", "ID,Name,Location\nA1,Fan,Yard")),
        sourceFile(file("location", HALLS)),
      ],
    });
    await retire(idOf(first, "A1"));
    await undo(first);
    assert.equal((await rowOf("location", yard)).undone_at, null);
    const { body } = await answers.preview(file("location", HALLS, null));
    assert.equal(parseImportPreview(body).counts.new, 2);
    assert.deepEqual((await see(file("asset", PUMPS, null))).body, {
      error: "needs_identifying_column",
    });
  });
  it("mixed sources require identifiers within a kind and ignore sources that made nothing", async () => {
    const a = sourceFile(file("location", HALLS));
    const b = sourceFile(
      file("location", "ID,Name\nZ,Annex", null),
      "annex.csv",
    );
    assert.deepEqual((await see({ files: [a, b] })).body, {
      error: "needs_identifying_column",
      kind: "location",
      source: "annex.csv",
    });
    assert.equal((await see({ files: [b] })).status, 200);
    await load({
      files: [a, sourceFile(file("location", "ID,Name\nZ,"), "empty.csv")],
    });
    // Judged by empty.csv it would be known by another column.
    const annex = sourceFile(file("location", "ID,Name\nZ,Annex", "Name"));
    const unclear = await see({ files: [annex] });
    assert.deepEqual(
      [unclear.status, (unclear.body as { error: string }).error],
      [409, "sources_needed"],
    );
    const sources = annex.sources.map((s) => ({ ...s, continues: null }));
    assert.equal((await see({ files: [{ ...annex, sources }] })).status, 200);
  });

  it("removes everything the import created and leaves the rest as it was", async () => {
    const yard = await make("location", { name: "Yard" });
    const crane = await make("asset", { name: "Crane", location_id: yard });
    const before = [await rowOf("location", yard), await rowOf("asset", crane)];
    const halls = await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    // An edit to an imported record goes with it.
    await updateAsset(idOf(pumps, "A3"), { make: "Norvane" });

    assert.deepEqual(await look(halls), {
      state: "later",
      first: { id: pumps.id, number: 2 },
    });
    const ready = await look(pumps);
    assert.ok(ready.state === "ready");
    assert.deepEqual(
      [ready.removed, ready.kept],
      [3, { retired: 0, linked: 0, invited: 0, cancelled: 0 }],
    );

    const undone = await undo(pumps);
    assert.equal(undone.undone?.by, "Ada Admin");
    assert.deepEqual(undone.kept, []);
    assert.deepEqual(undone.counts, pumps.counts);
    assert.deepEqual(await listed("asset"), ["Crane"]);
    assert.deepEqual(await listed("location"), [
      "Coil Bay",
      "Kiln Hall",
      "Yard",
    ]);
    await undo(halls);
    assert.deepEqual(await listed("location"), ["Yard"]);
    assert.deepEqual(
      [await rowOf("location", yard), await rowOf("asset", crane)],
      before,
    );

    const { body } = await call(ada, "GET", imports());
    assert.deepEqual(
      parseImportBatches(body).map((b) => [b.number, b.undone?.by]),
      [
        [2, "Ada Admin"],
        [1, "Ada Admin"],
      ],
    );
  });

  const updateAsset = (id: string, values: Values) =>
    withActor(h.pool, h.admin, (tx) => updateRecord(tx, "asset", id, values));

  it("sent twice, or by two people at once, it undoes once", async () => {
    const halls = await run("location", HALLS);
    const ready = await look(halls);
    const both = await Promise.all([send(halls, ready), send(halls, ready)]);
    assert.deepEqual(
      both.map((r) => r.status),
      [200, 200],
    );
    assert.deepEqual(both[0]?.body, both[1]?.body);
    const after = await everything();
    assert.deepEqual((await send(halls, ready)).body, both[0]?.body);
    assert.deepEqual(await look(halls), { state: "undone" });
    assert.deepEqual(await everything(), after);
  });

  it("goes newest first at the site, whatever each import held", async () => {
    const first = await run("location", HALLS);
    const second = await run("asset", PUMPS);
    const third = await run("location", "ID,Name\nL9,Annex\n");
    const report = await call(ada, "GET", `${imports()}/${first.id}`);
    assert.deepEqual(parseImportReport(report.body).undo_first, {
      id: third.id,
      number: 3,
    });
    const before = await everything();
    const early = await send(second, await look(second));
    assert.equal(early.status, 409);
    assert.deepEqual(early.body, {
      error: "undo_changed",
      undo: { state: "later", first: { id: third.id, number: 3 } },
    });
    assert.deepEqual(await everything(), before);
    assert.equal((await undo(third)).undo_first, null);
    await undo(second);
    await undo(first);
  });

  it("a Retired asset stays with what it sits under, out of everyday lists", async () => {
    const halls = await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const [press, pump, fan] = ["A1", "A2", "A3"].map((id) => idOf(pumps, id));
    assert.ok(press && pump && fan);
    await retire(pump);
    const ready = await look(pumps);
    assert.ok(ready.state === "ready");
    assert.deepEqual(
      [ready.removed, ready.kept],
      [1, { retired: 1, linked: 1, invited: 0, cancelled: 0 }],
    );

    const history = await count(
      h.pool,
      "SELECT count(*) AS n FROM asset_event WHERE asset_id = $1",
      [pump],
    );
    const report = await undo(pumps);
    assert.deepEqual(
      report.kept.map((k) => [k.name, k.reason]),
      [
        ["Coil pump", "retired"],
        ["Coil press", "linked"],
      ],
    );
    const stays = await rowOf("asset", pump);
    assert.deepEqual(
      [stays.state, stays.parent_id, stays.location_id, stays.deleted_at],
      ["retired", press, idOf(halls, "L2"), null],
    );
    assert.ok(stays.undone_at && (await rowOf("asset", press)).undone_at);
    assert.ok((await rowOf("asset", fan)).deleted_at);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM asset_event WHERE asset_id = $1",
        [pump],
      ),
      history,
    );

    assert.deepEqual(await listed("asset"), []);
    for (const [method, path, body] of [
      ["GET", `/api/assets/${press}`, undefined],
      ["PATCH", `/api/assets/${press}`, { name: "Coil press 2" }],
      ["POST", `/api/assets/${pump}/restore`, { reason: "Needed again" }],
    ] as const)
      assert.equal((await call(ada, method, path, body)).status, 404, path);

    // What stays still stands in the older import's location.
    const blocked = await look(halls);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.count, d.on]),
      [["asset", 2, 1]],
    );
  });

  const asset = (id: string): LabelRef => ({ kind: "asset", id });

  /**
   * Press over pump over seal, all under Line, with a fan beside them. The
   * seal is Retired, so an undo keeps the three and removes the fan. Line,
   * its hall, a part and an ordinary Retired valve aren't from the import.
   */
  async function family() {
    const hall = await make("location", { name: "Kiln Hall" });
    const line = await make("asset", { name: "Line", location_id: hall });
    const valve = await make("asset", { name: "Valve", location_id: hall });
    await retire(valve);
    const { organisation_id } = (
      await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
        site,
      ])
    ).rows[0];
    const part = await make("part", {
      organisation_id,
      name: "Seal ring",
      stock_unit: "each",
    });
    const pumps = await run(
      "asset",
      "ID,Name,Location,Parent\nA1,Coil press,Kiln Hall,Line\nA2,Coil pump,Kiln Hall,Coil press\nA3,Coil seal,Kiln Hall,Coil pump\nA4,Quench fan,Kiln Hall,\n",
    );
    const kept = ["A1", "A2", "A3"].map((id) => asset(idOf(pumps, id)));
    const fan = asset(idOf(pumps, "A4"));
    await retire(idOf(pumps, "A3"));
    const live: LabelRef[] = [
      asset(line),
      asset(valve),
      { kind: "location", id: hall },
      { kind: "part", id: part },
    ];
    return { pumps, kept, fan, hidden: [...kept, fan], live };
  }

  async function undone() {
    const made = await family();
    await undo(made.pumps);
    for (const { id } of made.kept) {
      const row = await rowOf("asset", id);
      assert.ok(row.undone_at && row.deleted_at === null);
    }
    assert.ok((await rowOf("asset", made.fan.id)).deleted_at);
    return made;
  }

  const personWith = async (roles?: string[]): Promise<Headers> => {
    const person = await h.person(`Tess ${randomUUID().slice(0, 6)}`);
    if (roles) await make("site_member", { person_id: person, roles });
    return h.bearer((await h.signIn(person)).token);
  };

  describe("QR labels of what an undo keeps", () => {
    const UNKNOWN = { status: 200, body: { outcome: "unknown" } };

    const lookup = (who: Headers, ref: LabelRef) =>
      call(who, "GET", `/api/labels/${labelToken(ref)}`);
    const outcomes = async (who: Headers, refs: LabelRef[]) =>
      Promise.all(
        refs.map(async (ref) => {
          const { body } = await lookup(who, ref);
          assert.ok(
            typeof body === "object" && body !== null && "outcome" in body,
          );
          return body.outcome;
        }),
      );

    /** The PDF's page count, one label to a page, or what refused it. */
    async function print(who: Headers, refs: LabelRef[]) {
      const res = await h.app.request(
        `http://hum.test/api/sites/${site}/labels`,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...who },
          body: JSON.stringify({
            entries: refs.map((ref) => ({ ...ref, copies: 1 })),
            options: { size: "small", stock: "avery_l7173", cut_guides: false },
            handoff: "print",
          }),
        },
      );
      if (res.headers.get("content-type") !== "application/pdf")
        return { status: res.status, body: await res.json() };
      const pdf = await PDFDocument.load(await res.arrayBuffer());
      assert.equal(res.headers.get("x-hum-labels"), String(pdf.getPageCount()));
      return { status: res.status, labels: pdf.getPageCount() };
    }
    const missing = (refs: LabelRef[]) => ({
      status: 409,
      body: { error: "labels_missing", missing: refs },
    });

    /** What a print leaves behind, with the PDFs saved for a key to ask for again. */
    const written = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT count(*)::int FROM label_print) AS prints,
             (SELECT count(*)::int FROM audit_entry WHERE table_name = 'label_print') AS audits,
             (SELECT count(*)::int FROM hum_event) AS events,
             (SELECT count(*)::int FROM notification) AS notifications,
             (SELECT count(*)::int FROM api_request WHERE status = 200) AS answers`,
        )
      ).rows[0];

    it("a scan finds none of them, as if they were all removed", async () => {
      const { pumps, hidden } = await family();
      assert.deepEqual(
        await outcomes(ada, hidden),
        hidden.map(() => "found"),
      );
      await undo(pumps);
      for (const ref of hidden)
        assert.deepEqual(await lookup(ada, ref), UNKNOWN);
    });

    it("someone away from the site learns nothing about a kept one either", async () => {
      const { hidden, live } = await undone();
      const away = await personWith();
      for (const ref of hidden)
        assert.deepEqual(await lookup(away, ref), UNKNOWN);
      assert.deepEqual(
        await outcomes(away, live),
        live.map(() => "no_access"),
      );
    });

    it("each alone is refused by name, and nothing is recorded", async () => {
      const { hidden } = await undone();
      const before = await written();
      for (const ref of hidden)
        assert.deepEqual(await print(ada, [ref]), missing([ref]));
      assert.deepEqual(await written(), before);
    });

    it("a mixed batch is refused, naming only the kept and removed ones", async () => {
      const { hidden, live } = await undone();
      const before = await written();
      assert.deepEqual(await print(ada, [...live, ...hidden]), missing(hidden));
      assert.deepEqual(await written(), before);
      assert.deepEqual(await print(ada, live), {
        status: 200,
        labels: live.length,
      });
      const { prints, audits } = await written();
      assert.deepEqual(
        [prints, audits],
        [before.prints + 1, before.audits + 1],
      );
    });

    it("a key is refused the same, however often it asks", async () => {
      const { fan, hidden, live } = await undone();
      const bot = await planningAgent();
      const once = () => ({ ...bot, "x-hum-request-id": randomUUID() });
      const { body } = await print(once(), [fan]);
      assert.ok(typeof body === "object" && body !== null && "message" in body);
      const { message } = body;
      const before = await written();
      for (const refs of [
        ...hidden.map((ref) => [ref]),
        [...live, ...hidden],
      ]) {
        const request = once();
        const refused = {
          status: 409,
          body: {
            error: "labels_missing",
            missing: refs.filter((ref) => hidden.includes(ref)),
            message,
          },
        };
        assert.deepEqual(await print(request, refs), refused);
        assert.deepEqual(await print(request, refs), refused);
      }
      assert.deepEqual(await written(), before);
      const request = once();
      const made = { status: 200, labels: live.length };
      assert.deepEqual(await print(request, live), made);
      assert.deepEqual(await print(request, live), made);
      const { prints, answers } = await written();
      assert.deepEqual(
        [prints, answers],
        [before.prints + 1, before.answers + 1],
      );
    });

    it("everything else is still found and printed by who may", async () => {
      const { live } = await undone();
      const [viewer, tech] = [
        await personWith(["Viewer"]),
        await personWith(["Technician"]),
      ];
      for (const who of [ada, viewer, tech])
        assert.deepEqual(
          await outcomes(who, live),
          live.map(() => "found"),
        );
      for (const ref of live)
        assert.deepEqual(await print(tech, [ref]), { status: 200, labels: 1 });
      const before = await written();
      assert.deepEqual(await print(viewer, live), {
        status: 403,
        body: { error: "role_refused" },
      });
      assert.deepEqual(await written(), before);
    });
  });

  describe("what an undo keeps, named by its id", () => {
    async function stocked() {
      const made = await undone();
      await make("site_member", {
        person_id: h.admin,
        roles: ["Planner", "Technician", "Storekeeper"],
      });
      const [line, , , part] = made.live;
      assert.ok(line && part);
      const room = await make("storeroom", { name: "Store" });
      const bin = await make("storeroom_bin", {
        storeroom_id: room,
        name: "Bin 1",
      });
      const booked = await call(
        ada,
        "POST",
        `/api/sites/${site}/parts/opening-balances`,
        {
          source: "person",
          rows: [
            {
              part_id: part.id,
              bin_id: bin,
              quantity: 5,
              unit_cost: 4,
              source_ref: "count-1",
            },
          ],
        },
      );
      assert.equal(booked.status, 200, JSON.stringify(booked.body));
      const { rows } = await h.pool.query(
        "SELECT id FROM part_bin WHERE site_id = $1",
        [site],
      );
      const issue = (id: string) => ({
        part_bin_id: rows[0].id,
        asset_id: id,
        quantity: 1,
        seen_on_hand: null,
        reason: "Repair",
      });
      return { ...made, line, issue };
    }
    const atSite = (table: string) =>
      count(h.pool, `SELECT count(*) AS n FROM ${table} WHERE site_id = $1`, [
        site,
      ]);

    it("has no comments to read, and takes none", async () => {
      const { hidden, live } = await undone();
      const read = (id: string) =>
        call(ada, "GET", `/api/comments?table=asset&record=${id}`);
      const post = (id: string) =>
        call(ada, "POST", "/api/comments", {
          id: randomUUID(),
          table: "asset",
          record: id,
          body: "Loud today",
          mentions: [],
        });
      for (const { id } of hidden) {
        assert.deepEqual(await read(id), NOT_FOUND);
        assert.deepEqual(await post(id), NOT_FOUND);
      }
      assert.equal(await atSite("comment"), 0);
      const [line] = live;
      assert.ok(line);
      assert.equal((await post(line.id)).status, 201);
      assert.equal((await read(line.id)).status, 200);
    });

    it("has no parts cost, and what it sits under still has one", async () => {
      const { hidden, line } = await stocked();
      const cost = (id: string) =>
        call(ada, "GET", `/api/sites/${site}/part-costs?asset_id=${id}`);
      for (const { id } of hidden) assert.deepEqual(await cost(id), NOT_FOUND);
      assert.equal((await cost(line.id)).status, 200);
    });

    it("takes no part, from the web or a phone that queued it", async () => {
      const { hidden, line, issue } = await stocked();
      const movements = await atSite("part_movement");
      const send = (id: string) =>
        call(ada, "POST", `/api/sites/${site}/part-issues`, {
          id: randomUUID(),
          ...issue(id),
        });
      const { transport } = await h.device(h.admin, randomUUID());
      for (const { id } of hidden) {
        assert.deepEqual(await send(id), NOT_FOUND);
        const change: Change = {
          change_id: randomUUID(),
          table: "part_movement",
          record_id: randomUUID(),
          site_id: site,
          op: "create",
          fields: issue(id),
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
        };
        const { receipts } = await transport.push({ changes: [change] });
        assert.deepEqual(receipts, [
          {
            change_id: change.change_id,
            outcome: "refused",
            reason: "unknown_record",
            detail: "not_found",
          },
        ]);
      }
      assert.equal(await atSite("part_movement"), movements);
      assert.equal((await send(line.id)).status, 200);
    });

    it("takes no work order, from a person or an agent's proposal", async () => {
      const { hidden, line } = await stocked();
      const bot = await planningAgent();
      const plan = async (who: Headers, id: string, more: Values = {}) => {
        const { status, body } = await call(
          who,
          "POST",
          `/api/sites/${site}/work-orders`,
          {
            title: JOB.title,
            work_type: JOB.work_type,
            urgency: JOB.urgency,
            asset_id: id,
            location_id: null,
            ...more,
          },
        );
        return [status, (body as Values).error];
      };
      const propose = (id: string) =>
        plan({ ...bot, "x-hum-request-id": randomUUID() }, id, {
          reason: "Seen on the last round",
        });
      const refused = [409, "work_order_asset_missing"];
      for (const { id } of hidden) {
        assert.deepEqual(await plan(ada, id), refused);
        assert.deepEqual(await propose(id), refused);
      }
      assert.deepEqual(
        [await atSite("work_order"), await atSite("agent_proposal")],
        [0, 0],
      );
      assert.deepEqual(await plan(ada, line.id), [201, undefined]);
      assert.deepEqual(await propose(line.id), [202, undefined]);
    });
  });

  it("an asset outside the import still moves and retires with a kept one under it", async () => {
    const yard = await make("location", { name: "Yard" });
    const shed = await make("location", { name: "Shed" });
    const line = await make("asset", { name: "Line", location_id: yard });
    const pumps = await run(
      "asset",
      "ID,Name,Location,Parent\nA1,Coil press,Yard,Line\nA2,Coil pump,Yard,Coil press\n",
    );
    const press = idOf(pumps, "A1");
    await retire(idOf(pumps, "A2"));
    await undo(pumps);
    await command(line, {
      kind: "move",
      from: { location_id: yard, parent_id: null },
      to: { location_id: shed, parent_id: null },
    });
    assert.equal((await rowOf("asset", press)).location_id, shed);
    await command(line, {
      kind: "retire",
      reason: "Line closed",
      children: "move_up",
      child_ids: [],
    });
    assert.equal((await rowOf("asset", line)).state, "retired");
  });

  describe("hidden assets under an asset that isn't", () => {
    /** Line, with Coil press kept under it as `linked`, and Belt if it is asked for. */
    async function lineOver(belt: boolean) {
      const yard = await make("location", { name: "Yard" });
      const line = await make("asset", { name: "Line", location_id: yard });
      const pumps = await run(
        "asset",
        "ID,Name,Location,Parent\nA1,Coil press,Yard,Line\nA2,Coil pump,Yard,Coil press\n",
      );
      await retire(idOf(pumps, "A2"));
      await undo(pumps);
      const press = idOf(pumps, "A1");
      const row = await rowOf("asset", press);
      assert.ok(row.undone_at && row.state === "in_service");
      const child_ids = belt
        ? [
            await make("asset", {
              name: "Belt",
              location_id: yard,
              parent_id: line,
            }),
          ]
        : [];
      return { line, press, child_ids };
    }

    it("aren't counted with its work", async () => {
      const { line } = await lineOver(true);
      const { body } = await call(
        ada,
        "GET",
        `/api/assets/${line}/work-orders`,
      );
      assert.equal(parseAssetWorkView(body)?.child_assets, 1);
    });

    it("aren't in what moved in or out of a place", async () => {
      const { line, child_ids } = await lineOver(true);
      const yard = (await rowOf("asset", line)).location_id;
      await command(line, {
        kind: "retire",
        reason: "Line closed",
        children: "move_up",
        child_ids,
      });
      for (const place of [`assets/${line}`, `locations/${yard}`]) {
        const { body } = await call(ada, "GET", `/api/${place}/activity`);
        const { events, names } = parseAssetActivity(body);
        assert.deepEqual(
          events.filter((e) => e.kind === "moved_up").map((e) => e.asset_id),
          child_ids,
        );
        assert.ok(!Object.values(names).some((n) => n.name === "Coil press"));
      }
      const { body } = await call(ada, "GET", `/api/sites/${site}/assets`);
      assert.deepEqual(
        parseAssetsView(body).recent_moves.map((e) => e.asset_id),
        child_ids,
      );
    });

    for (const children of ["move_up", "retire"])
      for (const belt of [false, true])
        it(`${children}: go along when it retires with ${belt ? "a child asset" : "none"}, uncounted`, async () => {
          const { line, press, child_ids } = await lineOver(belt);
          await command(line, {
            kind: "retire",
            reason: "Line closed",
            children,
            child_ids,
          });
          const { rows } = await h.pool.query(
            `SELECT kind, children, child_count FROM asset_event
             WHERE asset_id = $1 AND kind = 'retire'`,
            [line],
          );
          const up = children === "move_up";
          assert.deepEqual(rows, [
            {
              kind: "retire",
              children: belt ? (up ? "moved_up" : "retired") : null,
              child_count: belt ? 1 : null,
            },
          ]);
          for (const id of [press, ...child_ids]) {
            const { parent_id, state } = await rowOf("asset", id);
            assert.deepEqual(
              [parent_id, state],
              up ? [null, "in_service"] : [line, "retired"],
            );
            const own = await h.pool.query(
              "SELECT kind FROM asset_event WHERE asset_id = $1 AND cause_asset_id = $2",
              [id, line],
            );
            assert.deepEqual(own.rows, [
              { kind: up ? "moved_up" : "retired_with_parent" },
            ]);
          }
        });
  });

  async function machineFeed(name: string) {
    const added = await call(ada, "POST", "/api/agents", {
      kind: "integration",
      name,
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    });
    assert.equal(added.status, 201);
    const { agent } = added.body as { agent: { id: string } };
    return make("machine_feed", { name, sender_id: agent.id });
  }

  it("a machine signal moved off an imported asset stops it only once a reading was accepted there", async () => {
    const feed_id = await machineFeed("Press gateway");
    const yard = await make("location", { name: "Gateway yard" });
    const other = await make("asset", {
      name: "Older press",
      location_id: yard,
    });
    const pumps = await run(
      "asset",
      "ID,Name,Location\nG-1,Coil press,Gateway yard\n",
    );
    const asset_id = idOf(pumps, "G-1");
    const hours = { meaning: "hours", unit: "hr" };
    const signal = await make("machine_signal", {
      feed_id,
      name: "press.hours",
      asset_id,
      ...hours,
    });
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query(
        `INSERT INTO machine_mapping (site_id, feed_id, signal_id, number, asset_id, meaning, unit, words)
         VALUES ($1, $2, $3, 1, $4, 'hours', 'hr', '[]')`,
        [site, feed_id, signal, asset_id],
      );
      await updateRecord(tx, "machine_signal", signal, {
        asset_id: other,
        mapping: 2,
      });
    });
    assert.equal((await look(pumps)).state, "ready");
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO machine_event (site_id, feed_id, event_id, sent, observed_at, received_at, result, signal_id, mapping_id, asset_id)
         SELECT site_id, feed_id, 'e-1', '{}', now(), now(), 'accepted', signal_id, id, asset_id
         FROM machine_mapping WHERE signal_id = $1`,
        [signal],
      ),
    );
    const now = await look(pumps);
    assert.ok(now.state === "blocked");
    assert.deepEqual(
      now.dependents.map((d) => [d.kind, d.records[0]?.id]),
      [["machine_signal", signal]],
    );
  });

  it("anything made since on an imported record stops it, and nothing changes", async () => {
    const { organisation_id } = (
      await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
        site,
      ])
    ).rows[0];
    const part_id = await make("part", {
      organisation_id,
      code: `P-${randomUUID().slice(0, 8)}`,
      name: "Shaft seal",
      stock_unit: "each",
    });
    const id = randomUUID;
    const feed_id = await machineFeed("Line gateway");
    const cases: [string, (asset: string, place: string) => Values][] = [
      [
        "machine_signal",
        (asset_id) => ({
          feed_id,
          name: "press.hours",
          asset_id,
          meaning: "hours",
          unit: "hr",
        }),
      ],
      ["work_order", (asset_id) => ({ ...JOB, asset_id })],
      [
        "pm",
        (asset_id) => ({
          asset_id,
          title: "Grease the seal",
          interval_days: 10,
          start_on: "2027-01-04",
          lead_days: 4,
        }),
      ],
      [
        "asset",
        (parent_id, location_id) => ({ name: "Guard", parent_id, location_id }),
      ],
      [
        "request",
        (asset_id, location_id) => ({
          id: id(),
          asset_id,
          location_id,
          description: "It leaks",
          token_hash: id().replaceAll("-", "").repeat(2),
          device_hash: "a".repeat(64),
          ip_hash: "b".repeat(64),
        }),
      ],
      [
        "equipment_flag",
        (near_asset_id, location_id) => ({
          near_asset_id,
          location_id,
          name: "Loose guard",
          raised_by_name: "Ada Admin",
        }),
      ],
      [
        "document",
        (asset_id) => ({
          id: id(),
          organisation_id,
          asset_id,
          title: "Manual",
        }),
      ],
      [
        "meter",
        (asset_id) => ({ asset_id, name: "Hours", unit: "h", kind: "counter" }),
      ],
      ["asset_part", (asset_id) => ({ asset_id, part_id })],
      [
        "approval_rule",
        (asset_id) => ({
          asset_id,
          name: "Coil press jobs",
          position: 1,
          approver_role: "Manager",
          backup_person_id: h.admin,
        }),
      ],
      [
        "pm_coverage_exception",
        (asset_id) => ({
          asset_id,
          reason: "The vendor maintains it",
          reason_by_name: "Sol Supervisor",
          reason_at: new Date(),
        }),
      ],
    ];
    const yard = await make("location", { name: "Yard" });
    for (const [kind, values] of cases) {
      const pumps = await run(
        "asset",
        `ID,Name,Location\n${kind}-1,Coil press,Yard\n${kind}-2,Coil pump,Yard\n`,
      );
      const ready = await look(pumps);
      const made = await make(kind, values(idOf(pumps, `${kind}-1`), yard));
      const before = await everything();
      const blocked = changed(await send(pumps, ready));
      assert.ok(blocked.state === "blocked");
      assert.deepEqual(
        blocked.dependents.map((d) => [
          d.kind,
          d.count,
          d.on,
          d.records[0]?.id,
        ]),
        [[kind, 1, 1, made]],
      );
      assert.deepEqual(await everything(), before);
    }
  });

  describe("an older asset that moved through what an import made", () => {
    /** An asset's stored history, as the database writes it. */
    const historyOf = async (id: string): Promise<string[]> =>
      (
        await h.pool.query(
          "SELECT e::text AS row FROM asset_event e WHERE asset_id = $1 ORDER BY sync_seq",
          [id],
        )
      ).rows.map((r) => r.row);

    const linesOf = (
      events: readonly AssetEvent[],
      id: string,
      nameOf: (id: string) => string | undefined,
    ) =>
      events
        .filter((e) => e.asset_id === id)
        .map(
          (e) =>
            assetEventLine(e, { kind: "asset", id }, (x) => nameOf(x) ?? "—")
              .title,
        )
        .sort();

    async function activityOf(id: string): Promise<string[]> {
      const res = await call(ada, "GET", `/api/assets/${id}/activity`);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const { events, names } = parseAssetActivity(res.body);
      return linesOf(events, id, (x) => names[x]?.name);
    }

    /** The places the audit trail names in the asset's own entries. */
    async function trailOf(id: string): Promise<string[]> {
      const { body } = await call(
        ada,
        "GET",
        `/api/sites/${site}/audit?record=${id}&table=asset`,
      );
      return parseAuditPage(body)
        .entries.flatMap((e) =>
          e.fields.flatMap((f) =>
            [f.before, f.after].filter((v) => v !== null),
          ),
        )
        .sort();
    }

    const onPhone = (phone: Device, id: string) => {
      const names = placeNamesOf(phone.store, site);
      return linesOf(assetEventsOf(phone.store, site), id, (x) => names.get(x));
    };

    /**
     * Undoes the import, and checks that each asset's history is the same
     * rows and reads as `lines` before and after: on its page, in the audit
     * trail, on a phone from before and on one that first syncs after.
     */
    async function keepsHistory(
      batch: ImportReport,
      expected: Record<string, string[]>,
    ) {
      const ids = Object.keys(expected);
      const { phone } = await phoneOf(["Planner"]);
      const read = async () =>
        Object.fromEntries(
          await Promise.all(
            ids.map(
              async (id) =>
                [
                  id,
                  {
                    rows: await historyOf(id),
                    page: await activityOf(id),
                    trail: await trailOf(id),
                    phone: onPhone(phone, id),
                  },
                ] as const,
            ),
          ),
        );
      const before = await read();
      for (const id of ids) {
        const lines = expected[id]?.toSorted();
        assert.deepEqual(before[id]?.page, lines);
        assert.deepEqual(before[id]?.phone, lines);
      }
      await undo(batch);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(await read(), before);
      const fresh = (await phoneOf(["Planner"])).phone;
      for (const id of ids)
        assert.deepEqual(onPhone(fresh, id), before[id]?.phone);
      return before;
    }

    it("into an imported location: it blocks while it is there, and its history outlives the undo", async () => {
      const yard = await make("location", { name: "Yard" });
      const pump = await make("asset", { name: "Old pump", location_id: yard });
      const halls = await run("location", HALLS);
      const bay = idOf(halls, "L2");
      await move(pump, bay);
      const blocked = await look(halls);
      assert.ok(blocked.state === "blocked");
      assert.deepEqual(
        blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
        [["asset", [pump]]],
      );
      await move(pump, yard);
      const back = await look(halls);
      assert.equal(back.state, "ready", JSON.stringify(back));
      const before = await keepsHistory(halls, {
        [pump]: ["Moved from Yard to Coil Bay", "Moved from Coil Bay to Yard"],
      });
      assert.ok(before[pump]?.trail.some((v) => v.includes("Coil Bay")));
      assert.ok((await rowOf("location", bay)).deleted_at);
    });

    it("under an imported asset, or carried by one: its history outlives the undo", async () => {
      const yard = await make("location", { name: "Yard" });
      const dock = await make("location", { name: "Dock" });
      const [guard, cover, hose] = [
        await make("asset", { name: "Old guard", location_id: yard }),
        await make("asset", { name: "Old cover", location_id: yard }),
        await make("asset", { name: "Old hose", location_id: yard }),
      ];
      const pumps = await run(
        "asset",
        "ID,Name,Location,Parent\nA1,Coil press,Yard,\nA2,Coil pump,Yard,Coil press\nA3,Quench fan,Yard,\n",
      );
      const [press, pump, fan] = ["A1", "A2", "A3"].map((id) =>
        idOf(pumps, id),
      );
      assert.ok(press && pump && fan);
      // The fan will go; the press stays, as a Retired asset sits under it.
      await retire(pump);
      await move(guard, yard, fan);
      await move(cover, yard, press);
      await move(hose, yard, fan);
      await move(fan, dock);
      assert.equal((await look(pumps)).state, "blocked");
      for (const id of [guard, cover, hose]) await move(id, yard);
      const causes = await h.pool.query(
        "SELECT DISTINCT asset_id FROM asset_event WHERE cause_asset_id = $1 AND asset_id <> $1",
        [fan],
      );
      assert.deepEqual(
        causes.rows.map((r) => r.asset_id).sort(),
        [guard, hose].sort(),
      );
      const back = await look(pumps);
      assert.equal(back.state, "ready", JSON.stringify(back));
      const carried = [
        "Moved from Yard to Quench fan",
        "Moved with Quench fan to Dock",
        "Moved from Quench fan to Yard",
      ];
      const before = await keepsHistory(pumps, {
        [guard]: carried,
        [cover]: [
          "Moved from Yard to Coil press",
          "Moved from Coil press to Yard",
        ],
        [hose]: carried,
      });
      for (const [id, name] of [
        [guard, "Quench fan"],
        [cover, "Coil press"],
      ])
        assert.ok(before[id ?? ""]?.trail.some((v) => v.includes(name ?? "")));
    });

    it("a job made while it was there still blocks after it moved back", async () => {
      const yard = await make("location", { name: "Yard" });
      const pump = await make("asset", { name: "Old pump", location_id: yard });
      const halls = await run("location", HALLS);
      const bay = idOf(halls, "L2");
      await move(pump, bay);
      const job = await order({ asset_id: pump });
      await move(pump, yard);
      const { rows } = await h.pool.query(
        "SELECT location_id FROM work_order WHERE id = $1",
        [job],
      );
      assert.equal(rows[0].location_id, bay);
      const blocked = await look(halls);
      assert.ok(blocked.state === "blocked");
      assert.deepEqual(
        blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
        [["work_order", [job]]],
      );
    });
  });

  it("a route that stops at an imported asset stops it too", async () => {
    const halls = await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const [press, fan] = [idOf(pumps, "A1"), idOf(pumps, "A3")];
    const route = await call(ada, "POST", `/api/sites/${site}/routes`, {
      location_id: idOf(halls, "L1"),
      title: "Morning round",
      interval_days: 10,
      start_on: "2027-01-04",
      lead_days: 4,
      checkpoints: [{ asset_id: press }, { asset_id: fan }],
    });
    assert.equal(route.status, 201, JSON.stringify(route.body));
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.count, d.on]),
      [["pm", 1, 2]],
    );
  });

  it("a close-out naming an imported component stops it too (#1725)", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const pump = idOf(pumps, "A2");
    const yard = await make("location", { name: "Yard" });
    const job = await order({ location_id: yard });
    await make("work_order_closeout", {
      id: job,
      component: { kind: "asset", asset_id: pump, text: "Coil pump" },
    });
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id), d.on]),
      [["work_order", [job], 1]],
    );
    // Once undone, no writer can name it.
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "work_order_closeout", job, { component: null }),
    );
    await undo(pumps);
    await assert.rejects(
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "work_order_closeout", job, {
          component: { kind: "asset", asset_id: pump, text: "Coil pump" },
        }),
      ),
      /work_order_closeout_invalid/,
    );
  });

  it("a comment on an imported asset stops it too", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const posted = await call(ada, "POST", "/api/comments", {
      id: randomUUID(),
      table: "asset",
      record: idOf(pumps, "A1"),
      body: "Loud today",
      mentions: [],
    });
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records[0]?.name]),
      [["comment", "Coil press"]],
    );
  });

  it("a stop with no work order on an imported asset stops it too", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const { id } = await withActor(h.pool, "system:test-setup", (tx) =>
      createRecord(tx, "asset_downtime", {
        site_id: site,
        asset_id: idOf(pumps, "A1"),
        stopped_at: "2026-12-03T14:05:00.000Z",
        restarted_at: "2026-12-03T14:25:00.000Z",
      }),
    );
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
      [["asset_downtime", [id]]],
    );
  });

  it("a stop that names an imported component stops it too (#1736)", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const pump = idOf(pumps, "A2");
    const component = { kind: "asset", asset_id: pump, text: "Coil pump" };
    const yard = await make("location", { name: "Yard" });
    const press = await make("asset", { name: "Press", location_id: yard });
    const stop = await make("asset_downtime", {
      asset_id: press,
      stopped_at: "2026-12-03T14:05:00.000Z",
      component,
    });
    const told = randomUUID();
    await make("stop_observation", {
      id: told,
      asset_id: press,
      downtime_id: stop,
      stopped_at: "2026-12-03T14:06:00.000Z",
      component,
    });
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [
        d.kind,
        d.records.map((r) => r.id).sort(),
      ]),
      [["asset_downtime", [stop, told].sort()]],
    );
  });

  it("so does an answer that named one and no stop shows now (#1736)", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const pump = idOf(pumps, "A2");
    const yard = await make("location", { name: "Yard" });
    const press = await make("asset", { name: "Press", location_id: yard });
    const stop = await make("asset_downtime", {
      asset_id: press,
      stopped_at: "2026-12-03T14:05:00.000Z",
      component: { kind: "asset", asset_id: pump, text: "Coil pump" },
    });
    await withActor(h.pool, "system:test-setup", (tx) =>
      updateRecord(tx, "asset_downtime", stop, { component: null }),
    );
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.count, d.records[0]?.id]),
      [["asset_downtime", 1, stop]],
    );
  });

  it("a PM draft on an imported asset stops it until someone decides", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const asset_id = idOf(pumps, "A1");
    const { id } = await withActor(h.pool, "system:ai", (tx) =>
      createRecord(tx, "pm_ai_draft", {
        site_id: site,
        asset_id,
        description: "Grease the seal every ten days",
        language: "en",
        proposal: JSON.stringify({ fields: [] }),
        requested_by: h.admin,
      }),
    );
    const blocked = await look(pumps);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
      [["pm_ai_draft", [id]]],
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "pm_ai_draft", id, {
        state: "rejected",
        reject_reason: "Already greased by hand",
      }),
    );
    await undo(pumps);
  });

  it("counts what was made since on imported locations, and names it", async () => {
    const halls = await run("location", HALLS);
    const [hall, bay] = [idOf(halls, "L1"), idOf(halls, "L2")];
    for (let i = 0; i < 3; i++) await order({ location_id: i ? bay : hall });
    const nook = await make("location", { name: "Nook", parent_id: bay });
    const crane = await make("asset", { name: "Crane", location_id: hall });
    const blocked = await look(halls);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.count, d.on]),
      [
        ["work_order", 3, 2],
        ["asset", 1, 1],
        ["location", 1, 1],
      ],
    );
    assert.deepEqual(blocked.dependents[1]?.records, [
      { id: crane, code: (await rowOf("asset", crane)).code, name: "Crane" },
    ]);
    assert.equal(blocked.dependents[2]?.records[0]?.id, nook);
  });

  describe("held up by an asset an undone import kept, it says so", () => {
    const heldUpBy = async (batch: ImportReport) => {
      const blocked = await look(batch);
      assert.ok(blocked.state === "blocked");
      return blocked.dependents.map(({ kind, count, on, records }) => ({
        kind,
        count,
        on,
        records: records.map(({ name, ...record }) => [
          name,
          "kept" in record ? record.kept : "in Hum",
        ]),
      }));
    };

    it("in an imported location, beside an ordinary asset", async () => {
      const halls = await run("location", HALLS);
      const pumps = await run("asset", PUMPS);
      await retire(idOf(pumps, "A2"));
      await undo(pumps);
      await make("asset", { name: "Crane", location_id: idOf(halls, "L2") });
      assert.deepEqual(await heldUpBy(halls), [
        {
          kind: "asset",
          count: 3,
          on: 1,
          records: [
            ["Coil pump", "retired"],
            ["Coil press", "linked"],
            ["Crane", "in Hum"],
          ],
        },
      ]);
    });

    it("under an imported asset, by the reason of its latest undo", async () => {
      await make("location", { name: "Yard" });
      const press = await run(
        "asset",
        "ID,Name,Location\nA1,Coil press,Yard\n",
      );
      const parts = await run(
        "asset",
        "ID,Name,Location,Parent\nA2,Coil pump,Yard,Coil press\nA3,Pump seal,Yard,Coil pump\nA4,Guard,Yard,Coil press\n",
      );
      const pump = idOf(parts, "A2");
      await retire(idOf(parts, "A3"));
      await retire(idOf(parts, "A4"));
      await undo(parts);
      const kept = (...reasons: string[]) => [
        {
          kind: "asset",
          count: 2,
          on: 1,
          records: [
            ["Guard", reasons[0]],
            ["Coil pump", reasons[1]],
          ],
        },
      ];
      assert.deepEqual(await heldUpBy(press), kept("retired", "linked"));

      const later = await run("location", "ID,Name\nL9,Annex\n");
      await undo(later);
      await withActor(h.pool, h.admin, (tx) =>
        tx.client.query(
          `INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason)
           VALUES ($1, $2, $3, 'retired')`,
          [site, later.id, pump],
        ),
      );
      assert.deepEqual(await heldUpBy(press), kept("retired", "retired"));
    });
  });

  it("gives the import model's outcome for the same steps", async () => {
    const SOURCE = "Old plant register";
    const row = (
      kind: "asset" | "location",
      sourceId: string,
      title: string,
      on?: { kind: "asset" | "location"; sourceId: string },
    ): MappedRow => ({
      sourceId,
      details: { title, note: "" },
      attributes: kind === "asset" ? { kind, retired: false } : { kind },
      links: on ? [on] : [],
    });
    const under = { kind: "asset", sourceId: "A1" } as const;
    const bayOf = { kind: "location", sourceId: "L2" } as const;
    const same = { retired: null, job: null, visit: null, undoFirst: "assets" };
    for (const { retired, job, visit, undoFirst } of [
      same,
      { ...same, retired: "A2" },
      { ...same, job: "A3" },
      { ...same, retired: "A2", job: "A2" },
      { ...same, undoFirst: "locations" },
      // An older asset goes under an imported one, and may come back out.
      { ...same, visit: "there" },
      { ...same, visit: "back" },
      { ...same, visit: "back", retired: "A2" },
    ]) {
      const model = new ImportModel();
      const loaded = [
        [row("location", "L2", "Coil Bay")],
        [
          row("asset", "A1", "Coil press", bayOf),
          row("asset", "A2", "Coil pump", under),
          row("asset", "A3", "Quench fan", bayOf),
        ],
      ].map((rows) => {
        const batch = model.load(SOURCE, true, rows, "Ada Admin");
        assert.ok(batch.kind === "imported");
        return batch.batch;
      });
      const inModel = (source: string) =>
        model.all().find((r) => r.sourceId === source)?.id ?? 0;
      const title = (id: number) => model.get(id).details.title;

      site = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
      const halls = await run("location", "ID,Name\nL2,Coil Bay\n");
      const pumps = await run(
        "asset",
        "ID,Name,Location,Parent\nA1,Coil press,Coil Bay,\nA2,Coil pump,Coil Bay,Coil press\nA3,Quench fan,Coil Bay,\n",
      );
      if (job) {
        await order({ asset_id: idOf(pumps, job) });
        model.add("Hum", {
          sourceId: "",
          details: { title: JOB.title, note: "" },
          attributes: { kind: "work order", cancelled: false },
          links: [inModel(job)],
        });
      }
      if (visit) {
        const yard = await make("location", { name: "Yard" });
        const hose = await make("asset", {
          name: "Old hose",
          location_id: yard,
        });
        await move(hose, idOf(halls, "L2"), idOf(pumps, "A1"));
        const inHum = model.add("Hum", {
          sourceId: "",
          details: { title: "Old hose", note: "" },
          attributes: { kind: "asset", retired: false },
        });
        model.edit(inHum, "person", {}, undefined, [inModel("A1")]);
        if (visit === "back") {
          await move(hose, yard);
          model.edit(inHum, "person", {}, undefined, []);
        }
      }
      if (retired) await retire(idOf(pumps, retired));
      if (retired)
        model.edit(
          inModel(retired),
          "person",
          {},
          { kind: "asset", retired: true },
        );
      const names = new Map(model.all().map((r) => [r.id, title(r.id)]));
      const nameOf = (id: number) => names.get(id);
      const [batch, inDb] =
        undoFirst === "assets" ? [loaded[1], pumps] : [loaded[0], halls];
      const expected = model.undo(batch ?? 0, "Ada Admin");
      const seen = await look(inDb);
      const res = await send(inDb, seen);
      const label = JSON.stringify({ retired, job, visit, undoFirst });
      if (expected.kind === "out of order") {
        assert.equal(seen.state, "later", label);
        assert.equal(res.status, 409, label);
      } else if (expected.kind === "blocked") {
        assert.ok(seen.state === "blocked", label);
        assert.equal(res.status, 409, label);
        assert.deepEqual(
          seen.dependents.flatMap((d) => d.records.map((r) => r.name)),
          expected.dependents.map((d) => nameOf(Number(d))),
          label,
        );
      } else {
        assert.equal(res.status, 200, label);
        assert.deepEqual(
          parseImportReport(res.body)
            .kept.map((k) => k.name)
            .sort(),
          expected.kept.map(nameOf).sort(),
          label,
        );
        const gone = await h.pool.query(
          "SELECT name FROM asset WHERE site_id = $1 AND deleted_at IS NOT NULL ORDER BY name",
          [site],
        );
        assert.deepEqual(
          gone.rows.map((r) => r.name),
          expected.removed.map(nameOf).sort(),
          label,
        );
      }
    }
  });

  /**
   * Until this many sessions at this database wait for a lock. It gives up
   * after 30 seconds and names what every session is doing: thrown inside
   * `withActor`, that rolls its transaction back and lets the others finish.
   */
  const waiting = async (sessions = 1) => {
    const until = Date.now() + 30_000;
    for (;;) {
      const { rows } = await h.pool.query<{
        state: string | null;
        query: string | null;
      }>(
        `SELECT coalesce(wait_event_type || ':' || wait_event, state) AS state,
           left(regexp_replace(query, '[[:space:]]+', ' ', 'g'), 160) AS query
         FROM pg_stat_activity
         WHERE datname = current_database() AND pid <> pg_backend_pid()`,
      );
      const held = rows.filter(({ state }) => state?.startsWith("Lock:"));
      if (held.length >= sessions) return;
      if (Date.now() > until)
        assert.fail(
          `${held.length} of ${sessions} sessions wait for a lock: ${JSON.stringify(rows)}`,
        );
      await new Promise((done) => setTimeout(done, 5));
    }
  };

  it("a write that races the undo never lands on a removed record", async () => {
    const halls = await run("location", HALLS);
    const bay = idOf(halls, "L2");
    const ready = await look(halls);

    // The work order is written first: the undo waits, then sees it.
    let undoing: ReturnType<typeof send> | undefined;
    const job = await withActor(h.pool, h.admin, async (tx) => {
      const made = await createRecord(tx, "work_order", {
        site_id: site,
        location_id: bay,
        ...JOB,
      });
      undoing = send(halls, ready);
      await waiting();
      return made;
    });
    const late = await undoing;
    assert.ok(late);
    const blocked = changed(late);
    assert.ok(blocked.state === "blocked");
    assert.equal(blocked.dependents[0]?.records[0]?.id, job.id);
    assert.equal((await rowOf("location", bay)).deleted_at, null);

    // The undo holds the record first: the work order waits, then is refused.
    const annex = await run("location", "ID,Name\nL9,Annex\n");
    const id = idOf(annex, "L9");
    let writing: Promise<unknown> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
        id,
      ]);
      writing = order({ location_id: id }).then(
        () => "written",
        (err: Error) => err.message,
      );
      await waiting();
      await removeRecord(tx, "location", id);
    });
    assert.equal(await writing, "work_order_location_missing");
  });

  /** Sends the undo and holds it open once its records are gone, while `meanwhile` runs. */
  async function undoingWhile(
    batch: { id: string },
    meanwhile: () => Promise<void>,
  ): Promise<void> {
    const ready = await look(batch);
    let undoing: ReturnType<typeof send> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query("LOCK TABLE import_batch_kept IN SHARE MODE");
      undoing = send(batch, ready);
      await waiting();
      await meanwhile();
    });
    assert.equal((await undoing)?.status, 200);
  }

  for (const { write, table, saved, leaves } of [
    {
      write: "a meter",
      table: "meter",
      saved: 200,
      leaves: { rows: 1, readings: 0, trail: 1, events: 0 },
    },
    {
      write: "a meter with a starting reading",
      table: "meter",
      saved: 200,
      // Its reading is recorded, and confirmed: nothing flagged it.
      leaves: { rows: 1, readings: 1, trail: 2, events: 2 },
    },
    {
      write: "a spare part",
      table: "asset_part",
      saved: 201,
      leaves: { rows: 1, readings: 0, trail: 1, events: 1 },
    },
  ])
    it(`${write} that races the undo is saved whole or not at all`, async () => {
      // Recording a reading and listing a part take a role at the site.
      await make("site_member", {
        person_id: h.admin,
        roles: ["Planner", "Technician", "Storekeeper"],
      });
      const { pumps, kept, fan, live } = await family();
      const part_id = live.find((ref) => ref.kind === "part")?.id;
      const add = (id: string) => {
        const at = `/api/sites/${site}/assets/${id}`;
        if (table === "asset_part")
          return call(ada, "POST", `${at}/parts`, { part_id });
        return call(ada, "POST", `${at}/meters`, {
          name: "Running hours",
          kind: "hours",
          ...(leaves.readings > 0 && {
            starting_reading: {
              id: randomUUID(),
              source: "typed",
              recorded_at: new Date().toISOString(),
              value: 40,
            },
          }),
        });
      };
      const written = async () =>
        (
          await h.pool.query(
            `SELECT (SELECT count(*)::int FROM ${table} WHERE site_id = $1) AS rows,
               (SELECT count(*)::int FROM meter_reading WHERE site_id = $1) AS readings,
               (SELECT count(*)::int FROM audit_entry WHERE site_id = $1
                AND table_name IN ('meter', 'meter_reading', 'asset_part')) AS trail,
               (SELECT count(*)::int FROM hum_event WHERE site_id = $1) AS events`,
            [site],
          )
        ).rows[0];

      // The undo holds its assets first: each write waits, then is refused.
      const targets = [...kept, fan];
      const before = await written();
      let adding: ReturnType<typeof add>[] = [];
      await undoingWhile(pumps, async () => {
        adding = targets.map(({ id }) => add(id));
        await waiting(1 + targets.length);
      });
      for (const answer of await Promise.all(adding))
        assert.deepEqual(answer, NOT_FOUND);
      for (const { id } of targets) assert.deepEqual(await add(id), NOT_FOUND);
      assert.deepEqual(await written(), before);

      // The write holds its asset first: the undo waits, then sees it.
      const next = await run(
        "asset",
        "ID,Name,Location\nB1,Booster,Kiln Hall\n",
      );
      const booster = idOf(next, "B1");
      const plan = await look(next);
      let saving: ReturnType<typeof add> | undefined;
      let undoing: ReturnType<typeof send> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query(`LOCK TABLE ${table} IN SHARE MODE`);
        saving = add(booster);
        await waiting();
        undoing = send(next, plan);
        await waiting(2);
      });
      assert.equal((await saving)?.status, saved);
      const late = await undoing;
      assert.ok(late);
      const blocked = changed(late);
      assert.ok(blocked.state === "blocked");
      assert.deepEqual(
        blocked.dependents.map((d) => [d.kind, d.count]),
        [[table, 1]],
      );
      assert.equal((await rowOf("asset", booster)).deleted_at, null);
      assert.equal((await rowOf("import_batch", next.id)).undone_at, null);
      assert.deepEqual(await written(), {
        rows: before.rows + leaves.rows,
        readings: before.readings + leaves.readings,
        trail: before.trail + leaves.trail,
        events: before.events + leaves.events,
      });
    });

  describe("pausing a label as its import is undone", () => {
    const pause = (kind: Kind, id: string, paused = true) =>
      call(ada, "PUT", `/api/${kind}s/${id}/requests-paused`, { paused });
    /** Who the trail says paused what, once for each time. */
    const pauses = async () =>
      (
        await h.pool.query(
          `SELECT record_id FROM audit_entry
           WHERE site_id = $1 AND action = 'update'
             AND (after_value ->> 'requests_paused')::boolean
             AND NOT (before_value ->> 'requests_paused')::boolean
           ORDER BY record_id`,
          [site],
        )
      ).rows.map((r) => r.record_id);

    const cases = [
      {
        kind: "asset",
        async imported() {
          const { pumps, kept, fan } = await family();
          return { batch: pumps, ids: [...kept, fan].map(({ id }) => id) };
        },
      },
      {
        kind: "location",
        async imported() {
          const batch = await run("location", HALLS);
          return { batch, ids: ["L1", "L2"].map((id) => idOf(batch, id)) };
        },
      },
    ] as const;

    for (const { kind, imported } of cases) {
      it(`${kind}: the undo first, and it is refused with nothing written`, async () => {
        const { batch, ids } = await imported();
        let pausing: ReturnType<typeof pause>[] = [];
        await undoingWhile(batch, async () => {
          pausing = ids.map((id) => pause(kind, id));
          await waiting(1 + ids.length);
        });
        for (const answer of await Promise.all(pausing))
          assert.deepEqual(answer, NOT_FOUND);
        for (const id of ids) {
          assert.deepEqual(await pause(kind, id), NOT_FOUND);
          assert.equal((await rowOf(kind, id)).requests_paused, false);
        }
        assert.deepEqual(await pauses(), []);
      });

      it(`${kind}: pauses first, and they all finish before the undo`, async () => {
        const { batch, ids } = await imported();
        const [first, second] = ids;
        assert.ok(first && second);
        const accepted = async (sent: ReturnType<typeof pause>[]) => {
          for (const { status, body } of await Promise.all(sent)) {
            assert.equal(status, 200, JSON.stringify(body));
            assert.equal((body as Values).paused, true);
          }
        };
        /** Holds each pause once it has its record, as its trail entry waits. */
        const together = (work: () => Promise<void>) =>
          withActor(h.pool, h.admin, async (tx) => {
            await tx.client.query("LOCK TABLE audit_entry IN SHARE MODE");
            await work();
          });

        // Two people pause one label: the second finds it done.
        let pausing: ReturnType<typeof pause>[] = [];
        await together(async () => {
          pausing = [pause(kind, first), pause(kind, first)];
          await waiting(2);
        });
        await accepted(pausing);
        assert.deepEqual(await pauses(), [first]);
        assert.equal((await pause(kind, first, false)).status, 200);

        // Two labels at once, and the undo behind them.
        const ready = await look(batch);
        let undoing: ReturnType<typeof send> | undefined;
        await together(async () => {
          pausing = [pause(kind, first), pause(kind, second)];
          await waiting(2);
          undoing = send(batch, ready);
          await waiting(3);
        });
        await accepted(pausing);
        assert.equal((await undoing)?.status, 200);
        assert.deepEqual(await pauses(), [first, first, second].sort());
        assert.deepEqual(await pause(kind, first, false), NOT_FOUND);
        assert.equal((await rowOf(kind, first)).requests_paused, true);
      });
    }

    it("a Retired asset people still see is paused and resumed as before", async () => {
      const { live, hidden } = await family();
      const [, valve] = live;
      const seal = hidden[2];
      assert.ok(valve && seal);
      for (const { id } of [valve, seal])
        for (const paused of [true, false]) {
          const { status, body } = await pause("asset", id, paused);
          assert.equal(status, 200, JSON.stringify(body));
          assert.equal((await rowOf("asset", id)).requests_paused, paused);
        }
    });
  });

  it("an approval rule for an imported place stops it until the rule goes, and can't name a hidden or removed one", async () => {
    const halls = await run("location", HALLS);
    const bay = idOf(halls, "L2");
    const pumps = await run("asset", PUMPS);
    await retire(idOf(pumps, "A2"));
    await undo(pumps);
    const rules = `/api/sites/${site}/approval-rules`;
    const rule = (place: Values) => ({
      name: "Bay jobs",
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: null,
      approver_role: "Manager",
      backup_person_id: h.admin,
      forbid_own_request: false,
      ...place,
    });
    const refused = { error: "invalid", field: "place" };
    const press = idOf(pumps, "A1");
    const hidden = await call(ada, "POST", rules, rule({ asset_id: press }));
    assert.deepEqual(hidden.body, refused);
    const seen = parseApprovalRules((await call(ada, "GET", rules)).body);
    assert.ok(seen.choices?.places.some((p) => p.id === bay));
    assert.ok(!seen.choices?.places.some((p) => p.id === press));

    const annex = await run("location", "ID,Name\nL9,Annex\n");
    const id = idOf(annex, "L9");
    const made = await call(ada, "POST", rules, rule({ location_id: id }));
    const [saved] = parseApprovalRules(made.body).rules;
    assert.ok(saved);
    const blocked = await look(annex);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records]),
      [["approval_rule", [{ id: saved.id, code: null, name: "Bay jobs" }]]],
    );
    const removed = await call(ada, "DELETE", `${rules}/${saved.id}`);
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal((await look(annex)).state, "ready");

    // The undo holds the location first: the rule waits, then is refused.
    let adding: ReturnType<typeof call> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
        id,
      ]);
      adding = call(ada, "POST", rules, rule({ location_id: id }));
      await waiting();
      await removeRecord(tx, "location", id);
    });
    assert.deepEqual((await adding)?.body, refused);
  });

  /** An agent that may only propose work at the site. */
  const planningAgent = async (): Promise<Headers> => {
    const added = await call(ada, "POST", "/api/agents", {
      name: "Bay Bot",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner"] }],
      company_role: null,
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    return h.bearer(parseAgentWithKey(added.body).key.key);
  };

  it("an agent's proposal that races the undo never waits on a removed record", async () => {
    const bot = await planningAgent();
    for (const { path, link, error } of [
      { path: "assets", link: "location_id", error: "asset_location_missing" },
      {
        path: "locations",
        link: "parent_id",
        error: "location_parent_missing",
      },
    ]) {
      const id = await make("location", { name: "Annex" });
      const propose = () =>
        call(
          { ...bot, "x-hum-request-id": randomUUID() },
          "POST",
          `/api/sites/${site}/${path}`,
          { name: "Dryer", [link]: id, reason: "Seen on the last round" },
        );
      assert.equal((await propose()).status, 202);

      // Its dry run has let go of the location, and its row waits to be saved.
      let asking: ReturnType<typeof propose> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query("LOCK TABLE agent_proposal IN SHARE MODE");
        asking = propose();
        await waiting();
        await removeRecord(tx, "location", id);
      });
      const refused = await asking;
      assert.ok(refused);
      assert.equal(refused.status, 409, JSON.stringify(refused.body));
      assert.equal((refused.body as Values).error, error);
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM agent_proposal WHERE site_id = $1 AND proposed ->> $2 = $3",
          [site, link, id],
        ),
        1,
      );
    }
  });

  it("a proposal on an asset moved off a place as it was undone takes the asset's new place, or is refused", async () => {
    const yard = await make("location", { name: "Yard" });
    const bot = await planningAgent();
    for (const removed of [false, true]) {
      const halls = await run("location", HALLS);
      const hoist = await make("asset", {
        name: "Hoist",
        location_id: idOf(halls, "L2"),
      });
      const request = { ...bot, "x-hum-request-id": randomUUID() };
      const propose = () =>
        call(request, "POST", `/api/sites/${site}/work-orders`, {
          asset_id: hoist,
          location_id: null,
          title: "Check the hoist rope",
          work_type: "corrective",
          urgency: "normal",
          reason: "Seen on the last round",
        });
      const left = async () =>
        (
          await h.pool.query(
            `SELECT (SELECT count(*)::int FROM agent_proposal WHERE site_id = $1) AS proposals,
               (SELECT count(*)::int FROM hum_event
                WHERE site_id = $1 AND kind = 'agent_proposal_made') AS events,
               (SELECT count(*)::int FROM notification WHERE site_id = $1) AS notifications,
               (SELECT count(*)::int FROM audit_entry
                WHERE site_id = $1 AND table_name = 'agent_proposal') AS trail`,
            [site],
          )
        ).rows[0];
      const before = await left();

      // It has read the asset's place, and its row waits to be saved.
      let asking: ReturnType<typeof propose> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query("LOCK TABLE agent_proposal IN SHARE MODE");
        asking = propose();
        await waiting();
        await move(hoist, yard);
        await undo(halls);
        if (removed)
          await withActor(h.pool, h.admin, (other) =>
            removeRecord(other, "asset", hoist),
          );
      });
      const answer = await asking;
      assert.ok(answer);
      if (removed) {
        assert.equal(answer.status, 409, JSON.stringify(answer.body));
        assert.equal((answer.body as Values).error, "work_order_asset_missing");
        assert.deepEqual(await left(), before);
        continue;
      }
      assert.equal(answer.status, 202, JSON.stringify(answer.body));
      const { rows } = await h.pool.query(
        "SELECT proposed ->> 'location_id' AS place FROM agent_proposal WHERE site_id = $1",
        [site],
      );
      assert.deepEqual(rows, [{ place: yard }]);
      const once = await left();
      assert.deepEqual([once.proposals, once.events, once.trail], [1, 1, 1]);
      // The same request sent again is answered as it was, and makes nothing.
      assert.deepEqual(await propose(), answer);
      assert.deepEqual(await left(), once);
    }
  });

  it("a move that races the undo never lands in a removed location", async () => {
    const yard = await make("location", { name: "Yard" });
    const pump = await make("asset", { name: "Old pump", location_id: yard });
    const from = { location_id: yard, parent_id: null };
    const halls = await run("location", HALLS);
    const bay = idOf(halls, "L2");
    const ready = await look(halls);

    // The move is written first: the undo waits, then sees the pump.
    let undoing: ReturnType<typeof send> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      const to = { location_id: bay, parent_id: null };
      const moved = await applyAssetCommand(tx, h.admin, pump, {
        kind: "move",
        from,
        to,
      });
      assert.ok("row" in moved, JSON.stringify(moved));
      undoing = send(halls, ready);
      await waiting();
    });
    const late = await undoing;
    assert.ok(late);
    const blocked = changed(late);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
      [["asset", [pump]]],
    );
    assert.equal((await rowOf("location", bay)).deleted_at, null);

    // The undo holds the location first: the move waits, then is refused.
    await move(pump, yard);
    let moving: ReturnType<typeof call> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
        bay,
      ]);
      moving = call(ada, "POST", `/api/assets/${pump}/move`, {
        from,
        to: { location_id: bay, parent_id: null },
      });
      await waiting();
      await removeRecord(tx, "location", bay);
    });
    const refused = await moving;
    assert.deepEqual(
      [refused?.status, refused?.body],
      [409, { error: "asset_location_missing" }],
    );
    assert.equal((await rowOf("asset", pump)).location_id, yard);
  });

  it("every link to an asset or location is guarded, and looked at by an undo", async () => {
    const links = await h.pool.query<{ link: string; guard: string | null }>(
      `SELECT c.conrelid::regclass || '.' || a.attname AS link,
              pg_get_triggerdef(t.oid) AS guard, a.attname AS column
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       LEFT JOIN pg_trigger t ON t.tgrelid = c.conrelid AND t.tgname = 'hum_undone_link'
       WHERE c.contype = 'f' AND c.confrelid IN ('asset'::regclass, 'location'::regclass)
       ORDER BY 1`,
    );
    const source = (await import("node:fs")).readFileSync(
      new URL("../src/import-undo.ts", import.meta.url),
      "utf8",
    );
    const missing = links.rows.filter(({ link, guard }) => {
      const [table, column] = link.split(".");
      if (!guard?.includes(`'${column}'`)) return true;
      // An asset's history is no dependent.
      return (
        table !== "asset_event" &&
        !new RegExp(`${table} x[^}]*x\\.${column}\\b`).test(
          source.replaceAll("...ON_ASSET", 'links: "x.asset_id"'),
        )
      );
    });
    assert.ok(links.rows.length > 30);
    assert.deepEqual(
      // The migration says why an asset's history isn't guarded on its assets.
      missing
        .map((m) => m.link)
        .filter((l) => !/^asset_event\..*(asset|parent)_id$/.test(l)),
      [],
      "add the column to a hum_undone_link trigger in a new migration, and to DEPENDENTS in import-undo.ts",
    );
  });

  it("is quiet, and the trail names the person and the import", async () => {
    const noise = () =>
      Promise.all(
        ["hum_event", "notification", "notification_item", "mail_queue"].map(
          (table) => count(h.pool, `SELECT count(*) AS n FROM ${table}`),
        ),
      );
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    await retire(idOf(pumps, "A2"));
    const before = await noise();
    const grace = await h.person("Grace Hale");
    await make("site_member", { person_id: grace, roles: ["Admin"] });
    const who = h.bearer((await h.signIn(grace)).token);
    assert.equal((await send(pumps, await look(pumps), who)).status, 200);
    assert.deepEqual(await noise(), before);

    const { body } = await call(
      ada,
      "GET",
      `/api/sites/${site}/audit?source=Import`,
    );
    const shown = parseAuditPage(body).entries.filter(
      (e) => e.sourceBy?.name === "Grace Hale",
    );
    assert.deepEqual(shown.map((e) => [e.action, e.name]).sort(), [
      ["Kept, with its import undone", "Coil press"],
      ["Kept, with its import undone", "Coil pump"],
      ["Removed by undoing an import", "Quench fan"],
    ]);
    const stored = await h.pool.query(
      `SELECT DISTINCT source, source_id, created_by, actor_role FROM audit_entry
       WHERE site_id = $1 AND created_by = $2 AND source_id IS NOT NULL`,
      [site, grace],
    );
    assert.deepEqual(stored.rows, [
      {
        source: "import",
        source_id: pumps.id,
        created_by: grace,
        actor_role: "Admin",
      },
    ]);
  });

  it("phones drop the undone records, and an edit made meanwhile goes to a person", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    const [press, pump, fan] = ["A1", "A2", "A3"].map((id) => idOf(pumps, id));
    assert.ok(press && pump && fan);
    await retire(pump);
    const { person, phone } = await phoneOf(["Manager"]);
    const names = () =>
      phone.store
        .records("asset")
        .filter((r) => !r.data.deleted_at)
        .map((r) => r.data.name)
        .sort();
    assert.deepEqual(names(), ["Coil press", "Coil pump", "Quench fan"]);
    const edits = [press, fan].map((id) =>
      phone.store.update("asset", id, { model: "QF-9" }),
    );
    const moved = phone.store.command("asset", fan, {
      kind: "state",
      from: "in_service",
      to: "out_of_service",
      reason: null,
    });

    await undo(pumps);
    const before = [await rowOf("asset", press), await rowOf("asset", fan)];
    await phone.engine.syncUntilDrained();
    assert.deepEqual(names(), []);
    assert.deepEqual(
      [await rowOf("asset", press), await rowOf("asset", fan)],
      before,
    );
    const waiting = await h.pool.query(
      `SELECT * FROM sync_conflict
       WHERE id = ANY ($1::uuid[]) ORDER BY record_id = $2 DESC`,
      [await conflictsBy(h.pool, person), press],
    );
    assert.deepEqual(
      waiting.rows.map((c) => [
        c.change_id,
        c.record_id,
        c.field,
        c.client_value,
        c.status,
      ]),
      [press, fan].map((id, i) => [edits[i], id, "model", "QF-9", "open"]),
    );
    assert.deepEqual(
      phone.store.notApplied().map((c) => c.change.change_id),
      [moved],
    );
    const inbox = parseConflictsView(
      (await call(ada, "GET", `/api/sites/${site}/conflicts`)).body,
    );
    assert.deepEqual(
      inbox.open.map((c) => c.conflict.record_id).sort(),
      [press, fan].sort(),
    );

    // Settling either way answers the edit and brings nothing back.
    for (const [i, { id, server_field_version }] of waiting.rows.entries())
      phone.store.command("sync_conflict", id, {
        kind: "settle",
        keep: i ? "server" : "device",
        seen: server_field_version,
      });
    await phone.engine.syncUntilDrained();
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM sync_conflict WHERE site_id = $1 AND status = 'resolved'",
        [site],
      ),
      2,
    );
    assert.deepEqual([names(), await listed("asset")], [[], []]);
  });

  describe("a late entry on a record the undo took away", () => {
    const EDIT = { asset: { model: "QF-9" }, location: { name: "Dry Yard" } };
    const STOPPED = {
      op: "command" as const,
      fields: {
        kind: "state",
        from: "in_service",
        to: "out_of_service",
        reason: null,
      },
    };

    async function sendOne(
      from: Device,
      change: Pick<Change, "table" | "record_id" | "op" | "fields" | "access">,
    ): Promise<Receipt> {
      const { receipts } = await from.transport.push({
        changes: [
          {
            change_id: randomUUID(),
            site_id: site,
            made_at: new Date().toISOString(),
            base: {},
            ...change,
          },
        ],
      });
      const receipt = receipts[0];
      assert.ok(receipt);
      return receipt;
    }

    /** A change queued before its author's access ended, so it waits in review. */
    async function lateOn(
      from: Device,
      table: Kind,
      id: string,
      change: Pick<Change, "op" | "fields"> = {
        op: "update",
        fields: EDIT[table],
      },
    ) {
      const receipt = await sendOne(from, {
        table,
        record_id: id,
        access: 7,
        ...change,
      });
      assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
      return {
        table,
        id,
        review: receipt.outcome === "late" ? receipt.review_id : "",
      };
    }
    type Late = Awaited<ReturnType<typeof lateOn>>;

    /** Late entries on a removed asset, a kept one and a removed location, before the undo. */
    async function setUp() {
      await run("location", HALLS);
      const yards = await run("location", "ID,Name\nY1,Yard\n");
      const pumps = await run("asset", PUMPS);
      const [press, pump, fan] = ["A1", "A2", "A3"].map((id) =>
        idOf(pumps, id),
      );
      assert.ok(press && pump && fan);
      await retire(pump);
      const author = (await phoneOf(["Planner"])).phone;
      return {
        pump,
        author,
        reviewer: (await phoneOf(["Supervisor"])).phone,
        entries: [
          await lateOn(author, "asset", fan),
          await lateOn(author, "asset", fan, STOPPED),
          await lateOn(author, "asset", press),
          await lateOn(author, "asset", press, STOPPED),
          await lateOn(author, "location", idOf(yards, "Y1")),
        ],
        undoBoth: async () => {
          await undo(pumps);
          await undo(yards);
        },
      };
    }

    const decide = (
      from: Device,
      review: string,
      fields: Record<string, Json>,
    ) =>
      sendOne(from, {
        table: "sync_conflict",
        record_id: review,
        op: "command",
        fields,
      });
    const accept = async (from: Device, { table, id, review }: Late) =>
      decide(from, review, {
        kind: "accept",
        seen: (await rowOf(table, id)).version,
      });

    const recordsOf = (entries: Late[]) =>
      Promise.all(entries.map(({ table, id }) => rowOf(table, id)));

    /** Every conflict row at the site: its route, status and answer. */
    const conflicts = async () =>
      (
        await h.pool.query(
          `SELECT id, route, status, resolution, reject_reason
           FROM sync_conflict WHERE site_id = $1`,
          [site],
        )
      ).rows;
    const waiting = (entries: Late[]) =>
      entries.map(({ review }) => ({
        id: review,
        route: "review_queue",
        status: "open",
        resolution: null,
        reject_reason: null,
      }));
    const byId = <T extends { id: string }>(rows: T[]) =>
      rows.toSorted((a, b) => a.id.localeCompare(b.id));

    async function pastUndo(): Promise<number> {
      skew += REVIEW_UNDO_GRACE_MS + 1;
      return h.sync.finalizeDue();
    }

    async function refusesEach(reviewer: Device, entries: Late[]) {
      const before = await recordsOf(entries);
      for (const entry of entries) {
        const receipt = await accept(reviewer, entry);
        assert.equal(
          receipt.outcome === "refused" ? receipt.reason : receipt.outcome,
          "unknown_record",
          entry.table,
        );
      }
      assert.equal(await pastUndo(), 0);
      assert.deepEqual(byId(await conflicts()), byId(waiting(entries)));
      assert.deepEqual(await recordsOf(entries), before);
    }

    it("can't be accepted: it stays open, writes nothing, and can be rejected", async () => {
      const { reviewer, entries, undoBoth } = await setUp();
      await undoBoth();
      await refusesEach(reviewer, entries);
      const before = await recordsOf(entries);
      for (const { review } of entries)
        assert.equal(
          (
            await decide(reviewer, review, {
              kind: "reject",
              reason: "The import was undone",
            })
          ).outcome,
          "applied",
        );
      assert.equal(await pastUndo(), entries.length);
      assert.deepEqual(
        byId(await conflicts()),
        byId(
          waiting(entries).map((c) => ({
            ...c,
            status: "resolved",
            resolution: "rejected",
            reject_reason: "The import was undone",
          })),
        ),
      );
      assert.deepEqual(await recordsOf(entries), before);
    });

    it("accepted before the undo, it opens again when the accept would be written", async () => {
      const { reviewer, entries, undoBoth } = await setUp();
      for (const entry of entries)
        assert.equal((await accept(reviewer, entry)).outcome, "applied");
      await undoBoth();
      const before = await recordsOf(entries);
      assert.equal(await pastUndo(), entries.length);
      assert.deepEqual(byId(await conflicts()), byId(waiting(entries)));
      assert.deepEqual(await recordsOf(entries), before);
      await refusesEach(reviewer, entries);
    });

    it("on a kept Retired asset is still accepted as a note", async () => {
      const { author, reviewer, pump, undoBoth } = await setUp();
      const entry = await lateOn(author, "asset", pump);
      await undoBoth();
      const before = await recordsOf([entry]);
      assert.equal((await accept(reviewer, entry)).outcome, "applied");
      assert.equal(await pastUndo(), 1);
      assert.equal(
        (await conflicts()).find((c) => c.id === entry.review)?.resolution,
        "noted",
      );
      assert.deepEqual(await recordsOf([entry]), before);
    });
  });

  it("what a phone makes on an undone record is refused by name, stays on the phone and holds nothing up", async () => {
    await run("location", HALLS);
    const yards = await run("location", "ID,Name\nY1,Yard\n");
    const pumps = await run("asset", `${PUMPS}A4,Yard crane,Yard,\n`);
    const [press, pump, fan, crane] = ["A1", "A2", "A3", "A4"].map((id) =>
      idOf(pumps, id),
    );
    const yard = idOf(yards, "Y1");
    assert.ok(press && pump && fan && crane);
    await retire(pump);
    const dock = await make("location", { name: "Dock" });
    const lift = await make("asset", { name: "Dock lift", location_id: dock });
    const { person, phone } = await phoneOf(["Planner", "Technician"]);

    const made: Array<{ id: string; why: string; fields: Values }> = [];
    const placeOf = async (asset: string): Promise<string> =>
      (await rowOf("asset", asset)).location_id;
    const job = (asset: string | null, location: string) => ({
      title: "Belt squeals",
      asset_id: asset,
      location_id: location,
      work_type: "breakdown" as const,
      urgency: "high" as const,
    });
    const flag = (asset: string | null, location: string, why: string) => {
      const fields = {
        name: "Small pump by the drain",
        location_id: location,
        near_asset_id: asset,
        note: "Hums when the belt runs",
        photo_id: null,
      };
      const { record_id: id } = phone.store.create(
        "equipment_flag",
        site,
        fields,
      );
      made.push({ id, why, fields });
    };
    const plan = (asset: string | null, location: string, why: string) => {
      const fields = job(asset, location);
      const { record_id: id } = phone.store.create("work_order", site, fields);
      made.push({ id, why, fields });
    };
    // Removed assets, one of them in a removed location, and a kept one.
    for (const asset of [fan, crane, press]) {
      const at = await placeOf(asset);
      plan(asset, at, "work_order_asset_missing");
      const fields = { ...job(asset, at), asset_id: asset };
      made.push({
        id: phone.store.createAndStart(site, fields, {
          person_id: person,
          machine_stopped: true,
          timer_snapshot: [],
        }),
        why: "work_order_asset_missing",
        fields,
      });
    }
    flag(fan, dock, "flag_asset_missing");
    flag(press, dock, "flag_asset_missing");
    plan(null, yard, "work_order_location_missing");
    flag(null, yard, "flag_location_missing");
    phone.store.update("asset", lift, { model: "DL-2" });

    await undo(pumps);
    await undo(yards);
    const gone = async () => [
      await rowOf("asset", fan),
      await rowOf("asset", press),
      await rowOf("asset", crane),
      await rowOf("location", yard),
    ];
    const before = await gone();
    await phone.engine.syncUntilDrained();

    assert.equal(phone.store.pendingCount(), 0);
    assert.deepEqual(
      phone.store.notApplied().map(({ change, reason, detail }) => ({
        id: change.record_id,
        reason,
        why: detail,
        fields: change.fields,
      })),
      made.map((m) => ({ ...m, reason: "invalid" })),
    );
    for (const table of [
      "work_order",
      "work_order_time",
      "asset_downtime",
      "equipment_flag",
      "sync_conflict",
    ])
      assert.equal(
        await count(
          h.pool,
          `SELECT count(*) AS n FROM ${table} WHERE site_id = $1`,
          [site],
        ),
        0,
        table,
      );
    assert.deepEqual(await gone(), before);
    assert.equal((await rowOf("asset", lift)).model, "DL-2");
  });

  it("only an Admin of the site may look or undo", async () => {
    const halls = await run("location", HALLS);
    const ready = await look(halls);
    const manager = await h.person(`Mona ${randomUUID().slice(0, 6)}`);
    await make("site_member", { person_id: manager, roles: ["Manager"] });
    const mona = h.bearer((await h.signIn(manager)).token);
    const stranger = h.bearer(
      (await h.signIn(await h.person(`Sol ${randomUUID().slice(0, 6)}`))).token,
    );
    for (const [who, status] of [
      [mona, 403],
      [stranger, 404],
    ] as const) {
      assert.equal((await call(who, "GET", undoPath(halls))).status, status);
      assert.equal((await send(halls, ready, who)).status, status);
    }
    const here = undoPath(halls);
    const other = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, []))
      .id;
    const there = here.replace(site, other);
    assert.equal((await call(ada, "GET", there)).status, 404);
    const body = { digest: ready.state === "ready" ? ready.digest : "" };
    assert.equal((await call(ada, "POST", there, body)).status, 404);
    for (const bad of [{}, { digest: 1 }, { ...body, force: true }])
      assert.equal((await call(ada, "POST", here, bad)).status, 400);
    assert.deepEqual(await listed("location"), ["Coil Bay", "Kiln Hall"]);
  });

  it("an import undone whole can come in again, matched another way", async () => {
    const first = await run("location", HALLS, null);
    await undo(first);
    const second = await run("location", HALLS);
    assert.deepEqual([second.number, second.counts.new], [2, 2]);
    const again = await call(ada, "GET", `${imports()}/${first.id}`);
    const report = parseImportReport(again.body);
    assert.equal(report.undone?.by, "Ada Admin");
    assert.deepEqual(report.outcomes, first.outcomes);
  });

  it("a record kept from a later import holds how its source is identified", async () => {
    const heads = "ID,Tag,Name,Location\n";
    const [press, pump] = ["A1,T1,Coil press,Yard\n", "A2,T2,Coil pump,Yard\n"];
    const refused = async (identify: string | null, continues?: string) => {
      const upload = sourceFile(file("asset", heads + pump, identify));
      const sent = {
        files: [
          {
            ...upload,
            sources: upload.sources.map((s) => ({ ...s, continues })),
          },
        ],
      };
      const { status, body } = await call(
        ada,
        "POST",
        `${imports()}/preview`,
        sent,
      );
      const made = await call(ada, "POST", imports(), {
        ...sent,
        id: randomUUID(),
        digest: "0".repeat(64),
      });
      assert.deepEqual([made.status, made.body], [status, body]);
      return { status, body };
    };
    for (const retired of [true, false]) {
      site = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
      await make("location", { name: "Yard" });
      const first = await run("asset", heads + press);
      const later = await run("asset", heads + press + pump);
      const id = idOf(later, "A2");
      if (retired) await retire(id);
      await undo(later);
      await undo(first);
      if (!retired) {
        const again = await run("asset", heads + pump, "Tag");
        assert.equal(again.counts.new, 1);
        continue;
      }
      const at = { source: "assets.csv", kind: "asset" };
      assert.deepEqual(await refused(null), {
        status: 409,
        body: { error: "needs_identifying_column", ...at },
      });
      assert.deepEqual(await refused("Tag", later.id), {
        status: 409,
        body: {
          error: "identified_by_other_column",
          batch: later.number,
          column: 0,
          ...at,
        },
      });
      const again = await run(
        "asset",
        `${heads}${pump}A9,T9,Spare hoist,Yard\n`,
      );
      assert.deepEqual(
        again.outcomes.map((o) => [o.source_id, o.result, o.reason?.code]),
        [
          ["A2", "refreshed", "refreshed"],
          ["A9", "new", undefined],
        ],
      );
      const rows = await h.pool.query(
        "SELECT id FROM asset WHERE site_id = $1 AND name = 'Coil pump'",
        [site],
      );
      assert.deepEqual(rows.rows, [{ id }]);
    }
  });

  it("importing again brings a kept record back, never as a second copy", async () => {
    await run("location", HALLS);
    const pumps = await run("asset", PUMPS);
    await retire(idOf(pumps, "A2"));
    const { kept } = await undo(pumps);
    const again = await run("asset", PUMPS);
    assert.deepEqual(
      again.outcomes.map((o) => [o.source_id, o.result, o.record_id]),
      [
        ["A1", "refreshed", idOf(pumps, "A1")],
        ["A2", "refreshed", idOf(pumps, "A2")],
        ["A3", "new", idOf(again, "A3")],
      ],
    );
    for (const { id } of kept)
      assert.equal((await rowOf("asset", id)).undone_at, null);
    const first = await call(ada, "GET", `${imports()}/${pumps.id}`);
    assert.deepEqual(parseImportReport(first.body).kept, kept);
  });
});
