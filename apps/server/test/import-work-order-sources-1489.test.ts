import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import {
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { holdWorkFromBefore } from "../src/approval-upgrade.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Whose record a work order's old number, and the numbers it links by, mean:
// two old systems can each have a W1 and an A1 (Import rule 14). And what a
// refresh in the same import, or an earlier undo, does to what it is on.

type Body = Record<string, unknown>;
type Says = Body & { continues?: string | null; system?: string };

const FIELDS: Partial<Record<ImportKind, Record<string, ImportField>>> = {
  location: { Name: "name" },
  asset: { Name: "name", At: "location" },
  work_order: { Title: "name", Asset: "asset", Location: "location" },
};

/** One CSV of one kind. Its work is all open unless `blanks` says otherwise. */
function file(name: string, kind: ImportKind, says: Says, ...lines: string[]) {
  const heads = lines[0]?.split(",") ?? [];
  const mapping: ImportMapping = {
    kind,
    columns: heads.map((head) => FIELDS[kind]?.[head] ?? null),
    identify: heads.indexOf("ID"),
    ...(kind === "work_order" && {
      blanks: {
        status: "approved",
        priority: "normal",
        work_type: "corrective",
      },
    }),
  };
  return {
    file_name: name,
    file: Buffer.from(lines.join("\n")).toString("base64"),
    sources: [{ sheet: null, header_row: 1, mappings: [mapping], ...says }],
  };
}
const north = { continues: null, system: "north" };
const south = { continues: null, system: "south" };

describe("whose work order an old number is (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let ada: Record<string, string>;
  let n = 0;

  before(async () => {
    h = await startSyncHarness();
  });
  after(() => h.close());
  beforeEach(async () => {
    const importer = await h.person(`Importer ${++n}`);
    site = await h.createSite(`Plant ${n}`, [importer], ["Admin"]);
    ada = h.bearer((await h.signIn(importer)).token);
  });

  async function call(method: string, path: string, body?: Body) {
    const res = await h.app.request(
      `http://hum.test/api/sites/${site.id}/imports${path}`,
      {
        method,
        headers: { "content-type": "application/json", ...ada },
        ...(body && { body: JSON.stringify(body) }),
      },
    );
    return { status: res.status, body: await res.json() };
  }
  async function preview(...files: ReturnType<typeof file>[]) {
    const res = await call("POST", "/preview", { files });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  async function load(...files: ReturnType<typeof file>[]) {
    const { digest } = await preview(...files);
    const res = await call("POST", "", { files, id: randomUUID(), digest });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  async function undo(id: string) {
    const plan = parseImportUndo((await call("GET", `/${id}/undo`)).body);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    const res = await call("POST", `/${id}/undo`, { digest: plan.digest });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  const told = ({ outcomes }: ImportPreview | ImportReport) =>
    outcomes
      .filter((o) => o.kind === "work_order")
      .map((o) => [o.name, o.reason?.code ?? o.result]);
  const reasonOf = ({ outcomes }: ImportPreview | ImportReport, name: string) =>
    outcomes.find((o) => o.name === name)?.reason;
  const idOf = ({ outcomes }: ImportReport, name: string) => {
    const id = outcomes.find((o) => o.name === name)?.record_id;
    assert.ok(id, name);
    return id;
  };
  /** The site's live work orders, with the asset and location each is on. */
  const work = async () =>
    (
      await h.pool.query(
        `SELECT w.title, a.name AS asset, l.name AS location
         FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id
         JOIN location l ON l.id = w.location_id
         WHERE w.site_id = $1 AND w.deleted_at IS NULL AND w.undone_at IS NULL
         ORDER BY w.title`,
        [site.id],
      )
    ).rows.map((r) => [r.title, r.asset, r.location]);
  const cancel = (id: string) =>
    withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query("SELECT set_config('hum.reason', 'No need', true)");
      await updateRecord(tx, "work_order", id, { status: "cancelled" });
    });

  /** Two systems, each with its own L1, A1 and W1. */
  const both = () =>
    load(
      file("n-places.csv", "location", north, "ID,Name", "L1,North bay"),
      file("n-assets.csv", "asset", north, "ID,Name,At", "A1,Mill,L1"),
      file("n-work.csv", "work_order", north, "ID,Title,Asset", "W1,Oil,A1"),
      file("s-places.csv", "location", south, "ID,Name", "L1,South bay"),
      file("s-assets.csv", "asset", south, "ID,Name,At", "A1,Press,L1"),
      file("s-work.csv", "work_order", south, "ID,Title,Asset", "W1,Clean,A1"),
    );

  it("keeps two systems' same numbers apart, and each on its own asset", async () => {
    await both();
    assert.deepEqual(await work(), [
      ["Clean", "Press", "South bay"],
      ["Oil", "Mill", "North bay"],
    ]);
  });

  it("takes the pages of one system's export as one, and refuses two that differ", async () => {
    await both();
    const at = "ID,Title,Location";
    const pages = [
      file("p1.csv", "work_order", north, at, "W1,Grease,North bay"),
      file("p2.csv", "work_order", north, at, "W1,Grease,North bay"),
    ];
    const alone = { continues: null, system: "third" };
    const third = pages.map((page) => ({
      ...page,
      sources: page.sources.map((s) => ({ ...s, ...alone })),
    }));
    // A third system never names what the other two gave by name either.
    const asked = await preview(...third);
    assert.deepEqual(told(asked), [["Grease", "ambiguous"]]);
    const code = await h.pool.query(
      "SELECT code FROM location WHERE site_id = $1 AND name = 'North bay'",
      [site.id],
    );
    const by = (title: string, name: string) =>
      file(name, "work_order", alone, at, `W1,${title},${code.rows[0].code}`);
    assert.deepEqual(
      told(await preview(by("Grease", "p1.csv"), by("Grease", "p2.csv"))),
      [["Grease", "new"]],
    );
    assert.deepEqual(
      told(await preview(by("Grease", "p1.csv"), by("Paint", "p2.csv"))),
      [["Grease", "rows_differ"]],
    );
  });

  it("finds each system's own the next time, and one from a new system is new", async () => {
    const { id } = await both();
    const heads = "ID,Title,Asset";
    const again = await preview(
      file(
        "n2.csv",
        "work_order",
        { continues: id, continues_file: "n-work.csv" },
        heads,
        "W1,Oil,A1",
      ),
      file(
        "s2.csv",
        "work_order",
        { continues: id, continues_file: "s-work.csv" },
        heads,
        "W1,Oil,A1",
        "W2,Paint,A1",
      ),
    );
    assert.deepEqual(
      again.outcomes.map((o) => [o.name, o.result]),
      [
        ["Oil", "no_change"],
        ["Oil", "refreshed"],
        ["Paint", "new"],
      ],
    );
    const theirs = again.outcomes[1]?.reason;
    assert.deepEqual(theirs?.code === "refreshed" && theirs.differences, [
      { field: "name", hum: "Clean", file: "Oil" },
    ]);
  });

  it("lists only the continued list and never matches a title alone", async () => {
    const first = await both();
    const later = await load(
      file(
        "next.csv",
        "work_order",
        { continues: first.id, continues_file: "n-work.csv" },
        "ID,Title,Asset",
        "W2,Oil,A1",
      ),
    );
    assert.equal(later.counts.new, 1);
    assert.notEqual(idOf(later, "Oil"), idOf(first, "Oil"));
    assert.deepEqual(
      later.missing.map((m) => m.id),
      [idOf(first, "Oil")],
    );
    assert.equal((await work()).length, 3);
  });

  it("never links to another system's asset by its number, and says which it could mean", async () => {
    await load(
      file("places.csv", "location", north, "ID,Name", "L1,North bay"),
      file("assets.csv", "asset", north, "ID,Name,At", "A1,Mill,L1"),
    );
    const asked = await preview(
      file("s.csv", "work_order", south, "ID,Title,Asset", "W1,Oil,A1"),
    );
    const { rows } = await h.pool.query(
      "SELECT code FROM asset WHERE site_id = $1",
      [site.id],
    );
    assert.deepEqual(reasonOf(asked, "Oil"), {
      code: "ambiguous",
      field: "asset",
      value: "A1",
      matches: [{ by: "code", value: rows[0].code }],
    });
  });

  it("puts work where a refresh in the same import moves its asset, and undoes both", async () => {
    const first = await load(
      file("places.csv", "location", north, "ID,Name", "L1,Bay", "L2,Yard"),
      file("assets.csv", "asset", north, "ID,Name,At", "A1,Mill,L1"),
    );
    const from = (continues_file: string) => ({
      continues: first.id,
      continues_file,
    });
    const report = await load(
      file(
        "assets.csv",
        "asset",
        from("assets.csv"),
        "ID,Name,At",
        "A1,Mill,L2",
      ),
      file(
        "work.csv",
        "work_order",
        from("assets.csv"),
        "ID,Title,Asset",
        "W1,Oil,A1",
      ),
    );
    assert.equal(report.counts.refreshed, 1);
    assert.deepEqual(await work(), [["Oil", "Mill", "Yard"]]);
    const done = await undo(report.id);
    assert.equal(done.refreshes?.restored, 1);
    assert.deepEqual(await work(), []);
    const { rows } = await h.pool.query(
      `SELECT l.name FROM asset a JOIN location l ON l.id = a.location_id
       WHERE a.site_id = $1 AND a.deleted_at IS NULL`,
      [site.id],
    );
    assert.deepEqual(rows, [{ name: "Bay" }]);
  });

  it("never puts work on what an undo hid, and brings a kept order back with its asset, never twice", async () => {
    const kept = [
      file("places.csv", "location", north, "ID,Name", "L1,Bay"),
      file("assets.csv", "asset", north, "ID,Name,At", "A1,Mill,L1"),
      file("work.csv", "work_order", north, "ID,Title,Asset", "W1,Oil,A1"),
    ];
    const report = await load(...kept);
    await cancel(idOf(report, "Oil"));
    const done = await undo(report.id);
    assert.deepEqual(done.kept.map((k) => [k.kind, k.reason]).sort(), [
      ["asset", "linked"],
      ["location", "linked"],
      ["work_order", "cancelled"],
    ]);
    const says = (continues_file: string) => ({
      continues: report.id,
      continues_file,
    });
    const asked = await preview(
      file(
        "work.csv",
        "work_order",
        says("work.csv"),
        "ID,Title,Asset",
        "W1,Oil,A1",
        "W2,Paint,A1",
      ),
    );
    assert.deepEqual(told(asked), [
      ["Oil", "unknown"],
      ["Paint", "unknown"],
    ]);
    // The asset's own file brings it back, and new work goes on it.
    const back = await load(
      file("places.csv", "location", says("places.csv"), "ID,Name", "L1,Bay"),
      file(
        "assets.csv",
        "asset",
        says("assets.csv"),
        "ID,Name,At",
        "A1,Mill,L1",
      ),
      file(
        "work.csv",
        "work_order",
        says("work.csv"),
        "ID,Title,Asset",
        "W1,Oil,A1",
        "W2,Paint,A1",
      ),
    );
    assert.deepEqual(told(back), [
      ["Oil", "refreshed"],
      ["Paint", "new"],
    ]);
    assert.equal(idOf(back, "Oil"), idOf(report, "Oil"));
    assert.deepEqual(await work(), [
      ["Oil", "Mill", "Bay"],
      ["Paint", "Mill", "Bay"],
    ]);
  });

  it("asks nobody for approval, tells nobody, and moves no stock, time or cost", async () => {
    await withActor(h.pool, h.admin, async (tx) => {
      const backup = await createRecord(tx, "person", {
        organisation_id: site.organisation_id,
        name: "Backup",
      });
      await createRecord(tx, "approval_rule", {
        site_id: site.id,
        position: 1,
        name: "All work",
        approver_role: "Manager",
        backup_person_id: backup.id,
      });
      await updateRecord(tx, "site", site.id, { approval_rules_on: true });
    });
    const quiet = [
      "hum_event",
      "mail_delivery",
      "notification",
      "part_movement",
      "work_order_approval",
      "work_order_other_cost",
      "work_order_time",
      "work_order_time_cost",
    ];
    const totals = async () =>
      (
        await h.pool.query(
          quiet
            .map((t) => `SELECT '${t}' AS name, count(*)::int AS n FROM ${t}`)
            .join(" UNION ALL "),
        )
      ).rows;
    const was = await totals();
    const { id } = await both();
    assert.deepEqual(await totals(), was);
    const next = await load(
      file(
        "later.csv",
        "work_order",
        { continues: id, continues_file: "n-work.csv" },
        "ID,Title,Asset",
        "W1,Grease,A1",
      ),
    );
    assert.equal(next.counts.refreshed, 1);
    assert.deepEqual(next.missing, []);
    assert.deepEqual(await totals(), was);
    assert.equal((await undo(next.id)).refreshes?.restored, 1);
    assert.deepEqual(await totals(), was);
    // Nor when the server starts again and looks for work nobody was asked about.
    await holdWorkFromBefore(h.pool);
    assert.deepEqual(await totals(), was);
    await undo(id);
    assert.deepEqual(await totals(), was);
  });
});
