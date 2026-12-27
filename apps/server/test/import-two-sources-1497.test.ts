import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportPreview,
  type ImportReport,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { editsSince } from "../src/import-history.ts";
import { asked, from, needed, takingSuggestions } from "./import-answers.ts";
import {
  again,
  asFiles,
  asSheets,
  asSplit,
  type Choice,
  type Kind,
  orders,
  type Part,
  randomFrom,
  type Sent,
  type Way,
} from "./import-parts.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Values = Record<string, unknown>;
/** Two old systems: nothing but the numbers in them is alike. */
const HEADS = {
  x: { location: "ID,Name,Parent", asset: "ID,Name,Location,Parent,Serial" },
  y: { location: "Key,Title,Under", asset: "Key,Title,Place,Under,Make" },
} as const;
type Source = keyof typeof HEADS;
const SOURCES = ["x", "y"] as const;

const ROWS = {
  x: {
    location: ["L1,Kiln Hall,", "L2,Coil Bay,L1", "L3,Dock,"],
    asset: ["A1,Press,L2,,S1", "A2,Guard,L2,A1,S2", "A3,Fan,L1,,S3"],
  },
  y: {
    location: ["L1,Tank Farm,", "L2,Gate,L1", "K4,Weighbridge,L2"],
    asset: ["A1,Mixer,L1,,Halden", "A2,Motor,L1,A1,Halden", "B4,Scale,K4,,"],
  },
} as const;

/** A table of one source: `x-assets`, or `x-assets-2` for its second page. */
const part = (
  source: Source,
  kind: Kind,
  rows: readonly string[],
  { id, page, ...choice }: Choice & { id?: string; page?: number } = {},
): Part => ({
  name: `${source}-${kind}s${page ? `-${page}` : ""}`,
  kind,
  csv: [
    id === undefined
      ? HEADS[source][kind]
      : HEADS[source][kind].replace(/^[^,]*/, id),
    ...rows,
  ].join("\n"),
  choice,
});

const sourceOf = (file: string | undefined) =>
  /(?:^|› )([xy])-/.exec(file ?? "")?.[1] ?? "";
const outcomesOf = (seen: Pick<ImportPreview, "outcomes">, source: Source) =>
  seen.outcomes.filter((o) => sourceOf(o.origins?.[0]?.source) === source);
/** Each outcome as `y A1 refreshed`, with the reason when it says more. */
const said = (seen: Pick<ImportPreview, "outcomes">) =>
  seen.outcomes.map((o) =>
    [
      sourceOf(o.origins?.[0]?.source),
      o.source_id,
      o.result,
      ...(o.reason && o.reason.code !== o.result ? [o.reason.code] : []),
    ].join(" "),
  );
describe("files of two sources in one import (#1497)", () => {
  let h: SyncHarness;
  let ada: Record<string, string>;
  let site: string;

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  const newSite = async () =>
    (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
  beforeEach(async () => {
    site = await newSite();
  });

  async function call(method: string, path: string, body?: Values) {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(ada),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Values };
  }
  const imports = () => `/api/sites/${site}/imports`;
  const see = (files: readonly Sent[]) =>
    call("POST", `${imports()}/preview`, { files });
  const answers = takingSuggestions((body) =>
    call("POST", `${imports()}/preview`, body),
  );
  const confirm = (
    files: readonly Sent[],
    digest: string,
    id: string = randomUUID(),
  ) => call("POST", imports(), { ...answers.sent({ files }), id, digest });
  async function previewSent(files: readonly Sent[]): Promise<ImportPreview> {
    const { status, body } = await answers.preview({ files });
    assert.equal(status, 200, JSON.stringify(body));
    return parseImportPreview(body);
  }
  async function runSent(files: readonly Sent[]): Promise<ImportReport> {
    const { digest } = await previewSent(files);
    const { status, body } = await confirm(files, digest);
    assert.equal(status, 201, JSON.stringify(body));
    return parseImportReport(body);
  }
  const preview = (...parts: Part[]) => previewSent(asFiles(parts));
  const run = (...parts: Part[]) => runSent(asFiles(parts));
  /** Both routes refuse the files the same way, and write nothing. */
  async function refused(files: readonly Sent[], error: Values, status = 409) {
    const was = await database();
    const seen = await see(files);
    assert.deepEqual([seen.status, seen.body], [status, error]);
    const sent = await confirm(files, "0".repeat(64));
    assert.deepEqual([sent.status, sent.body], [status, error]);
    assert.deepEqual(await database(), was);
  }
  /** A checksum of every table. Only the session reading it may move. */
  async function database() {
    const { rows: tables } = await h.pool.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         AND table_name <> 'auth_session' ORDER BY 1`,
    );
    const { rows } = await h.pool.query(
      tables
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS sum FROM "${name}" t`,
        )
        .join(" UNION ALL ")
        .concat(" ORDER BY name"),
    );
    return rows;
  }

  /** Stored as it was before Hum kept these with each file. */
  async function asBefore(...keys: string[]) {
    await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
    await h.pool.query(
      `UPDATE import_batch SET sources = (SELECT jsonb_agg(s - $2::text[])
         FROM jsonb_array_elements(sources) s) WHERE site_id = $1`,
      [site, ["first_system", "continues_file", "system", ...keys]],
    );
    await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
  }
  const codeOf = async (kind: Kind, key: string): Promise<string> =>
    (
      await h.pool.query(`SELECT code FROM ${kind} WHERE id = $1`, [
        await idOf(kind, key),
      ])
    ).rows[0].code;

  /** Every record by the file that made it, with its links the same way. */
  async function records(): Promise<
    { id: string; key: string; kind: Kind; name: string; row: Values }[]
  > {
    const { rows } = await h.pool.query(
      `SELECT r.record_id AS id, r.kind, r.source_id AS number,
         r.origins -> 0 ->> 'source' AS file, to_jsonb(coalesce(a, l)) AS row
       FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
       LEFT JOIN LATERAL (SELECT to_jsonb(t) AS a FROM asset t WHERE t.id = r.record_id) a ON true
       LEFT JOIN LATERAL (SELECT to_jsonb(t) AS l FROM location t WHERE t.id = r.record_id) l ON true
       WHERE b.site_id = $1 AND r.result = 'new'`,
      [site],
    );
    return rows
      .filter((r) => r.row.deleted_at === null)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        key: `${sourceOf(r.file)} ${r.number}`,
        name: r.row.name,
        row: r.row,
      }))
      .sort((a, b) => (`${a.kind}${a.key}` < `${b.kind}${b.key}` ? -1 : 1));
  }
  /** What an import may change of each record, in words no two sites differ in. */
  async function state(source?: Source): Promise<string[]> {
    const all = await records();
    const keyOf = (id: unknown) => all.find((r) => r.id === id)?.key ?? "-";
    return all
      .filter((r) => !source || r.key.startsWith(source))
      .map(({ key, kind, row }) =>
        [
          kind,
          key,
          row.name,
          `under ${keyOf(row.parent_id)}`,
          ...(kind === "asset"
            ? [
                `at ${keyOf(row.location_id)}`,
                row.serial_number,
                row.make,
                row.state,
              ]
            : []),
          row.undone_at === null ? "" : "hidden",
        ].join(" | "),
      );
  }
  async function idOf(kind: Kind, key: string): Promise<string> {
    const found = (await records()).filter(
      (r) => r.kind === kind && r.key === key,
    );
    assert.equal(found.length, 1, `${kind} ${key}`);
    return found[0]?.id ?? "";
  }
  /** Whole rows, with their versions and when they last changed. */
  const rowsOf = async (source: Source) =>
    (await records()).filter((r) => r.key.startsWith(source));
  const rename = async (kind: Kind, key: string, name: string) =>
    assert.equal(
      (
        await call("PATCH", `/api/${kind}s/${await idOf(kind, key)}`, {
          name,
        })
      ).status,
      200,
    );
  async function missing(seen: Pick<ImportPreview, "missing">) {
    const all = await records();
    return seen.missing
      .map((m) => all.find((r) => r.id === m.id)?.key ?? "?")
      .sort();
  }

  async function undo(id: string) {
    const path = `${imports()}/${id}/undo`;
    const plan = parseImportUndo((await call("GET", path)).body);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    const { status } = await call("POST", path, { digest: plan.digest });
    assert.equal(status, 200);
  }

  type Rows = Partial<Record<Kind, readonly string[]>>;
  const partsOf = (
    source: Source,
    rows: Rows,
    choice: Choice & { id?: string } = {},
  ) =>
    (["location", "asset"] as const).flatMap((kind) =>
      rows[kind] ? [part(source, kind, rows[kind], choice)] : [],
    );
  const own = { continues: null };
  /** One of several new systems in one import. */
  const ownOf = (source: Source) => ({ continues: null, system: source });
  /** X, then Y as a source of its own: each has L1, L2, A1 and A2. */
  async function both(way: Way = "files", rows: Record<Source, Rows> = ROWS) {
    const sent = (parts: readonly Part[]) =>
      way === "split sheets" ? asSplit(parts) : asFiles(parts);
    const x = await runSent(sent(partsOf("x", rows.x)));
    const y = await runSent(sent(partsOf("y", rows.y, own)));
    return { x, y };
  }

  describe("a number is only ever its own source's", () => {
    /** X's L3 beside a file of Y that has an L3 X never gave Y. */
    const cases = [
      { heading: "Y's own", id: "Key", choice: {} },
      {
        heading: "a confirmed new",
        id: "Nr",
        choice: { confirmed_id_column: 0 },
      },
    ];
    for (const { heading, id, choice } of cases)
      it(`one only X gave is a new record of Y under ${heading} heading`, async () => {
        const { y } = await both();
        const was = await rowsOf("x");
        const parts = [
          part("x", "location", ["L1,Kiln Hall,", "L2,Coil Bay,L1"]),
          part("y", "location", ["L1,Tank Farm,", "L3,Slip,"], {
            continues: y.id,
            id,
            ...choice,
          }),
        ];
        for (const files of orders(parts)) {
          const seen = await preview(...files);
          assert.deepEqual(said(seen), [
            "x L1 no_change",
            "x L2 no_change",
            "y L1 no_change",
            "y L3 new",
          ]);
          assert.deepEqual(await missing(seen), ["x L3", "y K4", "y L2"]);
        }
        await run(...parts);
        assert.deepEqual(await rowsOf("x"), was);
        assert.deepEqual(
          (await state("y")).filter((r) => r.includes("L3")),
          ["location | y L3 | Slip | under - | "],
        );
      });

    const NEWER: Record<string, Record<Source, Rows>> = {
      "numbers they share, with other values": {
        x: {
          location: ["L1,Kiln Hall II,", "L2,Coil Bay,L1", "L3,Dock,L1"],
          asset: ["A1,Press II,L3,,S1", "A2,Guard,L3,A1,S9"],
        },
        y: {
          location: ["L1,Tank Farm II,", "L2,Gate II,"],
          asset: ["A1,Mixer II,L2,,Halden", "A2,Motor II,L2,A1,"],
        },
      },
      "numbers they share, with the same values": {
        x: {
          location: ["L1,Main hall,", "L2,Bay,L1"],
          asset: ["A1,Pump,L1,,", "A2,Drive,L1,A1,"],
        },
        y: {
          location: ["L1,Main hall,", "L2,Bay,L1"],
          asset: ["A1,Pump,L1,,", "A2,Drive,L1,A1,"],
        },
      },
      "numbers only one of them has": {
        x: {
          location: ["L3,Dock II,", "X5,Shed,L3"],
          asset: ["A3,Fan II,X5,,S3", "X7,Hoist,X5,A3,"],
        },
        y: {
          location: ["K4,Weighbridge II,", "Y5,Kiosk,K4"],
          asset: ["B4,Scale II,Y5,,", "Y7,Printer,Y5,B4,"],
        },
      },
      "a number only the other one gave": {
        x: {
          location: ["L1,Kiln Hall,", "K4,Kiln store,L1"],
          asset: ["A1,Press,L2,,S1", "B4,Ram,K4,,S4"],
        },
        y: {
          location: ["L1,Tank Farm,", "L3,Slip,L1"],
          asset: ["A1,Mixer,L1,,Halden", "A3,Valve,L3,,"],
        },
      },
    };
    const ways: readonly Way[] = ["files", "sheets", "split sheets"];
    const answers = ["both answered", "one by its columns", "a new heading"];
    for (const [i, [what, newer]] of Object.entries(NEWER).entries())
      for (const way of ways)
        it(`${what}, in ${way}: each file does what it does alone`, async () => {
          const sent = async (parts: readonly Part[]) =>
            way === "sheets"
              ? asSheets(parts)
              : way === "files"
                ? asFiles(parts)
                : asSplit(parts);
          const start = way === "split sheets" ? way : "files";
          // Reading a workbook is slow, so each case has one answer there.
          for (const answer of way === "sheets"
            ? answers.slice(i % 3, (i % 3) + 1)
            : answers) {
            // What only the other source gave needs the Admin's word.
            const byColumns =
              answer === "one by its columns" &&
              what !== "a number only the other one gave";
            const partsFor = ({ x, y }: Record<Source, ImportReport>) => [
              ...partsOf("x", newer.x, byColumns ? {} : { continues: x.id }),
              ...partsOf("y", newer.y, {
                continues: y.id,
                // Two kinds in one sheet have two ID columns, and one answer.
                ...(answer === "a new heading" && way !== "split sheets"
                  ? { id: "Nr", confirmed_id_column: 0 }
                  : {}),
              }),
            ];
            const ofOne = (parts: readonly Part[], source: Source) =>
              parts.filter((p) => p.name.startsWith(source));

            const ends = [];
            const plans = [];
            for (const turned of [false, true]) {
              site = await newSite();
              const parts = partsFor(await both(start));
              const alone = {
                x: await previewSent(await sent(ofOne(parts, "x"))),
                y: await previewSent(await sent(ofOne(parts, "y"))),
              };
              const files = await sent(turned ? parts.toReversed() : parts);
              const seen = await previewSent(files);
              for (const source of SOURCES)
                assert.deepEqual(
                  outcomesOf(seen, source),
                  outcomesOf(alone[source], source),
                );
              assert.equal(
                seen.outcomes.length,
                alone.x.outcomes.length + alone.y.outcomes.length,
              );
              assert.deepEqual(
                await missing(seen),
                [
                  ...(await missing(alone.x)),
                  ...(await missing(alone.y)),
                ].sort(),
              );
              assert.equal(seen.counts.error + seen.counts.skipped, 0);
              plans.push([said(seen), seen.missing.map((m) => m.code)]);
              const report = await runSent(files);
              assert.deepEqual(said(report), said(seen));
              ends.push(await state());
            }
            assert.deepEqual(plans[0], plans[1]);
            assert.deepEqual(ends[0], ends[1]);

            // One after the other gives the same records.
            site = await newSite();
            const parts = partsFor(await both(start));
            for (const source of SOURCES)
              await runSent(await sent(ofOne(parts, source)));
            assert.deepEqual(await state(), ends[0]);
          }
        });

    it("two files of X and one of Y: X's are one export, and Y's is apart", async () => {
      const { x, y } = await both();
      const files = (last: string) => [
        part("x", "location", ["L1,Kiln Hall II,", "L2,Coil Bay,L1"], {
          continues: x.id,
          page: 1,
        }),
        part("x", "location", ["L1,Kiln Hall II,", last], { page: 2 }),
        part("y", "location", ["L1,Tank Farm,", "L2,Gate II,L1"], {
          continues: y.id,
        }),
      ];
      for (const parts of orders(files("L3,Dock II,"))) {
        const seen = await preview(...parts);
        assert.deepEqual(said(seen), [
          "x L1 refreshed",
          "x L2 no_change",
          "x L3 refreshed",
          "y L1 no_change",
          "y L2 refreshed",
        ]);
        assert.deepEqual(
          seen.outcomes[0]?.origins?.map((o) => o.source),
          ["x-locations-1.csv", "x-locations-2.csv"],
        );
      }
      const was = await records();
      const differ = files("L2,Coil Bay II,L1");
      for (const parts of orders(differ)) {
        const seen = await preview(...parts);
        assert.deepEqual(said(seen), [
          "x L1 refreshed",
          "x L2 error rows_differ",
          "y L1 no_change",
          "y L2 refreshed",
        ]);
        const { reason } = seen.outcomes[1] ?? {};
        assert.ok(reason?.code === "rows_differ");
        assert.deepEqual(
          reason.origins?.map((o) => o.source),
          ["x-locations-1.csv", "x-locations-2.csv"],
        );
      }
      await run(...differ);
      const now = await records();
      const kept = (all: typeof was, key: string) =>
        all.find((r) => r.kind === "location" && r.key === key);
      for (const key of ["x L2", "x L3", "y L1", "y K4"])
        assert.deepEqual(kept(now, key), kept(was, key));
      assert.equal(kept(now, "y L2")?.name, "Gate II");
    });

    it("two files of a new source are one source, beside nothing it could be", async () => {
      await run(...partsOf("x", { location: ROWS.x.location }));
      const seen = await preview(
        part("y", "location", ["L1,Tank Farm,", "L2,Gate,L1"], {
          ...own,
          page: 1,
        }),
        part("y", "location", ["L1,Tank Farm,", "L2,Gate II,L1"], {
          ...own,
          page: 2,
        }),
      );
      assert.deepEqual(said(seen), ["y L1 new", "y L2 error rows_differ"]);
      assert.deepEqual(seen.missing, []);
    });

    it("a number only the other source gave is as new beside its file as alone", async () => {
      const { y } = await both();
      const mine = part("x", "location", [
        "L1,Kiln Hall,",
        "K4,Weighbridge,",
        "X9,Hut,K4",
      ]);
      const alone = await preview(mine);
      const yours = part("y", "location", ["K4,Weighbridge II,L2"], {
        continues: y.id,
      });
      for (const files of orders([mine, yours])) {
        const seen = await preview(...files);
        assert.deepEqual(outcomesOf(seen, "x"), outcomesOf(alone, "x"));
        assert.deepEqual(said(seen), [
          "x L1 no_change",
          "x K4 new",
          "x X9 new",
          "y K4 refreshed",
        ]);
        assert.deepEqual(await missing(seen), ["x L2", "x L3", "y L1", "y L2"]);
      }
    });

    it("nothing goes under a row whose number only another list of its system gave", async () => {
      const one = { continues: null, system: "one" };
      const first = await run(
        part("x", "location", ["L1,Kiln Hall,"], one),
        part("y", "location", ["K4,Weighbridge,"], one),
      );
      await asBefore();
      const [mine, more] = [1, 2].map((page) =>
        part("x", "location", ["X9,Hut,K4"], { page }),
      );
      assert.ok(mine && more);
      const files = [
        { ...mine, csv: "ID,Name\nL1,Kiln Hall\nK4,Weighbridge" },
        more,
        part("x", "asset", ["X8,Lamp,K4,,"]),
      ].map((p) => ({
        ...p,
        choice: { continues: first.id, continues_file: "x-locations.csv" },
      }));
      const seen = await preview(...files);
      assert.deepEqual(said(seen), [
        "x L1 no_change",
        "x K4 error source_unconfirmed",
        "x X9 error parent_error",
        "x X8 error parent_error",
      ]);
    });
  });

  describe("links stay in the file's own source", () => {
    const X9 = "X9,Hut,L1";
    it("both have an L1: each asset is at its own, whatever files are beside it", async () => {
      const { x, y } = await both();
      const mixer = part(
        "y",
        "asset",
        ["A1,Mixer,L1,,Halden", "Y9,Tap,L1,A1,"],
        {
          continues: y.id,
        },
      );
      const halls = SOURCES.map((s) =>
        part(s, "location", ROWS[s].location, {
          continues: { x, y }[s].id,
        }),
      );
      const press = part("x", "asset", ["A3,Fan,L1,,S3", "X9,Tap,L1,A3,"], {
        continues: x.id,
      });
      const [hall, farm] = halls;
      assert.ok(hall && farm);
      const sets = [[mixer], [mixer, hall], [mixer, farm], [mixer, press]];
      for (const parts of [
        ...sets,
        [mixer, ...halls],
        [mixer, press, ...halls],
      ])
        for (const files of orders(parts)) {
          const seen = await preview(...files);
          assert.deepEqual(
            said({ outcomes: outcomesOf(seen, "y") }).slice(-2),
            ["y A1 no_change", "y Y9 new"],
          );
        }
      await run(mixer, hall);
      await run(press, farm);
      assert.deepEqual(
        (await state()).filter((r) => r.includes("Tap")),
        [
          "asset | x X9 | Tap | under x A3 | at x L1 |  |  | in_service | ",
          "asset | y Y9 | Tap | under y A1 | at y L1 |  |  | in_service | ",
        ],
      );
      // Those imports held the other's places. They tie nothing to them.
      for (const parts of [[mixer], [press], [mixer, press]])
        assert.equal(
          (await preview(...parts)).counts.no_change,
          2 * parts.length,
        );
    });

    it("what only the other source has is never linked by number or name, and is named; by its Hum code it is found", async () => {
      const { x, y } = await both();
      const dock = await codeOf("location", "x L3");
      const fan = await codeOf("asset", "x A3");
      const mine = [
        part(
          "y",
          "location",
          ["L1,Tank Farm,", "Y7,Hut,L3", "Y8,Hut,Dock", `Y9,Hut,${dock}`],
          { continues: y.id },
        ),
        part(
          "y",
          "asset",
          [
            "A1,Mixer,L1,,Halden",
            "Y1,Tap,L3,,",
            "Y2,Tap,Dock,,",
            "Y3,Tap,L1,A3,",
            "Y4,Tap,L1,Fan,",
            `Y5,Tap,${dock},,`,
          ],
          { continues: y.id },
        ),
      ];
      const beside = partsOf("x", ROWS.x, { continues: x.id });
      for (const parts of [mine, ...orders([...mine, ...beside])]) {
        const outcomes = outcomesOf(await preview(...parts), "y");
        assert.deepEqual(said({ outcomes }), [
          "y L1 no_change",
          "y Y7 error ambiguous",
          "y Y8 error ambiguous",
          "y Y9 new",
          "y A1 no_change",
          "y Y1 error ambiguous",
          "y Y2 error ambiguous",
          "y Y3 error ambiguous",
          "y Y4 error ambiguous",
          "y Y5 new",
        ]);
        assert.deepEqual(
          outcomes.flatMap(({ reason }) =>
            reason?.code === "ambiguous" ? [reason.matches] : [],
          ),
          [dock, dock, dock, dock, fan, fan].map((value) => [
            { by: "code", value },
          ]),
        );
      }
    });

    it("a place only other sources have is ambiguous, and names each", async () => {
      const x = await run(...partsOf("x", { location: ROWS.x.location }));
      const y = await run(...partsOf("y", { location: ROWS.y.location }, own));
      const kit = { continues: null, system: "kit" };
      const dock = await codeOf("location", "x L3");
      const assets = part(
        "x",
        "asset",
        ["A1,Press,L1,,", `A2,Guard,${dock},,`, "A3,Fan,Gate,,"],
        kit,
      );
      const halls = [
        part("x", "location", ["L1,Kiln Hall,", "L9,Annex,"], {
          continues: x.id,
        }),
        part("y", "location", ["L1,Tank Farm,", "L9,Yard,"], {
          continues: y.id,
        }),
      ];
      const { rows } = await h.pool.query(
        `SELECT code FROM location WHERE id = ANY ($1::uuid[]) ORDER BY code`,
        [[await idOf("location", "x L1"), await idOf("location", "y L1")]],
      );
      const matches = rows.map(({ code }) => ({ by: "code", value: code }));
      assert.equal(matches.length, 2);
      const before = await records();
      for (const beside of [[], halls])
        for (const files of orders([assets, ...beside])) {
          const { outcomes } = await preview(...files);
          const its = outcomes.filter((o) => o.kind === "asset");
          assert.deepEqual(its[0]?.reason, {
            code: "ambiguous",
            field: "location",
            value: "L1",
            matches,
          });
          assert.deepEqual(
            its.slice(1).map((o) => [o.result, o.location]),
            [
              ["new", "Dock"],
              ["error", null],
            ],
          );
          assert.deepEqual(its[2]?.reason, {
            code: "ambiguous",
            field: "location",
            value: "Gate",
            matches: [{ by: "code", value: await codeOf("location", "y L2") }],
          });
        }
      // Two new ones are told apart by their file and row.
      const { outcomes } = await preview(
        part("x", "asset", ["A9,Lamp,L9,,"], kit),
        ...halls,
      );
      assert.deepEqual(outcomes.at(-1)?.reason, {
        code: "ambiguous",
        field: "location",
        value: "L9",
        matches: [
          { by: "row", value: 3, source: "x-locations.csv" },
          { by: "row", value: 3, source: "y-locations.csv" },
        ],
      });
      const came = await run(assets, ...halls);
      for (const { id, row } of before)
        assert.deepEqual((await records()).find((r) => r.id === id)?.row, row);
      // Coming in beside both ties the assets to neither, and so does one alone.
      const next = part("x", "asset", ["A2,Guard,L1,,"], {
        continues: came.id,
        continues_file: "x-assets.csv",
      });
      for (const beside of [[], halls, ...halls.map((hall) => [hall])])
        assert.deepEqual(said(await preview(next, ...beside)).slice(-1), [
          "x A2 error ambiguous",
        ]);
    });

    it("assets that came in with places while the site had no others still mean those", async () => {
      const x = await run(...partsOf("x", { location: ROWS.x.location }));
      const halls = part("x", "location", ROWS.x.location, {
        continues: x.id,
      });
      await run(halls, part("x", "asset", ["A1,Press,L1,,"]));
      await run(...partsOf("y", ROWS.y, own));
      const farm = part("y", "location", ROWS.y.location);
      const moved = part("x", "asset", ["A1,Press,L2,,"]);
      for (const beside of [[], [halls], [farm], [farm, halls]]) {
        const { outcomes } = await preview(moved, ...beside);
        assert.deepEqual(
          [outcomes.at(-1)?.result, outcomes.at(-1)?.location],
          ["refreshed", "Coil Bay"],
        );
      }
    });

    /** Y's assets, X's places and Y's, from before Hum asked, so nothing says whose places the assets mean. */
    async function untied() {
      const x = await run(...partsOf("x", { location: ROWS.x.location }));
      const [hall, dock] = [
        await codeOf("location", "x L1"),
        await codeOf("location", "x L3"),
      ];
      const assets = await run(
        part("x", "location", ROWS.x.location, { continues: x.id }),
        part(
          "y",
          "asset",
          [`A1,Mixer,${hall},,`, `A2,Motor,${dock},,`],
          ownOf("y"),
        ),
      );
      const y = await run(part("y", "location", ROWS.y.location, own));
      await asBefore();
      return { x, y, assets };
    }
    /** What the assets among these files' rows say of their place, alone and beside the location files. */
    async function placesOf(
      rows: readonly string[],
      { x, y }: Partial<Record<Source, ImportReport>>,
    ) {
      const beside = [
        ...(x
          ? [part("x", "location", ROWS.x.location, { continues: x.id })]
          : []),
        ...(y
          ? [part("y", "location", ROWS.y.location, { continues: y.id })]
          : []),
      ];
      const ends = [];
      for (const more of [[], ...beside.map((b) => [b]), beside])
        for (const files of orders([part("y", "asset", rows), ...more]))
          ends.push(
            (await preview(...files)).outcomes
              .filter((o) => o.kind === "asset")
              .map((o) => o.reason ?? o.location),
          );
      for (const end of ends) assert.deepEqual(end, ends[0]);
      return ends[0];
    }
    const nobodys = (value: string, ...codes: string[]) => ({
      code: "ambiguous",
      field: "location",
      value,
      matches: codes.map((code) => ({ by: "code", value: code })),
    });
    /** Says this of the assets in the import they first came in with. */
    async function patchAssets({ id }: ImportReport, patch: Values) {
      await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
      await h.pool.query(
        `UPDATE import_batch SET sources = (SELECT jsonb_agg(
           CASE WHEN s -> 'mapping' ->> 'kind' = 'asset' THEN s || $2 ELSE s END)
         FROM jsonb_array_elements(sources) s) WHERE id = $1`,
        [id, JSON.stringify(patch)],
      );
      await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
    }

    /** Old Hum took the places in an import for a source of their own. */
    async function placesApart({ id }: ImportReport) {
      await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
      await h.pool.query(
        `UPDATE import_batch SET continues = continues || '{"location": []}',
           sources = (SELECT jsonb_agg(CASE WHEN s -> 'mapping' ->> 'kind' = 'location'
             THEN s || '{"first_import": null}' ELSE s END) FROM jsonb_array_elements(sources) s)
         WHERE id = $1`,
        [id],
      );
      await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
    }

    it("old assets that nothing ties to one of two sources of places link to neither, also where only one has the place", async () => {
      const { x, y } = await untied();
      const yard = await call("POST", `/api/sites/${site}/locations`, {
        name: "Yard",
      });
      assert.equal(yard.status, 201);
      const at = (key: string) => codeOf("location", key);
      const rows = [
        "A1,Mixer,L1,,",
        "A3,Tap,K4,,",
        "A4,Tap,Weighbridge,,",
        "A5,Tap,L3,,",
        "A6,Tap,Dock,,",
        `A7,Tap,${await at("y K4")},,`,
        `A8,Tap,${await at("x L3")},,`,
        "A9,Tap,Yard,,",
      ];
      assert.deepEqual(await placesOf(rows, { x, y }), [
        nobodys("L1", ...[await at("x L1"), await at("y L1")].sort()),
        nobodys("K4", await at("y K4")),
        nobodys("Weighbridge", await at("y K4")),
        nobodys("L3", await at("x L3")),
        nobodys("Dock", await at("x L3")),
        "Weighbridge",
        "Dock",
        "Yard",
      ]);
      // Confirming writes the others and nothing of a refused one.
      const was = await rowsOf("y");
      const report = await run(part("y", "asset", rows));
      assert.deepEqual(said(report), [
        "y A1 error ambiguous",
        "y A3 error ambiguous",
        "y A4 error ambiguous",
        "y A5 error ambiguous",
        "y A6 error ambiguous",
        "y A7 new",
        "y A8 new",
        "y A9 new",
      ]);
      const now = await rowsOf("y");
      assert.deepEqual(
        now.filter((r) => !/ A[789]$/.test(r.key)),
        was,
      );
      assert.equal(now.length, was.length + 3);
    });

    for (const [what, only] of [
      ["the only source of places", {}],
      ["the only one without assets", { asset: ROWS.x.asset }],
    ] as const)
      it(`old assets still mean ${what}`, async () => {
        if ("asset" in only)
          await run(
            ...partsOf("x", { location: ["L1,Mast,", "L2,Pit,"], ...only }),
          );
        const y = await run(part("y", "location", ROWS.y.location, own));
        await run(
          part(
            "y",
            "asset",
            [`A1,Mixer,${await codeOf("location", "y L1")},,`],
            own,
          ),
        );
        await asBefore();
        assert.deepEqual(
          await placesOf(
            ["A1,Mixer,L1,,", "A2,Tap,K4,,", "A3,Tap,Weighbridge,,"],
            { y },
          ),
          ["Tank Farm", "Weighbridge", "Weighbridge"],
        );
        const report = await run(
          part("y", "asset", ["A1,Mixer,L2,,", "A2,Tap,K4,,"]),
        );
        assert.deepEqual(said(report), ["y A1 refreshed", "y A2 new"]);
      });

    it("old links by number to the only places there were then are kept, and nothing less ties them", async () => {
      const { x, y, assets } = await untied();
      const rows = ["A3,Tap,L3,,", "A4,Tap,Coil Bay,,", "A5,Tap,K4,,"];
      const [bay, dock, bridge] = [
        await codeOf("location", "x L2"),
        await codeOf("location", "x L3"),
        await codeOf("location", "y K4"),
      ];
      const neither = [
        nobodys("L3", dock),
        nobodys("Coil Bay", bay),
        nobodys("K4", bridge),
      ];
      assert.deepEqual(await placesOf(rows, { x, y }), neither);
      await patchAssets(assets, { links_by_number: ["location"] });
      assert.deepEqual(await placesOf(rows, { x, y }), [
        "Dock",
        "Coil Bay",
        nobodys("K4", bridge),
      ]);
      // An import that didn't keep how it named them says nothing.
      await asBefore("links_by_number");
      assert.deepEqual(await placesOf(rows, { x, y }), neither);
    });

    it("old links by number prove nothing when there were two sources of places", async () => {
      const x = await run(...partsOf("x", { location: ROWS.x.location }));
      const y = await run(part("y", "location", ROWS.y.location, own));
      const bridge = await codeOf("location", "y K4");
      const assets = await run(
        part("y", "location", ["L1,Tank Farm II,"], { continues: y.id }),
        part("y", "asset", [`A1,Mixer,${bridge},,`], ownOf("kit" as Source)),
      );
      await asBefore();
      await patchAssets(assets, { links_by_number: ["location"] });
      assert.deepEqual(await placesOf(["A1,Mixer,K4,,"], { x, y }), [
        nobodys("K4", bridge),
      ]);
    });

    it("old assets mean the places of a sheet they were in, whatever else there is", async () => {
      const x = await run(...partsOf("x", { location: ROWS.x.location }));
      const dock = await codeOf("location", "x L3");
      const y = await runSent(
        asSplit(partsOf("y", { asset: [`A1,Mixer,${dock},,`] }, own)),
      );
      const split = await runSent(
        asSplit(
          partsOf(
            "y",
            { location: ROWS.y.location, asset: ["A2,Motor,L1,,"] },
            { continues: y.id },
          ),
        ),
      );
      await asBefore();
      await placesApart(split);
      const rows = ["A3,Tap,K4,,", "A4,Tap,L1,,", "A5,Tap,L3,,"];
      const mine = (asset: string[]) =>
        asSplit(partsOf("y", { asset }, { continues: y.id }));
      const halls = asFiles([
        part("x", "location", ROWS.x.location, { continues: x.id }),
      ]);
      for (const files of [mine(rows), ...orders([...mine(rows), ...halls])])
        assert.deepEqual(
          (await previewSent(files)).outcomes
            .filter((o) => o.kind === "asset")
            .map((o) => o.reason ?? o.location),
          ["Weighbridge", "Tank Farm", nobodys("L3", dock)],
        );
    });

    it("old assets mean only the places of their own sheet once that import's files are said to be apart", async () => {
      await run(part("x", "location", ["L9,Pier,"]));
      const pier = await codeOf("location", "x L9");
      const y = await runSent(
        asSplit(partsOf("y", { asset: [`A1,Mixer,${pier},,`] }, own)),
      );
      const joint = await runSent([
        ...asSplit(
          partsOf(
            "y",
            { location: ROWS.y.location, asset: ["A2,Motor,L1,,"] },
            { continues: y.id },
          ),
        ),
        ...asFiles([part("x", "location", ["L3,Dock,"], ownOf("x"))]),
      ]);
      await asBefore();
      await placesApart(joint);
      const dock = await codeOf("location", "x L3");
      const mine = (asset: string[]) =>
        asSplit(partsOf("y", { asset }, { continues: y.id }));
      const theirs = asFiles([
        part("x", "location", ["L3,Dock,", "L5,Loft,"], {
          continues: joint.id,
          continues_file: "x-locations.csv",
        }),
      ]);
      const refused = ["A4,Tap,L3,,", "A5,Tap,Dock,,"];
      const rows = ["A3,Tap,K4,,", ...refused, `A6,Tap,${dock},,`];
      const places = async (files: readonly Sent[]) =>
        (await previewSent(files)).outcomes
          .filter((o) => o.kind === "asset")
          .map((o) => o.reason ?? o.location);
      const expected = [
        "Weighbridge",
        nobodys("L3", dock),
        nobodys("Dock", dock),
        "Dock",
      ];
      for (const files of orders([...mine(rows), ...theirs]))
        assert.deepEqual(await places(files), expected);
      const was = await state();
      await runSent([...mine(rows), ...theirs]);
      assert.deepEqual(
        (await state()).filter((r) => !was.includes(r)),
        [
          "asset | y A3 | Tap | under - | at y K4 |  |  | in_service | ",
          "asset | y A6 | Tap | under - | at x L3 |  |  | in_service | ",
          "location | x L5 | Loft | under - | ",
        ],
      );
      // From then on it is so for the assets alone, and writes nothing.
      assert.deepEqual(await places(mine(rows)), expected);
      const all = await database();
      const { digest } = await previewSent(mine(refused));
      const sent = await confirm(mine(refused), digest);
      assert.equal(sent.body.error, "nothing_new");
      assert.deepEqual(await database(), all);
    });

    it("a sheet that holds both kinds means its own places, even for a new source of assets", async () => {
      const x = await run(...partsOf("x", { location: ROWS.x.location }));
      const start = asSplit(partsOf("y", { location: ROWS.y.location }, own));
      const y = await runSent(start);
      const files = [
        ...asSplit(partsOf("y", ROWS.y, { continues: y.id })),
        ...asFiles([
          part("x", "location", ROWS.x.location, { continues: x.id }),
        ]),
      ];
      for (const sent of orders(files))
        assert.deepEqual(said(await previewSent(sent)), [
          "x L1 no_change",
          "x L2 no_change",
          "x L3 no_change",
          "y L1 no_change",
          "y L2 no_change",
          "y K4 no_change",
          "y A1 new",
          "y A2 new",
          "y B4 new",
        ]);
      await runSent(files);
      assert.ok(
        (await state("y")).includes(
          "asset | y A1 | Mixer | under - | at y L1 |  | Halden | in_service | ",
        ),
      );
      // Later the assets alone still mean the places of the sheet they came in.
      const [split] = asSplit(partsOf("y", { asset: ["B4,Scale,L2,,"] }));
      assert.ok(split);
      const moved = await previewSent([split]);
      assert.deepEqual(
        [moved.outcomes[0]?.result, moved.outcomes[0]?.location],
        ["refreshed", "Gate"],
      );
    });

    it("a parent both sources have is each one's own", async () => {
      const { x, y } = await both();
      const parts = [
        part("x", "location", ["L1,Kiln Hall,", X9], { continues: x.id }),
        part("y", "location", ["L1,Tank Farm,", X9], { continues: y.id }),
      ];
      await run(...parts);
      assert.deepEqual(
        (await state()).filter((r) => r.includes("Hut")),
        [
          "location | x X9 | Hut | under x L1 | ",
          "location | y X9 | Hut | under y L1 | ",
        ],
      );
    });
  });

  describe("after both came in together", () => {
    const SECOND: Record<Source, Rows> = {
      x: {
        location: ["L1,Kiln Hall II,", "L2,Coil Bay,L1", "N1,Annex,L1"],
        asset: ["A1,Press II,L2,,S1", "N1,Lamp,N1,,"],
      },
      y: {
        location: ["L1,Tank Farm II,", "K4,Weighbridge,L2", "N1,Yard,L1"],
        asset: ["A1,Mixer II,L1,,Halden", "N1,Light,N1,,"],
      },
    };
    const GONE = { x: ["x A2", "x A3", "x L3"], y: ["y A2", "y B4", "y L2"] };

    it("each finds only its own records again, alone or together, and misses only its own", async () => {
      const { x, y } = await both();
      const joint = await run(
        ...partsOf("x", SECOND.x, { continues: x.id }),
        ...partsOf("y", SECOND.y, { continues: y.id }),
      );
      assert.deepEqual(await missing(joint), [...GONE.x, ...GONE.y].sort());
      const { rows } = await h.pool.query(
        `SELECT continues, jsonb_path_query_array(sources, '$[*].first_import') AS first
         FROM import_batch WHERE id = $1`,
        [joint.id],
      );
      assert.deepEqual(rows, [
        {
          continues: {
            location: [x.id, y.id].sort(),
            asset: [x.id, y.id].sort(),
          },
          first: [x.id, x.id, y.id, y.id],
        },
      ]);
      // By its columns, by its first import, or by the one both were in.
      const was = await state();
      for (const sayFor of [
        (_: Source, parts: Part[]) => parts,
        (source: Source, parts: Part[]) => again({ x, y }[source], parts),
        (_: Source, parts: Part[]) => again(joint, parts),
      ]) {
        const parts = {
          x: sayFor("x", partsOf("x", SECOND.x)),
          y: sayFor("y", partsOf("y", SECOND.y)),
        };
        for (const source of SOURCES) {
          const seen = await preview(...parts[source]);
          assert.equal(seen.counts.no_change, 5);
          assert.equal(seen.outcomes.length, 5);
          assert.deepEqual(await missing(seen), GONE[source]);
        }
        for (const files of orders([...parts.x, ...parts.y])) {
          const upload = asFiles(files);
          const seen = await previewSent(upload);
          assert.equal(seen.counts.no_change, 10);
          assert.equal(seen.outcomes.length, 10);
          assert.deepEqual(await missing(seen), [...GONE.x, ...GONE.y].sort());
          const sent = await confirm(upload, seen.digest);
          assert.deepEqual(sent, {
            status: 409,
            body: { error: "nothing_new" },
          });
        }
      }
      assert.deepEqual(await state(), was);
      // And refreshes only its own.
      const others = await rowsOf("x");
      await run(part("y", "location", ["L1,Tank Farm III,", "N1,Yard II,L1"]));
      assert.deepEqual(await rowsOf("x"), others);
    });

    it("two exports with the same columns need their answers, and of an import both were in, the file", async () => {
      const same = (
        source: Source,
        rows: readonly string[],
        choice: Choice,
      ) => ({
        ...part("x", "location", rows, choice),
        name: `${source}-locations`,
      });
      const x = await run(same("x", ["L1,Kiln Hall,", "L2,Bay,"], {}));
      const y = await run(same("y", ["L1,Tank Farm,", "L2,Bay,"], own));
      const joint = await run(
        same("x", ["L1,Kiln Hall II,", "L2,Bay,"], { continues: x.id }),
        same("y", ["L1,Tank Farm II,", "L2,Bay,"], { continues: y.id }),
      );
      assert.deepEqual(said(joint), [
        "x L1 refreshed",
        "x L2 no_change",
        "y L1 refreshed",
        "y L2 no_change",
      ]);
      const rows = ["L1,Kiln Hall II,", "L2,Bay,"];
      const could_be = SOURCES.map((s) =>
        from(
          joint,
          `${s}-locations.csv`,
          [`${s}-locations.csv`],
          ["location"],
          true,
        ),
      );
      for (const choice of [{}, { continues: joint.id }])
        for (const files of orders([
          same("x", rows, choice),
          same("y", rows, { continues: y.id }),
        ]))
          await refused(
            asFiles(files),
            needed(
              asked("x-locations.csv", ["location"], could_be, { group: true }),
            ),
          );
      const [named] = again(joint, [same("x", rows, {})]);
      assert.ok(named);
      assert.equal((await preview(named)).counts.no_change, 2);
      const seen = await preview(same("x", rows, { continues: x.id }));
      assert.equal(seen.counts.no_change, 2);
      assert.deepEqual(seen.missing, []);
    });

    it("a joint import from before Hum kept each file's source still reads as one", async () => {
      const { x, y } = await both();
      const joint = await run(
        part("x", "location", ["L3,Dock II,", "X5,Shed,"], { continues: x.id }),
        part("y", "location", ["K4,Weighbridge II,", "Y5,Kiosk,"], {
          continues: y.id,
        }),
      );
      await asBefore("first_import", "first_file", "links_by_number");
      const rows = ["L1,Kiln Hall II,", "L3,Dock II,", "K4,Weighbridge III,"];
      for (const continues of [undefined, x.id, y.id, joint.id]) {
        const seen = await preview(
          part("x", "location", rows, { ...(continues && { continues }) }),
        );
        assert.deepEqual(said(seen), [
          "x L1 error source_id_ambiguous",
          "x L3 no_change",
          "x K4 refreshed",
        ]);
        assert.deepEqual(await missing(seen), ["x L2", "x X5", "y L2", "y Y5"]);
      }
    });

    it("older imports with the same columns stay one source once the first has nothing left", async () => {
      const rows = ["N1,One,Hall,,", "N2,Two,Hall,,", "N3,Three,Hall,,"];
      const made = await call("POST", `/api/sites/${site}/locations`, {
        name: "Hall",
      });
      assert.equal(made.status, 201);
      const batches = [
        await run(part("x", "asset", rows.slice(0, 1))),
        await run(part("x", "asset", rows.slice(0, 2))),
      ];
      await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
      await h.pool.query(
        "UPDATE import_batch SET continues = NULL WHERE site_id = $1",
        [site],
      );
      await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
      await asBefore("first_import", "first_file", "links_by_number");
      batches.push(await run(part("x", "asset", rows)));
      for (const key of ["x N2", "x N3"])
        await withActor(h.pool, h.admin, async (tx) =>
          updateRecord(tx, "asset", await idOf("asset", key), {
            state: "retired",
          }),
        );
      for (const { id } of batches.toReversed()) await undo(id);
      for (const continues of [undefined, ...batches.map((b) => b.id)])
        assert.deepEqual(
          said(
            await preview(
              part("x", "asset", rows, continues ? { continues } : {}),
            ),
          ),
          ["x N1 new", "x N2 refreshed", "x N3 refreshed"],
        );
    });
  });

  describe("confirming", () => {
    const NEXT = {
      x: { location: ["L1,Kiln Hall II,"], asset: ["A1,Press II,L2,,S1"] },
      y: {
        location: ["L1,Tank Farm II,"],
        asset: ["A1,Mixer II,L1,,Halden", "Y9,Valve,L1,,"],
      },
    } satisfies Record<Source, Rows>;
    async function ready() {
      const { x, y } = await both();
      const files = asFiles([
        ...partsOf("x", NEXT.x, { continues: x.id }),
        ...partsOf("y", NEXT.y, { continues: y.id }),
      ]);
      const { digest } = await previewSent(files);
      return { x, y, files, digest };
    }
    const waiting = async (backends: number) => {
      for (let i = 0; i < 400; i++) {
        const held = await count(
          h.pool,
          `SELECT count(*) AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (held >= backends) return;
        await new Promise((done) => setTimeout(done, 10));
      }
      assert.fail("nothing waited for a lock");
    };
    const total = () =>
      count(
        h.pool,
        "SELECT count(*) AS n FROM import_batch WHERE site_id = $1",
        [site],
      );

    for (const [source, other] of [
      ["x", "y"],
      ["y", "x"],
    ] as const)
      for (const kind of ["location", "asset"] as const) {
        const number = kind === "asset" ? "A1" : "L1";
        it(`${source}'s edited ${kind} is skipped, and ${other}'s with its number is refreshed`, async () => {
          const { files } = await ready();
          await rename(kind, `${source} ${number}`, "By hand");
          const seen = await previewSent(files);
          const at = (s: Source) =>
            outcomesOf(seen, s).find((o) => o.source_id === number)?.result;
          assert.deepEqual([at(source), at(other)], ["skipped", "refreshed"]);
          const report = await runSent(files);
          const now = await records();
          const name = (s: Source) =>
            now.find((r) => r.kind === kind && r.key === `${s} ${number}`)
              ?.name;
          assert.equal(name(source), "By hand");
          assert.match(String(name(other)), / II$/);
          assert.equal(report.counts.skipped, 1);
        });

        it(`an edit to ${source}'s ${kind} under way when it is confirmed wins, and nothing is written`, async () => {
          const { files, digest } = await ready();
          const id = await idOf(kind, `${source} ${number}`);
          const was = await records();
          let sent: ReturnType<typeof confirm> | undefined;
          await withActor(h.pool, h.admin, async (tx) => {
            await updateRecord(tx, kind, id, { name: "By hand" });
            sent = confirm(files, digest);
            await waiting(1);
          });
          const answer = await sent;
          assert.deepEqual(
            [answer?.status, answer?.body.error],
            [409, "preview_changed"],
          );
          const others = (all: typeof was) => all.filter((r) => r.id !== id);
          assert.deepEqual(others(await records()), others(was));
          assert.equal(await total(), 2);
        });
      }

    it("an edit to either source's record while it writes waits, and stays", async () => {
      const { files, digest } = await ready();
      const ids = [await idOf("asset", "x A1"), await idOf("asset", "y A1")];
      const client = await h.pool.connect();
      let sent: ReturnType<typeof confirm>;
      let edits: ReturnType<typeof call>[];
      try {
        await client.query("BEGIN");
        await client.query("LOCK TABLE import_batch_refresh IN SHARE MODE");
        sent = confirm(files, digest);
        await waiting(1);
        edits = ids.map((id) =>
          call("PATCH", `/api/assets/${id}`, { name: "By hand" }),
        );
        await waiting(3);
      } finally {
        await client.query("COMMIT");
        client.release();
      }
      assert.equal((await sent).status, 201);
      assert.deepEqual(
        (await Promise.all(edits)).map((r) => r.status),
        [200, 200],
      );
      const seen = await previewSent(files);
      assert.deepEqual(
        seen.outcomes
          .filter((o) => o.source_id === "A1")
          .map((o) => [o.result, o.reason?.code]),
        [
          ["skipped", "edited"],
          ["skipped", "edited"],
        ],
      );
      const { rows } = await h.pool.query(
        `SELECT coalesce(source, 'person') AS by, after_value ->> 'name' AS name
         FROM audit_entry WHERE record_id = $1 AND action = 'update' ORDER BY id`,
        [ids[1]],
      );
      assert.deepEqual(rows, [
        { by: "import", name: "Mixer II" },
        { by: "person", name: "By hand" },
      ]);
    });

    it("sent twice at once and once more later, it writes once", async () => {
      const { files, digest } = await ready();
      const id = randomUUID();
      const both = await Promise.all([
        confirm(files, digest, id),
        confirm(files, digest, id),
      ]);
      const was = await records();
      const late = await confirm(files, digest, id);
      for (const { body } of [...both, late])
        assert.deepEqual(body, both[0]?.body);
      assert.deepEqual(await records(), was);
      assert.equal(was.length, 13);
      assert.ok(
        was
          .filter((r) => / [AL]1$/.test(r.key))
          .every((r) => r.row.version === 2),
      );
      assert.equal(await total(), 3);
    });

    it("a failure in the second source puts the first back too, and tells nobody", async () => {
      const { files, digest } = await ready();
      const was = await database();
      await h.pool.query(`CREATE FUNCTION fail_two() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM asset WHERE name = 'Press II') THEN
            RAISE EXCEPTION 'the first source is not in yet';
          END IF;
          RAISE EXCEPTION 'out of disk';
        END $$`);
      await h.pool.query(`CREATE TRIGGER fail_two BEFORE INSERT OR UPDATE ON asset
        FOR EACH ROW WHEN (NEW.name IN ('Mixer II', 'Valve')) EXECUTE FUNCTION fail_two()`);
      const log = console.error;
      const logged: unknown[] = [];
      console.error = (...said) => logged.push(...said);
      try {
        assert.equal(
          (await confirm(files, digest).catch(() => null))?.status ?? 500,
          500,
        );
      } finally {
        console.error = log;
        await h.pool.query("DROP TRIGGER fail_two ON asset");
        await h.pool.query("DROP FUNCTION fail_two()");
      }
      assert.doesNotMatch(String(logged), /not in yet/);
      // Every table, so no event, notification or mail either.
      assert.deepEqual(await database(), was);
      assert.equal((await confirm(files, digest)).status, 201);
    });

    it("keeps what each source's refresh changed and what each file lacked", async () => {
      const { files } = await ready();
      const was = await state();
      const ids = new Map((await records()).map((r) => [r.id, r]));
      const { outcomes } = await previewSent(files);
      const { id } = await runSent(files);
      const { rows: refreshed } = await h.pool.query(
        "SELECT record_id, before FROM import_batch_refresh WHERE batch_id = $1",
        [id],
      );
      assert.deepEqual(
        refreshed.map((r) => [ids.get(r.record_id)?.key, r.before]).sort(),
        [
          ["x A1", { name: "Press" }],
          ["x L1", { name: "Kiln Hall" }],
          ["y A1", { name: "Mixer" }],
          ["y L1", { name: "Tank Farm" }],
        ],
      );
      const { rows: gone } = await h.pool.query(
        "SELECT record_id, source_id, name FROM import_batch_missing WHERE batch_id = $1",
        [id],
      );
      assert.deepEqual(
        gone
          .map((r) => {
            const at = ids.get(r.record_id);
            return [
              at?.key.slice(2) === r.source_id && at?.name === r.name,
              at?.key,
            ];
          })
          .sort(),
        ["x A2", "x A3", "x L2", "x L3", "y A2", "y B4", "y K4", "y L2"].map(
          (key) => [true, key],
        ),
      );
      // Undone (#1506), each source's go back, and a file still finds its own.
      await undo(id);
      assert.deepEqual(await state(), was);
      assert.deepEqual((await previewSent(files)).outcomes, outcomes);
    });

    it("undone, a joint import of new records takes both sources' back, and each file revives its own", async () => {
      const { x, y } = await both();
      const was = await state();
      const parts = [
        ...partsOf(
          "x",
          {
            location: ["L1,Kiln Hall,", "N1,Annex,"],
            asset: ["A1,Press,L2,,S1", "N1,Lamp,N1,,", "N2,Hose,N1,,"],
          },
          { continues: x.id },
        ),
        ...partsOf(
          "y",
          {
            location: ["L1,Tank Farm,", "N1,Yard,"],
            asset: ["A1,Mixer,L1,,Halden", "N1,Light,N1,,", "N2,Rake,N1,,"],
          },
          { continues: y.id },
        ),
      ];
      await undo((await run(...parts)).id);
      assert.deepEqual(await state(), was);

      // A Retired one stays, hidden, with the place it is in.
      const joint = await run(...parts);
      for (const key of ["x N1", "y N1"])
        await withActor(h.pool, h.admin, async (tx) =>
          updateRecord(tx, "asset", await idOf("asset", key), {
            state: "retired",
          }),
        );
      await undo(joint.id);
      const hidden = async () =>
        (await state()).filter((r) => r.endsWith("hidden"));
      assert.equal((await hidden()).length, 4);
      for (const source of SOURCES) {
        const other = await rowsOf(source === "x" ? "y" : "x");
        const mine = parts.filter((p) => p.name.startsWith(source));
        const seen = await preview(...mine);
        assert.deepEqual(
          seen.outcomes
            .filter((o) => o.source_id === "N1")
            .map((o) => o.reason?.code === "refreshed" && o.reason.revived),
          [true, true],
        );
        await run(...mine);
        assert.deepEqual(await rowsOf(source === "x" ? "y" : "x"), other);
        assert.equal((await hidden()).length, source === "x" ? 2 : 0);
      }
    });

    it("what a joint import left is still each source's, with both first imports undone too", async () => {
      const { x, y } = await both();
      const parts = SOURCES.flatMap((source) =>
        partsOf(
          source,
          {
            location: [ROWS[source].location[0], "N1,Yard,"],
            asset: ["N1,Lamp,N1,,", ROWS[source].asset[2]],
          },
          { continues: { x, y }[source].id },
        ),
      );
      const joint = await run(...parts);
      for (const key of ["x N1", "y N1"])
        await withActor(h.pool, h.admin, async (tx) =>
          updateRecord(tx, "asset", await idOf("asset", key), {
            state: "retired",
          }),
        );
      for (const { id } of [joint, y, x]) await undo(id);
      assert.equal((await state()).length, 4);
      const others = await rowsOf("y");
      for (const choice of [{ continues: x.id }, { continues: joint.id }, {}]) {
        const seen = await preview(
          ...partsOf(
            "x",
            { location: ["N1,Yard,"], asset: ["N1,Lamp,N1,,"] },
            choice,
          ),
        );
        assert.deepEqual(said(seen), ["x N1 refreshed", "x N1 refreshed"]);
        assert.deepEqual(seen.missing, []);
      }
      await run(part("x", "location", ["N1,Yard,"], { continues: x.id }));
      assert.deepEqual(await rowsOf("y"), others);
    });
  });

  describe("an undone joint refresh (#1506)", () => {
    /** Links from what is in Hum to what isn't, and imports that name one that isn't there. */
    async function orphans() {
      const { rows } = await h.pool.query(
        `WITH r AS (
           SELECT id, parent_id, NULL::uuid AS location_id, deleted_at, undone_at
           FROM location WHERE site_id = $1
           UNION ALL SELECT id, parent_id, location_id, deleted_at, undone_at
           FROM asset WHERE site_id = $1),
         b AS (SELECT * FROM import_batch WHERE site_id = $1),
         named AS (
           SELECT s ->> 'first_import' AS id FROM b, jsonb_array_elements(b.sources) s
           UNION ALL SELECT c #>> '{}' FROM b, jsonb_each(b.continues) e, jsonb_array_elements(e.value) c),
         held AS (
           SELECT x.record_id FROM import_batch_row x JOIN b ON b.id = x.batch_id WHERE x.record_id IS NOT NULL
           UNION ALL SELECT x.record_id FROM import_batch_refresh x JOIN b ON b.id = x.batch_id
           UNION ALL SELECT x.record_id FROM import_batch_missing x JOIN b ON b.id = x.batch_id
           UNION ALL SELECT x.record_id FROM import_batch_kept x JOIN b ON b.id = x.batch_id
           UNION ALL SELECT (x.before ->> k)::uuid FROM import_batch_refresh x JOIN b ON b.id = x.batch_id,
             unnest(ARRAY['parent', 'location']) k WHERE x.before ->> k IS NOT NULL)
         SELECT 'link' AS what, r.id::text FROM r JOIN r AS t ON t.id IN (r.parent_id, r.location_id)
         WHERE r.deleted_at IS NULL
           AND (t.deleted_at IS NOT NULL OR (t.undone_at IS NOT NULL AND r.undone_at IS NULL))
         UNION ALL SELECT 'import', id FROM named
         WHERE id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM b WHERE b.id::text = named.id)
         UNION ALL SELECT 'record', record_id::text FROM held
         WHERE NOT EXISTS (SELECT 1 FROM r WHERE r.id = held.record_id)`,
        [site],
      );
      return rows;
    }
    /** What each file of an import says it came from. */
    const firstsOf = async (id: string) =>
      (
        await h.pool.query<{ sources: Values[] }>(
          "SELECT sources FROM import_batch WHERE id = $1",
          [id],
        )
      ).rows[0]?.sources
        .map((s) => [s.name, s.first_import, s.first_system, s.first_file])
        .sort();
    /** Everything the imports themselves keep, but whether each is undone. */
    const kept = async () =>
      (
        await h.pool.query(
          `SELECT t.what, t.row FROM import_batch b, LATERAL (
             SELECT 'batch' AS what, to_jsonb(b) - ARRAY['undone_at', 'undone_by',
               'version', 'field_versions', 'sync_seq', 'sync_txid', 'updated_at', 'updated_by'] AS row
             UNION ALL SELECT 'row', to_jsonb(x) FROM import_batch_row x WHERE x.batch_id = b.id
             UNION ALL SELECT 'refresh', to_jsonb(x) FROM import_batch_refresh x WHERE x.batch_id = b.id
             UNION ALL SELECT 'missing', to_jsonb(x) FROM import_batch_missing x WHERE x.batch_id = b.id
             UNION ALL SELECT 'kept', to_jsonb(x) FROM import_batch_kept x WHERE x.batch_id = b.id) t
           WHERE b.site_id = $1 ORDER BY 1, 2`,
          [site],
        )
      ).rows;
    const edits = async () => {
      const all = await records();
      const of = async (kind: Kind) => [
        ...(await editsSince(
          h.pool,
          kind,
          all.filter((r) => r.kind === kind).map((r) => r.id),
        )),
      ];
      return [await of("location"), await of("asset")];
    };
    const NEXT = {
      x: {
        location: ["N1,Annex II,", ROWS.x.location[0]],
        asset: ["N1,Lamp II,N1,,", "N2,Hose,N1,N1,", "A1,Press II,N1,,S1"],
      },
      y: {
        location: ["N1,Yard II,", ROWS.y.location[0]],
        asset: ["N1,Light II,N1,,", "N2,Rake,N1,N1,", "A1,Mixer II,N1,,Oslo"],
      },
    } satisfies Record<Source, Rows>;

    /** Both plants' first imports, and what an undone third left hidden: N1 and N2 of each. */
    async function hidden() {
      const { x, y } = await both();
      const parts = (rows: Record<Source, Rows>) => [
        ...partsOf("x", rows.x, { continues: x.id }),
        ...partsOf("y", rows.y, { continues: y.id }),
      ];
      const third = await run(
        ...parts({
          x: {
            location: ["N1,Annex,", ROWS.x.location[0]],
            asset: [ROWS.x.asset[2], "N1,Lamp,N1,,", "N2,Hose,N1,N1,"],
          },
          y: {
            location: ["N1,Yard,", ROWS.y.location[0]],
            asset: [ROWS.y.asset[0], "N1,Light,N1,,", "N2,Rake,N1,N1,"],
          },
        }),
      );
      await rename("asset", "x N1", "Lamp by hand");
      for (const key of ["x N2", "y N2"])
        await withActor(h.pool, h.admin, async (tx) =>
          updateRecord(tx, "asset", await idOf("asset", key), {
            state: "retired",
          }),
        );
      await undo(third.id);
      assert.equal(
        (await state()).filter((r) => r.endsWith("hidden")).length,
        6,
      );
      return { x, y, third, parts };
    }

    it("gives back what each source had: its hidden records, last edits and first imports, and points at nothing that is gone", async () => {
      const { x, y, parts } = await hidden();
      const was = { state: await state(), edits: await edits() };
      // The one edited before an undo hid it still says who did it.
      const lamp = await idOf("asset", "x N1");
      const [, [edited]] = was.edits as [unknown, [string, Values][]];
      assert.deepEqual([edited?.[0], edited?.[1].by], [lamp, "person"]);
      const files = asFiles(parts(NEXT));
      const seen = await previewSent(files);
      const refreshed = await runSent(files);
      const sources = await firstsOf(refreshed.id);
      assert.deepEqual(
        sources?.map(([, first]) => first),
        [x.id, x.id, y.id, y.id],
      );
      assert.ok(!(await state()).some((r) => r.endsWith("hidden")));
      assert.deepEqual(await orphans(), []);
      const history = await kept();
      assert.ok(!JSON.stringify(await edits()).includes(lamp));

      await undo(refreshed.id);
      assert.deepEqual(await state(), was.state);
      assert.deepEqual(await edits(), was.edits);
      assert.deepEqual(await orphans(), []);
      // Nothing an import keeps about itself is rewritten.
      assert.deepEqual(await kept(), history);

      // The next import finds each source where it was, by its first import.
      const { outcomes, missing } = await previewSent(files);
      assert.deepEqual(
        { outcomes, missing },
        { outcomes: seen.outcomes, missing: seen.missing },
      );
      const again = await runSent(files);
      assert.deepEqual(await firstsOf(again.id), sources);
      await undo(again.id);
      for (const { id } of [y, x]) await undo(id);
      assert.deepEqual(await orphans(), []);
      // With both first imports undone too, what stayed hidden still has its own source.
      const alone = await run(...partsOf("y", { location: ["N1,Yard III,"] }));
      assert.equal((await firstsOf(alone.id))?.[0]?.[1], y.id);
      assert.deepEqual(await orphans(), []);
    });

    it("a record it brought back that work was raised on stops it for both sources", async () => {
      const { parts } = await hidden();
      const refreshed = await runSent(asFiles(parts(NEXT)));
      const lamp = await idOf("asset", "x N1");
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "work_order", {
          site_id: site,
          asset_id: lamp,
          title: "Check the lamp",
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          target_from: "2026-12-01T00:00:00Z",
          finish_by: "2026-12-31T00:00:00Z",
        }),
      );
      const was = await database();
      const path = `${imports()}/${refreshed.id}/undo`;
      const plan = parseImportUndo((await call("GET", path)).body);
      assert.ok(plan.state === "blocked");
      assert.deepEqual(
        plan.dependents.map((d) => [d.kind, d.records.map((r) => r.name)]),
        [["work_order", ["Check the lamp"]]],
      );
      const sent = await call("POST", path, { digest: "0" });
      assert.deepEqual([sent.status, sent.body.undo], [409, plan]);
      assert.deepEqual(await database(), was);
      assert.deepEqual(await orphans(), []);
    });
  });

  describe("two systems that first came in together", () => {
    /** No number is in both. */
    const FIRST = {
      x: {
        location: ["L1,Kiln Hall,", "L2,Coil Bay,L1"],
        asset: ["A1,Press,L2,,S1", "A2,Guard,L2,A1,S2"],
      },
      y: {
        location: ["1,Tank Farm,", "2,Gate,1"],
        asset: ["11,Mixer,1,,Halden", "12,Motor,1,11,Halden"],
      },
    } satisfies Record<Source, Rows>;
    /** Y's files again, each with a new row under a number only X gave. */
    const TAKEN = {
      location: [...FIRST.y.location, "L1,Slip,"],
      asset: [...FIRST.y.asset, "A1,Winch,1,,Halden"],
    };
    const sentBy: Record<Way, (parts: readonly Part[]) => Promise<Sent[]>> = {
      files: async (parts) => asFiles(parts),
      sheets: asSheets,
      "split sheets": async (parts) => asSplit(parts),
    };
    /**
     * Both in one import: said to be two systems, said to be one, or from
     * before Hum asked, which left it unsaid.
     */
    const joined = async (
      rows: Record<Source, Rows> = FIRST,
      as: "two" | "one" | "unsaid" = "two",
      way: Way = "files",
    ) => {
      const saying = (source: Source) =>
        as === "two" ? ownOf(source) : { continues: null, system: "one" };
      const report = await runSent(
        await sentBy[way]([
          ...partsOf("x", rows.x, saying("x")),
          ...partsOf("y", rows.y, saying("y")),
        ]),
      );
      if (as === "unsaid") await asBefore();
      return report;
    };
    const retire = (key: string) =>
      withActor(h.pool, h.admin, async (tx) =>
        updateRecord(tx, "asset", await idOf("asset", key), {
          state: "retired",
        }),
      );
    /**
     * The same files, with their system's places by Hum code: the files of an
     * old import that are said to be apart know no other name for them.
     */
    async function placedByCode(parts: readonly Part[]): Promise<Part[]> {
      const codes = new Map(
        (await records()).flatMap(({ kind, key, row }) =>
          kind === "location" ? [[key, String(row.code)] as const] : [],
        ),
      );
      return parts.map((p) => ({
        ...p,
        csv: p.csv
          .split("\n")
          .map((line) => {
            const cells = line.split(",");
            const code = codes.get(`${sourceOf(p.name)} ${cells[2]}`);
            if (p.kind === "asset" && code) cells[2] = code;
            return cells.join(",");
          })
          .join("\n"),
      }));
    }

    for (const way of ["files", "sheets", "split sheets"] as const)
      for (const as of ["two", "unsaid"] as const)
        it(`a number only X gave isn't Y's, in ${way}${as === "unsaid" ? " from before Hum asked" : ""}`, async () => {
          const first = await joined(FIRST, as, way);
          const was = { x: await rowsOf("x"), all: await state() };
          assert.equal(was.all.length, 8);
          // Nothing says whether such an import was one system, so its files say.
          const say = async (parts: Part[]) =>
            as === "two"
              ? parts
              : again(
                  first,
                  // One sheet of both kinds holds the places it names.
                  way === "split sheets" ? parts : await placedByCode(parts),
                  way,
                );
          const beside = await say(partsOf("x", FIRST.x));
          for (const mine of await Promise.all(
            [
              partsOf("y", TAKEN),
              ...(way === "split sheets"
                ? []
                : [
                    [part("y", "location", TAKEN.location)],
                    [part("y", "asset", TAKEN.asset)],
                  ]),
            ].map(say),
          ))
            for (const parts of [mine, ...orders([...mine, ...beside])]) {
              const seen = await previewSent(await sentBy[way](parts));
              for (const o of outcomesOf(seen, "y"))
                if (/^[AL]/.test(o.source_id ?? "")) {
                  if (as === "two") {
                    assert.equal(o.result, "new");
                    continue;
                  }
                  assert.equal(o.result, "error");
                  assert.ok(o.reason?.code === "source_unconfirmed");
                  assert.deepEqual(o.reason.batch, { id: first.id, number: 1 });
                } else assert.equal(o.result, "no_change", o.source_id ?? "");
              for (const o of outcomesOf(seen, "x"))
                if (o.kind === "location" || o.source_id === "A1")
                  assert.equal(o.result, "no_change", o.source_id ?? "");
              assert.deepEqual(seen.missing, []);
            }
          // Beside a change of its own, the rest of Y's file still comes in.
          const moved = {
            location: ["1,Tank Farm II,", "2,Gate,1", "L1,Slip,"],
            asset: ["11,Mixer II,1,,Halden", "A1,Winch,1,,Halden"],
          };
          await runSent(await sentBy[way](await say(partsOf("y", moved))));
          assert.deepEqual(await rowsOf("x"), was.x);
          assert.deepEqual(
            (await state("y")).filter((r) => !/\| y [AL]/.test(r)),
            was.all
              .filter((r) => r.includes("| y "))
              .map((r) =>
                r
                  .replace("Mixer", "Mixer II")
                  .replace("Tank Farm", "Tank Farm II"),
              ),
          );
          assert.deepEqual(
            (await state("y")).filter((r) => /\| y [AL]/.test(r)),
            as === "two"
              ? [
                  "asset | y A1 | Winch | under - | at y 1 |  | Halden | in_service | ",
                  "location | y L1 | Slip | under - | ",
                ]
              : [],
          );
        });

    for (const turned of [false, true])
      it(`a joint refresh goes back whole or not at all, and each system keeps its own numbers${turned ? ", files turned round" : ""} (#1506)`, async () => {
        const first = await joined();
        const was = await state();
        const parts = again(first, [
          ...partsOf("x", {
            location: ["L1,Kiln Hall II,", "L2,Coil Bay,"],
            asset: ["A1,Press II,L1,,S1", "A2,Guard,L2,,S2"],
          }),
          ...partsOf("y", {
            location: ["1,Tank Farm,", "2,Gate II,", "3,Slip,"],
            // A number only X gave, now Y's as well.
            asset: ["11,Mixer,3,,Oslo", "12,Motor II,1,,", "A1,Winch,1,,"],
          }),
        ]);
        if (turned) parts.reverse();
        const seen = said(await preview(...parts));
        const refreshed = await run(...parts);
        const before = await state();
        const mine = await rowsOf("x");

        // Y's edited mixer sits in the slip, so none of X's goes back either.
        await rename("asset", "y 11", "Mixer by hand");
        const path = `${imports()}/${refreshed.id}/undo`;
        const plan = parseImportUndo((await call("GET", path)).body);
        assert.ok(plan.state === "blocked");
        assert.deepEqual(
          plan.dependents.map((d) => [d.kind, d.records.map((r) => r.name)]),
          [["asset", ["Mixer by hand"]]],
        );
        assert.equal((await call("POST", path, { digest: "0" })).status, 409);
        assert.deepEqual(await rowsOf("x"), mine);
        assert.deepEqual(
          await state(),
          before.map((r) => r.replace("| Mixer |", "| Mixer by hand |")),
        );

        // Out of the slip and named as before, it is still left alone.
        const at = async (key: string) => ({
          location_id: await idOf("location", key),
          parent_id: null,
        });
        const moved = await call(
          "POST",
          `/api/assets/${await idOf("asset", "y 11")}/move`,
          { from: await at("y 3"), to: await at("y 1") },
        );
        assert.equal(moved.status, 200, JSON.stringify(moved.body));
        await rename("asset", "y 11", "Mixer");
        await undo(refreshed.id);
        assert.deepEqual(
          await state(),
          was.map((r) =>
            r.includes("| y 11 |") ? r.replace("Halden", "Oslo") : r,
          ),
        );
        // Each number means what it did, bar the one edited in Hum.
        assert.deepEqual(
          said(await preview(...parts)),
          seen.map((o) => (o === "y 11 refreshed" ? "y 11 skipped edited" : o)),
        );
      });

    it("from before Hum asked, the same values under a number only X gave change nothing, and make nothing", async () => {
      const first = await joined(FIRST, "unsaid");
      const was = await state();
      const seen = await preview(
        ...again(first, [
          part("y", "location", ["1,Tank Farm,", "L1,Kiln Hall,"]),
          part("y", "asset", ["11,Mixer,1,,Halden", "A1,Press,L2,,"]),
        ]),
      );
      assert.deepEqual(said(seen), [
        "y 1 no_change",
        "y L1 error source_unconfirmed",
        // Which file's places it means nobody said, so it says no more now.
        "y 11 error ambiguous",
        "y A1 error ambiguous",
      ]);
      assert.deepEqual(await missing(seen), ["y 12", "y 2"]);
      const coded = await preview(
        ...again(
          first,
          await placedByCode([
            part("y", "asset", ["11,Mixer,1,,Halden", "A1,Press,1,,"]),
          ]),
        ),
      );
      assert.deepEqual(said(coded), [
        "y 11 no_change",
        "y A1 error source_unconfirmed",
      ]);
      assert.deepEqual(await state(), was);
    });

    it("said to continue its file of that import, a file is its own, and the number is a new record", async () => {
      const first = await joined();
      const was = await rowsOf("x");
      const mine = again(first, partsOf("y", TAKEN));
      const beside = again(first, partsOf("x", FIRST.x));
      for (const parts of [
        mine,
        ...orders([...mine, ...beside]),
        ...orders([...mine, ...partsOf("x", FIRST.x)]),
      ]) {
        const seen = await preview(...parts);
        assert.deepEqual(said({ outcomes: outcomesOf(seen, "y") }), [
          "y 1 no_change",
          "y 2 no_change",
          "y L1 new",
          "y 11 no_change",
          "y 12 no_change",
          "y A1 new",
        ]);
        assert.deepEqual(seen.missing, []);
      }
      await run(...mine);
      assert.deepEqual(await rowsOf("x"), was);
      // Each file now has its own, as Hum suggests.
      for (const [source, rows] of [
        ["x", ["L1,Kiln Hall II,", "L2,Coil Bay,"]],
        ["y", ["L1,Slip II,", "1,Tank Farm,"]],
      ] as const) {
        const seen = await preview(part(source, "location", rows));
        assert.equal(seen.outcomes[0]?.result, "refreshed");
        assert.equal(
          seen.outcomes[0]?.reason?.code === "refreshed" &&
            seen.outcomes[0].reason.differences[0]?.hum,
          source === "x" ? "Kiln Hall" : "Slip",
        );
      }
    });

    it("a renamed ID column is Y's once an answer names Y's file and confirms it, and never X's", async () => {
      const first = await joined();
      const was = await rowsOf("x");
      const could_be = (kind: Kind) =>
        SOURCES.map((s) =>
          from(
            first,
            `${s}-${kind}s.csv`,
            [`${s}-assets.csv`, `${s}-locations.csv`],
            ["location", "asset"],
            false,
          ),
        );
      const renamed = (kind: Kind, choice: Choice = {}) =>
        part("y", kind, TAKEN[kind], { id: "Nr", ...choice });
      const named = (kind: Kind, choice: Choice = {}) =>
        again(first, [renamed(kind, choice)]);
      const yes = { confirmed_id_column: 0 };
      for (const kind of ["location", "asset"] as const) {
        // Nothing in it says which of the two it is, so not even a confirmation can.
        for (const choice of [{}, { continues: first.id, ...yes }])
          await refused(
            asFiles([renamed(kind, choice)]),
            needed(asked(`y-${kind}s.csv`, [kind], could_be(kind))),
          );
        await refused(asFiles(named(kind)), {
          error: "identifier_unconfirmed",
          batch: 1,
          heading: "Key",
          value: kind === "asset" ? "A1" : "L1",
          source: `y-${kind}s.csv`,
          kind,
        });
        const beside = again(first, [part("x", kind, FIRST.x[kind])]);
        for (const parts of [
          named(kind, yes),
          ...orders([...named(kind, yes), ...beside]),
        ]) {
          const seen = await preview(...parts);
          assert.deepEqual(
            outcomesOf(seen, "y").map((o) => o.result),
            ["no_change", "no_change", "new"],
          );
          assert.deepEqual(seen.missing, []);
        }
        await run(...named(kind, yes));
        // The new heading is Y's from now on.
        assert.equal((await preview(renamed(kind))).counts.no_change, 3);
      }
      assert.deepEqual(await rowsOf("x"), was);
    });

    it("a number two lists of one system gave the same is both's, and either file still changes it", async () => {
      const first = await joined(
        {
          x: {
            location: ["S,Shared,", "L1,Kiln Hall,"],
            asset: ["S,Crane,S,,"],
          },
          y: {
            location: ["S,Shared,", "1,Tank Farm,"],
            asset: ["S,Crane,S,,"],
          },
        },
        "one",
      );
      assert.equal((await state()).length, 4);
      const id = await idOf("location", "x S");
      let turn = 0;
      const says = [
        (...parts: Part[]) => parts,
        (...parts: Part[]) => again(first, parts),
      ];
      for (const say of says)
        for (const source of SOURCES) {
          turn++;
          const { outcomes, missing: gone } = await run(
            ...say(
              part(source, "location", [`S,Shared ${turn},`]),
              part(source, "asset", [`S,Crane ${turn},S,,`]),
            ),
          );
          assert.deepEqual(
            outcomes.map((o) => o.result),
            ["refreshed", "refreshed"],
          );
          assert.equal(await idOf("location", "x S"), id);
          assert.deepEqual(
            gone.map((m) => m.source_id),
            [source === "x" ? "L1" : "1"],
          );
        }
      for (const say of says) {
        const pair = (y: string) =>
          orders(
            say(
              part("x", "location", ["S,Shared hall,"]),
              part("y", "location", [`S,${y},`]),
            ),
          );
        for (const files of pair("Shared hall")) {
          const seen = await preview(...files);
          assert.deepEqual(said(seen), ["x S refreshed"]);
          assert.equal(seen.outcomes[0]?.origins?.length, 2);
        }
        for (const files of pair("Other hall"))
          assert.deepEqual(said(await preview(...files)), [
            "x S error rows_differ",
          ]);
        // Missing only when neither file has it, and then once.
        const seen = await preview(
          ...say(
            part("x", "location", ["L1,Kiln Hall,"]),
            part("y", "location", ["1,Tank Farm,"]),
          ),
        );
        assert.deepEqual(await missing(seen), ["x S"]);
        const held = await preview(
          ...say(
            part("x", "location", [`S,Shared ${turn},`]),
            part("y", "location", ["1,Tank Farm,"]),
          ),
        );
        assert.deepEqual(await missing(held), ["x L1"]);
      }
    });

    it("a new number in both is one record or an error in one system, and two records in two", async () => {
      const pair = (y: string) =>
        orders([
          part("x", "location", ["L1,Kiln Hall,", "N1,Annex,"]),
          part("y", "location", ["1,Tank Farm,", `N1,${y},`]),
        ]);
      const first = await joined(FIRST, "one");
      for (const say of [
        (parts: Part[]) => parts,
        (parts: Part[]) => again(first, parts),
      ]) {
        for (const files of pair("Annex"))
          assert.deepEqual(said(await preview(...say(files))), [
            "x L1 no_change",
            "x N1 new",
            "y 1 no_change",
          ]);
        for (const files of pair("Yard"))
          assert.deepEqual(said(await preview(...say(files))), [
            "x L1 no_change",
            "x N1 error rows_differ",
            "y 1 no_change",
          ]);
      }
      await run(...(pair("Annex")[0] ?? []));
      for (const source of SOURCES)
        assert.deepEqual(
          said(await preview(part(source, "location", ["N1,Annex II,"]))),
          [`${source} N1 refreshed`],
        );
      site = await newSite();
      await joined();
      for (const y of ["Annex", "Yard"])
        for (const files of pair(y))
          assert.deepEqual(said(await preview(...files)), [
            "x L1 no_change",
            "x N1 new",
            "y 1 no_change",
            "y N1 new",
          ]);
    });

    it("each file misses only what files with its columns gave", async () => {
      const first = await joined();
      for (const say of [
        (parts: Part[]) => parts,
        (parts: Part[]) => again(first, parts),
      ]) {
        const [x, y, gate] = say([
          part("x", "asset", ["A2,Guard,L2,,S2"]),
          part("y", "asset", ["12,Motor,1,,Halden"]),
          part("y", "location", ["2,Gate,"]),
        ]);
        assert.ok(x && y && gate);
        assert.deepEqual(await missing(await preview(x)), ["x A1"]);
        assert.deepEqual(await missing(await preview(y)), ["y 11"]);
        for (const files of orders([x, y]))
          assert.deepEqual(await missing(await preview(...files)), [
            "x A1",
            "y 11",
          ]);
        assert.deepEqual(await missing(await preview(gate)), ["y 1"]);
      }
      const { id } = await run(part("y", "asset", ["12,Motor II,1,,Halden"]));
      const { rows } = await h.pool.query(
        "SELECT source_id FROM import_batch_missing WHERE batch_id = $1",
        [id],
      );
      assert.deepEqual(rows, [{ source_id: "11" }]);
    });

    it("one system's buildings and areas still name each other", async () => {
      const buildings = (rows: readonly string[], choice: Choice = {}) => ({
        ...part("x", "location", rows, { ...choice, id: "Building No" }),
        name: "x-buildings",
      });
      const areas = (rows: readonly string[], choice: Choice = {}) => ({
        ...part("x", "location", rows, { ...choice, id: "Area No" }),
        name: "x-areas",
      });
      const kit = (rows: readonly string[]) => part("x", "asset", rows);
      const first = await run(
        buildings(["B1,Main building,", "B2,Annex,"]),
        areas(["R1,Paint shop,B1", "R2,Store,Annex"]),
        kit(["A1,Oven,R1,,", "A2,Hoist,B2,,"]),
      );
      assert.equal(first.counts.new, 6);
      const later = [
        areas(["R1,Paint shop,B2", "R3,Lab,B1", "R4,Loft,Annex"]),
        kit(["A1,Oven,B1,,", "A3,Fan,R2,,", "A4,Lamp,Annex,,"]),
      ];
      for (const parts of [
        later,
        ...orders([...later, buildings(["B1,Main building,", "B2,Annex,"])]),
      ]) {
        const seen = await preview(...parts);
        assert.deepEqual(
          seen.outcomes
            .filter((o) => !o.source_id?.startsWith("B"))
            .map((o) => [o.source_id, o.result, o.parent ?? o.location]),
          [
            ["R1", "refreshed", "Annex"],
            ["R3", "new", "Main building"],
            ["R4", "new", "Annex"],
            ["A1", "refreshed", "Main building"],
            ["A3", "new", "Store"],
            ["A4", "new", "Annex"],
          ],
        );
      }
      await run(...later);
      // An area with a building's number may be that building.
      const twin = ["R2,Store,Annex", "B1,Booth,", "R5,Vault,B1"];
      const unsure = await preview(areas(twin));
      assert.deepEqual(said(unsure), [
        "x R2 no_change",
        "x B1 error source_unconfirmed",
        "x R5 error ambiguous",
      ]);
      // Said to be the areas' own file, it still may be: they are one system.
      const named = {
        continues: first.id,
        continues_file: "x-areas.csv",
      };
      const seen = await preview(areas(twin, named), kit(["A5,Bench,B1,,"]));
      assert.deepEqual(said(seen), [
        "x R2 no_change",
        "x B1 error source_unconfirmed",
        "x R5 error ambiguous",
        "x A5 error ambiguous",
      ]);
    });

    it("pages and shorter files of one export are one list, whatever came in with them", async () => {
      const full = "ID,Name,Parent";
      const page = (n: number, csv: string[], choice: Choice = {}): Part => ({
        name: `x-locations-${n}`,
        kind: "location",
        csv: csv.join("\n"),
        choice,
      });
      const y = part("y", "location", FIRST.y.location);
      const parts = [
        page(1, [full, "L1,Kiln Hall,"]),
        page(2, [full, "L2,Coil Bay,"]),
        page(3, ["ID,Name", "L3,Dock"]),
        y,
      ];
      for (const files of orders(parts)) {
        site = await newSite();
        await run(...files);
        const { rows } = await h.pool.query(
          `SELECT s ->> 'name' AS name, s -> 'first_import' AS first, s ->> 'first_file' AS file
           FROM import_batch, jsonb_array_elements(sources) s WHERE site_id = $1 ORDER BY 1`,
          [site],
        );
        assert.deepEqual(
          rows,
          [1, 2, 3]
            .map((n) => `x-locations-${n}.csv`)
            .concat("y-locations.csv")
            .map((name) => ({
              name,
              first: null,
              file: name.startsWith("x") ? "x-locations-1.csv" : name,
            })),
        );
        const seen = await preview(
          page(1, ["ID,Name", "L1,Kiln Hall II", "L2,Coil Bay", "L3,Dock II"]),
        );
        assert.deepEqual(said(seen), [
          "x L1 refreshed",
          "x L2 no_change",
          "x L3 refreshed",
        ]);
        assert.deepEqual(seen.missing, []);
        const short = await preview(page(9, [full, "L3,Dock III,"]));
        assert.deepEqual(said(short), ["x L3 refreshed"]);
        assert.deepEqual(await missing(short), ["x L1", "x L2"]);
      }
    });

    it("a file both could have made is refused, and one neither made too", async () => {
      const file = (name: string, csv: string, choice: Choice = {}): Part => ({
        name,
        kind: "asset",
        csv,
        choice,
      });
      await run(part("x", "location", ["L1,Kiln Hall,"]));
      const first = await run(
        file("x-kit", "ID,Name,Location,Make\nA1,Press,L1,Halden"),
        file("y-kit", "ID,Name,Location,Parent\n1,Mixer,L1,"),
      );
      // These two tie, so they are one list, as any two such files are.
      assert.deepEqual(
        said(await preview(file("y-kit", "ID,Name,Location\nA1,Press II,L1"))),
        ["y A1 refreshed"],
      );
      site = await newSite();
      await run(part("x", "location", ["L1,Kiln Hall,"]));
      const apart = await run(
        file("x-kit", "ID,Name,Location,Under\nA1,Press,L1,"),
        file("y-kit", "ID,Name,Location,Parent\n1,Mixer,L1,"),
      );
      for (const [csv, fits] of [
        ["ID,Name,Location\nA1,Press II,L1", true],
        ["Code,Name,Location\nA1,Press II,L1", false],
      ] as const)
        for (const choice of [{}, { continues: apart.id }])
          await refused(
            asFiles([file("z-kit", csv, choice)]),
            needed(
              asked(
                "z-kit.csv",
                ["asset"],
                ["x-kit.csv", "y-kit.csv"].map((name) =>
                  from(
                    apart,
                    name,
                    ["x-locations.csv", "x-kit.csv", "y-kit.csv"],
                    ["location", "asset"],
                    fits,
                  ),
                ),
              ),
            ),
          );
      assert.notEqual(first.id, apart.id);
    });

    it("sent twice at once and once more later, it writes once", async () => {
      const first = await joined();
      const files = asFiles(
        again(first, [...partsOf("x", FIRST.x), ...partsOf("y", TAKEN)]),
      );
      const { digest } = await previewSent(files);
      const id = randomUUID();
      const sent = await Promise.all([
        confirm(files, digest, id),
        confirm(files, digest, id),
      ]);
      const was = await state();
      sent.push(await confirm(files, digest, id));
      for (const { status, body } of sent) {
        assert.ok(status === 200 || status === 201, String(status));
        const { sources } = parseImportReport(body);
        assert.deepEqual(
          sources?.map((s) => [
            s.first_import,
            s.first_system,
            s.first_file,
            s.links_by_number,
          ]),
          [
            [first.id, "x-assets.csv", "x-locations.csv", []],
            [first.id, "x-assets.csv", "x-assets.csv", ["location"]],
            [first.id, "y-assets.csv", "y-locations.csv", []],
            [first.id, "y-assets.csv", "y-assets.csv", ["location"]],
          ],
        );
      }
      assert.deepEqual(await state(), was);
      assert.equal(was.length, 10);
    });

    /** The same with no asset under another, so any of them can be Retired. */
    const flat = (rows: Rows): Rows => ({
      location: rows.location,
      asset: rows.asset?.map((r) => r.replace(/,(A1|11),/, ",,")),
    });
    const FLAT = { x: flat(FIRST.x), y: flat(FIRST.y) };

    for (const as of ["two", "unsaid"] as const)
      it(`undone, what each file left comes back with that file only${as === "unsaid" ? ", from before Hum asked too" : ""}`, async () => {
        const first = await joined(FLAT, as);
        await retire("x A1");
        await retire("y 11");
        await undo(first.id);
        // Each with the place it is in, and what that is in.
        assert.equal((await state()).length, 5);
        const was = await rowsOf("x");
        const say = (parts: Part[]) =>
          as === "two" ? parts : again(first, parts);
        const y = say(partsOf("y", flat(TAKEN)));
        const beside = say(partsOf("x", FLAT.x));
        /** Once its places are back, an old import's assets name them by Hum code. */
        const placed = async (parts: Part[]) =>
          said(
            await run(
              ...(await placedByCode(parts.filter((p) => p.kind === "asset"))),
            ),
          );
        for (const parts of [y, ...orders([...y, ...beside])]) {
          const its = outcomesOf(await preview(...parts), "y");
          assert.deepEqual(said({ outcomes: its }), [
            "y 1 refreshed",
            "y 2 new",
            as === "two" ? "y L1 new" : "y L1 error kept_undone",
            as === "two" ? "y 11 refreshed" : "y 11 error ambiguous",
            as === "two" ? "y 12 new" : "y 12 error ambiguous",
            as === "two" ? "y A1 new" : "y A1 error kept_undone",
          ]);
        }
        await run(...y);
        if (as === "unsaid")
          assert.deepEqual(await placed(y), [
            "y 11 refreshed",
            "y 12 new",
            "y A1 error kept_undone",
          ]);
        assert.deepEqual(await rowsOf("x"), was);
        const others = await rowsOf("y");
        const seen = await run(...beside);
        assert.deepEqual(said(seen), [
          "x L1 refreshed",
          "x L2 refreshed",
          ...(as === "two"
            ? ["x A1 refreshed", "x A2 new"]
            : ["x A1 error ambiguous", "x A2 error ambiguous"]),
        ]);
        if (as === "unsaid")
          assert.deepEqual(await placed(beside), [
            "x A1 refreshed",
            "x A2 new",
          ]);
        assert.deepEqual(await rowsOf("y"), others);
      });

    it("undone with only X's kept, Y's file never takes them", async () => {
      const first = await joined(FLAT);
      await retire("x A1");
      await undo(first.id);
      const was = await rowsOf("x");
      const its = part("y", "asset", TAKEN.asset);
      const [named] = again(first, [its]);
      // Y has nothing left to continue, so its own file is no answer now.
      for (const file of [its, named])
        await refused(
          asFiles(file ? [file] : []),
          needed(
            asked(
              "y-assets.csv",
              ["asset"],
              [
                from(
                  first,
                  "x-assets.csv",
                  ["x-assets.csv", "x-locations.csv"],
                  ["location", "asset"],
                  false,
                ),
              ],
            ),
          ),
        );
      const wrong = { continues: first.id, continues_file: "x-assets.csv" };
      await refused(asFiles([{ ...its, choice: wrong }]), {
        error: "identifier_unconfirmed",
        batch: 1,
        heading: "ID",
        value: "11",
        source: "y-assets.csv",
        kind: "asset",
      });
      await run(...partsOf("y", TAKEN, own));
      assert.deepEqual(await rowsOf("x"), was);
      assert.equal((await rowsOf("y")).length, 6);
    });

    it("whatever they hold, together is the same as one after the other, and neither writes the other's", async () => {
      const seen = new Map<string, number>();
      for (let seed = 1; seed <= 10; seed++) {
        const random = randomFrom(seed);
        const pick = <T>(of: readonly T[]) =>
          of[Math.floor(random() * of.length)] as T;
        const some = <T>(of: readonly T[]) => of.filter(() => random() < 0.7);
        // Both use M1 to M3 and C1 to C4, but only name each other's own.
        const rowsFor = (s: Source, numbers: readonly string[]): Rows => ({
          location: [
            `${s}H,${pick(["Hall", "Hall II"])},`,
            ...some(numbers).map(
              (n) => `M${n},${pick(["Bay", "Bay II"])},${pick(["", `${s}H`])}`,
            ),
          ],
          asset: [
            `${s}T,${pick(["Line", "Line II"])},${s}H,,`,
            ...some([...numbers, "4"]).map(
              (n) =>
                `C${n},${pick(["Fan", "Fan II", ""])},${s}H,${pick(["", `${s}T`])},${pick(["", "S1"])}`,
            ),
          ],
        });
        const begin = { x: rowsFor("x", ["1"]), y: rowsFor("y", ["2"]) };
        // Unsaid, the first import can't tell one number in two files apart.
        begin.y.asset = begin.y.asset?.filter((r) => !r.startsWith("C4"));
        const steps = Array.from({ length: 3 }, () => ({
          x: rowsFor("x", ["1", "2", "3"]),
          y: rowsFor("y", ["1", "2", "3"]),
          edits: some(["x C1", "y C1", "x C2", "y C2"]).filter(
            () => random() < 0.8,
          ),
        }));
        const ends: unknown[] = [];
        for (const how of ["apart", "together", "turned", "unsaid"] as const) {
          site = await newSite();
          const first = await joined(begin, how === "unsaid" ? how : "two");
          const told: string[] = [];
          for (const [i, step] of steps.entries()) {
            for (const key of step.edits)
              if (
                (await records()).some(
                  (r) => r.kind === "asset" && r.key === key,
                )
              )
                await rename("asset", key, `By hand ${i}`);
            const parts = {
              x: again(first, partsOf("x", step.x)),
              y: again(first, partsOf("y", step.y)),
            };
            const all = [...parts.x, ...parts.y];
            const sets =
              how === "together"
                ? [all]
                : how === "turned"
                  ? [all.toReversed()]
                  : [parts.x, parts.y];
            const did: Record<string, unknown> = {};
            for (const files of sets) {
              const other = files === parts.x ? "y" : "x";
              const was = await rowsOf(other);
              const upload = asFiles(files);
              const plan = await previewSent(upload);
              const here = await records();
              for (const source of SOURCES) {
                if (!files.some((p) => p.name.startsWith(source))) continue;
                const its = outcomesOf(plan, source);
                if (how === "together")
                  for (const o of its)
                    seen.set(o.result, (seen.get(o.result) ?? 0) + 1);
                if (how === "unsaid")
                  for (const o of its)
                    if (o.reason?.code === "source_unconfirmed")
                      seen.set("unsure", (seen.get("unsure") ?? 0) + 1);
                did[source] = [
                  its.map(({ reason, ...o }) => [
                    o,
                    reason?.code === "edited" ? { ...reason, at: "" } : reason,
                  ]),
                  plan.missing.flatMap((m) => {
                    const key = here.find((r) => r.id === m.id)?.key ?? "";
                    return key.startsWith(source) ? key : [];
                  }),
                ];
              }
              const sent = await confirm(upload, plan.digest);
              if (sent.body.error !== "nothing_new")
                assert.equal(sent.status, 201, JSON.stringify(sent.body));
              if (sets.length === 2) assert.deepEqual(await rowsOf(other), was);
            }
            told.push(JSON.stringify(did).replace(/(ASSET|LOC)-\d+/g, "code"));
          }
          if (how !== "unsaid") ends.push({ told, state: await state() });
        }
        const [apart, together, turned] = ends;
        assert.deepEqual(together, apart, `seed ${seed}`);
        assert.deepEqual(turned, apart, `seed ${seed}, turned`);
      }
      for (const what of [
        "new",
        "refreshed",
        "no_change",
        "skipped",
        "error",
        "unsure",
      ])
        assert.ok((seen.get(what) ?? 0) > 10, `${what}: ${seen.get(what)}`);
    });
  });

  describe("a row that reads the same as a record only the other file gave", () => {
    const X: Rows = {
      location: ["L1,Kiln Hall,"],
      asset: ["A1,Press,L1,,S1"],
    };
    const Y: Rows = {
      location: ["1,Tank Farm,"],
      asset: ["11,Mixer,1,,Halden"],
    };
    const together = (choice: (source: Source) => Choice) => () =>
      run(...partsOf("x", X, choice("x")), ...partsOf("y", Y, choice("y")));
    /** Each way both can be in, and whether they are said to be two. */
    const starts = {
      "one after the other": {
        apart: true,
        unsaid: false,
        start: async () => (await both("files", { x: X, y: Y })).y,
      },
      "in one import": { apart: true, unsaid: false, start: together(ownOf) },
      "in one import, as one system": {
        apart: false,
        unsaid: false,
        start: together(() => ({ continues: null, system: "one" })),
      },
      "in one import from before Hum asked": {
        apart: false,
        unsaid: true,
        start: async () => {
          const first = await together(ownOf)();
          await asBefore();
          return first;
        },
      },
    };
    /** Y's files again: its own, X's L1 and A1 as they are in Hum, and new rows. */
    const filesOf = async (whole: boolean, choice: Choice = {}) => {
      const hall = await codeOf("location", "x L1");
      const cut = (p: Part, columns: number): Part => ({
        ...p,
        csv: p.csv
          .split("\n")
          .map((line) => line.split(",").slice(0, columns).join(","))
          .join("\n"),
      });
      const alike = {
        location: part("y", "location", ["L1,Kiln Hall,"], {
          ...choice,
          page: 2,
        }),
        asset: part("y", "asset", [`A1,Press,${whole ? hall : ""},,`], {
          ...choice,
          page: 2,
        }),
      };
      return [
        ...partsOf(
          "y",
          {
            location: ["1,Tank Farm,", "3,Shed,L1", "4,Gate,1"],
            asset: ["11,Mixer,1,,Halden", "12,Valve,L1,,", "13,Motor,,A1,"],
          },
          choice,
        ),
        // A shorter export says nothing of what it leaves out.
        whole ? alike.location : cut(alike.location, 2),
        whole ? alike.asset : cut(alike.asset, 2),
      ];
    };
    /** Each said to continue the first file of its kind and system. */
    const itsOwn = ({ id }: ImportReport, parts: readonly Part[]) =>
      parts.map((p) => ({
        ...p,
        choice: {
          continues: id,
          continues_file: `${p.name.slice(0, 1)}-${p.kind}s.csv`,
        },
      }));
    const byNumber = (seen: Pick<ImportPreview, "outcomes">) =>
      said({ outcomes: outcomesOf(seen, "y") }).sort();

    for (const [how, { apart, unsaid, start }] of Object.entries(starts)) {
      const expected = (whole: boolean) => {
        const link = apart ? "new" : "error ambiguous";
        const alike = apart ? "new" : "error source_unconfirmed";
        // Only the row in its own file is in the system of one that names it.
        const under = (short: boolean) =>
          unsaid || (apart && short) ? "error parent_error" : link;
        // With only its name, A1 is a new asset that says no place.
        const press = apart && !whole ? "error location_missing" : alike;
        return [
          "y 1 no_change",
          // The place in its row is only in another file of that import.
          `y 11 ${unsaid ? "error ambiguous" : "no_change"}`,
          `y 12 ${link}`,
          `y 13 ${under(!whole)}`,
          `y 3 ${under(false)}`,
          "y 4 new",
          `y A1 ${press}`,
          `y L1 ${alike}`,
        ];
      };
      for (const whole of [true, false])
        it(`${how}, ${whole ? "every value the same" : "only names given"}: it is ${apart ? "a record of its own" : "an error"}, and X's record stays`, async () => {
          for (const [at, beside] of ["alone", "first", "last"].entries()) {
            if (at > 0) site = await newSite();
            const gave = await start();
            const was = await rowsOf("x");
            const mine = await filesOf(whole);
            const sent =
              beside === "alone"
                ? mine
                : beside === "first"
                  ? [...mine, ...partsOf("x", X)]
                  : [...partsOf("x", X), ...mine];
            const parts = unsaid ? itsOwn(gave, sent) : sent;
            const seen = await preview(...parts);
            assert.deepEqual(byNumber(seen), expected(whole), beside);
            assert.deepEqual(await missing(seen), []);
            for (const [kind, key] of apart
              ? []
              : ([
                  ["location", "L1"],
                  ["asset", "A1"],
                ] as const)) {
              const o = outcomesOf(seen, "y").find((o) => o.source_id === key);
              assert.deepEqual(o?.reason, {
                code: "source_unconfirmed",
                value: await codeOf(kind, `x ${key}`),
                batch: { id: gave.id, number: 1 },
              });
            }
            const report = await run(...parts);
            assert.deepEqual(byNumber(report), expected(whole));
            assert.deepEqual(await rowsOf("x"), was);
            const { rows } = await h.pool.query(
              `SELECT result, record_id FROM import_batch_row
               WHERE batch_id = $1 AND (record_id = ANY ($2::uuid[]) OR result = 'error')
                 AND origins::text LIKE '%"y-%'`,
              [report.id, was.map((r) => r.id)],
            );
            assert.deepEqual(
              rows,
              Array.from(
                { length: apart ? (whole ? 0 : 2) : unsaid ? 6 : 5 },
                () => ({
                  result: "error",
                  record_id: null,
                }),
              ),
            );
            // Again, it has nothing new, and says the same of those rows.
            const all = await state();
            const upload = asFiles(parts);
            const again = await previewSent(upload);
            assert.deepEqual(
              byNumber(again),
              expected(whole).map((o) => o.replace("new", "no_change")),
            );
            const { body } = await confirm(upload, again.digest);
            assert.equal(body.error, "nothing_new");
            assert.deepEqual(await state(), all);
          }
        });

      it(`${how}: a file of only such rows ${apart ? "is all new" : "has nothing new"}`, async () => {
        const first = await start();
        const was = await rowsOf("x");
        const all = await state();
        const mine = (await filesOf(true)).slice(2);
        const upload = asFiles(unsaid ? itsOwn(first, mine) : mine);
        const { digest, counts } = await previewSent(upload);
        assert.equal(apart ? counts.new : counts.error, 2);
        const sent = await confirm(upload, digest);
        if (apart) assert.equal(sent.status, 201, JSON.stringify(sent.body));
        else {
          assert.equal(sent.body.error, "nothing_new");
          assert.deepEqual(await state(), all);
        }
        assert.deepEqual(await rowsOf("x"), was);
      });

      it(`${how}: said to continue Y's file it is the same, and said to be new, all its own`, async () => {
        for (const said of ["continues", "new"] as const) {
          site = await newSite();
          const first = await start();
          const was = await rowsOf("x");
          const parts = await filesOf(
            true,
            said === "new" ? { continues: null, system: "z" } : {},
          );
          const report = await run(
            ...(said === "new" ? parts : itsOwn(first, parts)),
          );
          assert.deepEqual(
            byNumber(report),
            said === "new"
              ? expected(true).map((o) => `${o.split(" ", 2).join(" ")} new`)
              : expected(true),
            said,
          );
          assert.deepEqual(await rowsOf("x"), was);
        }
      });
    }

    it("a link its file can't place is still said first", async () => {
      await starts["one after the other"].start();
      const seen = await preview(
        part("y", "location", ["1,Tank Farm,", "L1,Kiln Hall,Nowhere"]),
      );
      assert.deepEqual(byNumber(seen), ["y 1 no_change", "y L1 error unknown"]);
    });
  });

  it("whatever two sources hold, together is the same as one after the other", async () => {
    /** When an edit was made, and whether the other source had what a link names yet, go by which came first. */
    const comparable = (reason: ImportPreview["outcomes"][number]["reason"]) =>
      reason?.code === "edited"
        ? { ...reason, at: "" }
        : reason?.code === "unknown" || reason?.code === "ambiguous"
          ? { field: reason.field, value: reason.value }
          : reason;
    const seen = new Map<string, number>();
    for (let seed = 1; seed <= 12; seed++) {
      const random = randomFrom(seed);
      const pick = <T>(of: readonly T[]) =>
        of[Math.floor(random() * of.length)] as T;
      const some = <T>(of: readonly T[]) => of.filter(() => random() < 0.7);
      const rowsFor = (): Rows => ({
        location: [
          `L1,${pick(["Hall", "Hall II"])},`,
          ...some(["L2", "L3", "L4"]).map(
            (id) => `${id},${pick(["Bay", "Bay II"])},${pick(["", "L1"])}`,
          ),
        ],
        asset: [
          `A1,${pick(["Pump", "Pump II"])},L1,,`,
          ...some(["A2", "A3", "A4", "A5"]).map(
            (id) =>
              `${id},${pick(["Fan", "Fan", "Fan II", ""])},${pick(["L1", "L1", "L2", "L3"])},${pick(["", "", "A1", "A2"])},${pick(["", "S1"])}`,
          ),
        ],
      });
      const steps = Array.from({ length: 4 }, () => ({
        x: rowsFor(),
        y: rowsFor(),
        edits: some(["x A1", "y A1", "x A2", "y A2", "x L1", "y L1"]).filter(
          () => random() < 0.4,
        ),
        // X's file can come in two pages that share rows.
        pages: random() < 0.5,
      }));
      const [begin, ...later] = steps;
      assert.ok(begin);
      const ends: unknown[] = [];
      for (const how of ["apart", "together", "turned"] as const) {
        site = await newSite();
        const first = await both("files", begin);
        const told: unknown[] = [];
        for (const [i, step] of later.entries()) {
          for (const key of step.edits) {
            const kind = key.includes("A") ? "asset" : "location";
            if ((await records()).some((r) => r.kind === kind && r.key === key))
              await rename(kind, key, `By hand ${i}`);
          }
          const parts = {
            x: partsOf("x", step.x, { continues: first.x.id }),
            y: partsOf("y", step.y, { continues: first.y.id }),
          };
          if (step.pages)
            parts.x.push(
              part("x", "asset", (step.x.asset ?? []).slice(0, 2), {
                continues: first.x.id,
                page: 2,
              }),
            );
          const sets =
            how === "apart"
              ? [parts.x, parts.y]
              : how === "together"
                ? [[...parts.x, ...parts.y]]
                : [[...parts.x, ...parts.y].reverse()];
          const did: Record<string, unknown> = {};
          for (const files of sets) {
            const upload = asFiles(files);
            const plan = await previewSent(upload);
            const all = await records();
            for (const source of SOURCES) {
              if (!files.some((p) => p.name.startsWith(source))) continue;
              const its = outcomesOf(plan, source);
              if (how === "together")
                for (const o of its)
                  seen.set(o.result, (seen.get(o.result) ?? 0) + 1);
              did[source] = [
                its.map(({ reason, ...o }) => [o, comparable(reason)]),
                plan.missing.flatMap((m) => {
                  const key = all.find((r) => r.id === m.id)?.key ?? "";
                  return key.startsWith(source) ? key : [];
                }),
              ];
            }
            const sent = await confirm(upload, plan.digest);
            if (sent.body.error !== "nothing_new")
              assert.equal(sent.status, 201, JSON.stringify(sent.body));
          }
          // A Hum code goes by which was written first, so none is compared.
          told.push(
            JSON.stringify(did).replace(/(ASSET|LOC|A|L)-\d+/g, "code"),
          );
        }
        ends.push({ told, state: await state() });
      }
      const [apart, together, turned] = ends;
      assert.deepEqual(together, apart, `seed ${seed}`);
      assert.deepEqual(turned, apart, `seed ${seed}, turned`);
    }
    for (const what of ["new", "refreshed", "no_change", "skipped", "error"])
      assert.ok((seen.get(what) ?? 0) > 10, `${what}: ${seen.get(what)}`);
  });
});
