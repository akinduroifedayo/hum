import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  type ImportPreview,
  type ImportReport,
  type ImportSourceInfo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { editsSince } from "../src/import-history.ts";
import { asked, from, needed } from "./import-answers.ts";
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
  sentAs,
  type Way,
} from "./import-parts.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Values = Record<string, unknown>;
type Rows = Partial<Record<Kind, readonly string[]>>;
const KINDS = ["location", "asset"] as const;
const HEADS = {
  location: "ID,Name,Parent",
  asset: "ID,Name,Location,Parent,Serial",
};
/** Whether the second system calls its columns what the first one does. */
const HEADINGS = { "the same headings": "ID", "another ID heading": "Tag" };

/**
 * One system's files: `x-locations` and `x-assets`. Which system a file really
 * is from is only in its name, which Hum never reads anything from.
 */
const filesOf = (
  system: string,
  rows: Rows,
  { id = "ID", page, ...choice }: Choice & { id?: string; page?: number } = {},
): Part[] =>
  KINDS.flatMap((kind) =>
    rows[kind]
      ? [
          {
            name: `${system}-${kind}s${page ? `-${page}` : ""}`,
            kind,
            csv: [HEADS[kind].replace(/^ID/, id), ...rows[kind]].join("\n"),
            choice,
          },
        ]
      : [],
  );
const newOf = (system: string) => ({ continues: null, system });
const NEW = { continues: null };

/** The same numbers in both, for other things. */
const X: Rows = {
  location: ["L1,Kiln Hall,", "L2,Coil Bay,L1"],
  asset: ["A1,Press,L2,,S1", "A2,Guard,L2,A1,S2"],
};
const Y: Rows = {
  location: ["L1,Tank Farm,", "L2,Gate,L1"],
  asset: ["A1,Mixer,L1,,S9", "A2,Motor,L1,A1,"],
};
/** Rows that read the same in both, too. */
const TWIN: Rows = {
  location: ["H1,Main hall,", "H2,Pit,H1"],
  asset: ["P1,Pump,H1,,", "P2,Drive,H1,P1,"],
};
const newer = (rows: Rows): Rows => ({
  location: rows.location?.map((r) => r.replace(/^(\w+,[^,]+)/, "$1 II")),
  asset: rows.asset?.map((r) => r.replace(/^(\w+,[^,]+)/, "$1 II")),
});

const systemIn = (source: string | undefined) =>
  /(?:^|› )([a-z]+)-/.exec(source ?? "")?.[1] ?? "";
/** Each outcome as `y A1 error ambiguous`. */
const said = ({ outcomes }: Pick<ImportPreview, "outcomes">) =>
  outcomes.map((o) =>
    [
      [...new Set(o.origins?.map((at) => systemIn(at.source)))].join("+"),
      o.source_id,
      o.result,
      ...(o.reason && o.reason.code !== o.result ? [o.reason.code] : []),
    ].join(" "),
  );

describe("which system each file is from (#1497)", () => {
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
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: callHeaders(ada),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Values };
  }
  const imports = () => `/sites/${site}/imports`;
  const see = (body: Values) => call("POST", `${imports()}/preview`, body);
  const confirm = (
    files: readonly Sent[],
    digest: string,
    id: string = randomUUID(),
  ) => call("POST", imports(), { files, id, digest });
  async function previewSent(files: readonly Sent[]): Promise<ImportPreview> {
    const { status, body } = await see({ files });
    assert.equal(status, 200, JSON.stringify(body));
    return parseImportPreview(body);
  }
  async function runSent(files: readonly Sent[]): Promise<ImportReport> {
    const { digest } = await previewSent(files);
    const { status, body } = await confirm(files, digest);
    assert.equal(status, 201, JSON.stringify(body));
    return parseImportReport(body);
  }
  const preview = (parts: readonly Part[]) => previewSent(asFiles(parts));
  const run = (parts: readonly Part[]) => runSent(asFiles(parts));
  /** Both routes refuse the files the same way, and write nothing. */
  async function refused(files: readonly Sent[], error: Values, status = 409) {
    const was = await database();
    const seen = await see({ files });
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
      `${tables
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS sum FROM "${name}" t`,
        )
        .join(" UNION ALL ")} ORDER BY name`,
    );
    return rows;
  }
  /** Everything kept of one import, as text. */
  const storedText = async (id: string): Promise<string[]> =>
    (
      await h.pool.query(
        `SELECT b::text AS row FROM import_batch b WHERE id = $1
         UNION ALL SELECT r::text FROM import_batch_row r WHERE batch_id = $1
         UNION ALL SELECT f::text FROM import_batch_refresh f WHERE batch_id = $1
         UNION ALL SELECT m::text FROM import_batch_missing m WHERE batch_id = $1
         ORDER BY 1`,
        [id],
      )
    ).rows.map((r) => r.row);
  /** What each of the site's imports keeps of its files, which nothing may rewrite. */
  const imported = async () =>
    (
      await h.pool.query(
        `SELECT id, sources::text, continues::text, headers::text, columns::text
         FROM import_batch WHERE site_id = $1 ORDER BY number`,
        [site],
      )
    ).rows;
  const sourcesOf = async (id: string): Promise<ImportSourceInfo[]> =>
    (await h.pool.query("SELECT sources FROM import_batch WHERE id = $1", [id]))
      .rows[0].sources;

  /** Who last edited each record by hand, and when. */
  const edits = async () => {
    const all = await records();
    const of = async (kind: Kind) => [
      ...(await editsSince(
        h.pool,
        kind,
        all.filter((r) => r.kind === kind).map((r) => r.id),
      )),
    ];
    return [...(await of("location")), ...(await of("asset"))];
  };

  type Made = { id: string; key: string; kind: Kind; row: Values };
  /** Every record by the system whose file made it. */
  async function records(): Promise<Made[]> {
    const { rows } = await h.pool.query(
      `SELECT r.record_id AS id, coalesce(r.kind, b.kind) AS kind, r.source_id AS number,
         r.origins, b.file_name, coalesce(to_jsonb(a), to_jsonb(l)) AS row
       FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id
       LEFT JOIN asset a ON a.id = r.record_id
       LEFT JOIN location l ON l.id = r.record_id
       WHERE b.site_id = $1 AND r.result = 'new'`,
      [site],
    );
    return rows
      .filter((r) => r.row.deleted_at === null)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        key: `${[
          ...new Set(
            (r.origins ?? [{ source: r.file_name }]).map(
              (o: { source: string }) => systemIn(o.source),
            ),
          ),
        ]
          .sort()
          .join("+")} ${r.number}`,
        row: r.row,
      }))
      .sort((a, b) => (`${a.kind}${a.key}` < `${b.kind}${b.key}` ? -1 : 1));
  }
  const rowsOf = async (system: string) =>
    (await records()).filter((r) => r.key.startsWith(`${system} `));
  /** What an import may change of each record, in words no two sites differ in. */
  async function state(system?: string): Promise<string[]> {
    const all = await records();
    const keyOf = (id: unknown) => all.find((r) => r.id === id)?.key ?? "-";
    return all
      .filter((r) => !system || r.key.startsWith(`${system} `))
      .map(({ key, kind, row }) =>
        [
          key,
          row.name,
          `under ${keyOf(row.parent_id)}`,
          ...(kind === "asset"
            ? [`at ${keyOf(row.location_id)}`, row.serial_number ?? "-"]
            : []),
          ...(row.undone_at === null ? [] : ["hidden"]),
        ].join(" | "),
      );
  }
  const recordOf = async (kind: Kind, key: string): Promise<Made> => {
    const found = (await records()).filter(
      (r) => r.kind === kind && r.key === key,
    );
    assert.equal(found.length, 1, `${kind} ${key}`);
    return found[0] as Made;
  };
  const codeOf = async (kind: Kind, key: string) =>
    String((await recordOf(kind, key)).row.code);
  const edit = async (kind: Kind, key: string, name: string) => {
    const { id } = await recordOf(kind, key);
    const { status } = await call("PATCH", `/${kind}s/${id}`, { name });
    assert.equal(status, 200);
  };
  const retire = async (...keys: string[]) => {
    for (const key of keys) {
      const { id } = await recordOf("asset", key);
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "asset", id, { state: "retired" }),
      );
    }
  };
  async function undo({ id }: ImportReport) {
    const path = `${imports()}/${id}/undo`;
    const plan = parseImportUndo((await call("GET", path)).body);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    const { status } = await call("POST", path, { digest: plan.digest });
    assert.equal(status, 200);
    return plan;
  }
  async function missing(seen: Pick<ImportPreview, "missing">) {
    const all = await records();
    return seen.missing
      .map((m) => all.find((r) => r.id === m.id)?.key ?? "?")
      .sort();
  }
  const numbered = ({ id, number }: ImportReport) => ({ id, number });
  /** The names a system's files go by. */
  const named = (system: string) => [
    `${system}-assets.csv`,
    `${system}-locations.csv`,
  ];
  /** The file of one kind of each system, as the refusal offers it. */
  const offers = (
    kind: Kind,
    ...systems: [batch: ImportReport, system: string, fits: boolean][]
  ) =>
    systems.map(([batch, system, fits]) =>
      from(
        batch,
        `${system}-${kind}s.csv`,
        named(system),
        ["location", "asset"],
        fits,
      ),
    );

  for (const [headings, id] of Object.entries(HEADINGS)) {
    const same = id === "ID";
    const bothWays = { "other things": Y, "the same things": X };

    describe(`one after the other, with ${headings}`, () => {
      for (const [what, rows] of Object.entries(bothWays)) {
        it(`a second system with the same numbers for ${what} is asked, and never touches the first`, async () => {
          const x = await run(filesOf("x", X));
          const was = await rowsOf("x");
          const mine = filesOf("y", rows, { id });
          for (const files of orders(mine))
            await refused(
              asFiles(files),
              needed(
                ...(["asset", "location"] as const).map((kind) =>
                  asked(
                    `y-${kind}s.csv`,
                    [kind],
                    offers(kind, [x, "x", same]),
                    {
                      ...(same && { suggested: 0 }),
                    },
                  ),
                ),
              ),
            );
          const report = await run(filesOf("y", rows, { id, ...NEW }));
          assert.equal(report.counts.new, 4);
          assert.deepEqual(report.missing, []);
          assert.deepEqual(await rowsOf("x"), was);
          assert.deepEqual(
            await state("y"),
            (await stateAlone(filesOf("y", rows, { id, ...NEW }))).map(String),
          );
        });

        it(`later each file of ${what} goes on with the system it names, alone and together`, async () => {
          const start = async () => {
            site = await newSite();
            const x = await run(filesOf("x", X));
            const y = await run(filesOf("y", rows, { id, ...NEW }));
            return {
              x: again(x, filesOf("x", newer(X))),
              y: again(y, filesOf("y", newer(rows), { id })),
            };
          };
          const ends: string[][] = [];
          for (const how of ["x first", "y first", "both", "turned"]) {
            const { x, y } = await start();
            const sets =
              how === "x first"
                ? [x, y]
                : how === "y first"
                  ? [y, x]
                  : [how === "both" ? [...x, ...y] : [...x, ...y].reverse()];
            for (const files of sets) {
              const others = files === x ? "y" : files === y ? "x" : "none";
              const was = await rowsOf(others);
              const report = await run(files);
              assert.equal(report.counts.refreshed, files.length * 2);
              assert.deepEqual(report.missing, []);
              assert.deepEqual(await rowsOf(others), was);
            }
            ends.push(await state());
          }
          for (const end of ends.slice(1)) assert.deepEqual(end, ends[0]);
          assert.equal(ends[0]?.filter((r) => r.includes(" II |")).length, 8);
        });
      }

      it("a wrong answer is the Admin's, and the preview says which system each file is read as", async () => {
        const x = await run(filesOf("x", X));
        await run(filesOf("y", Y, { id, ...NEW }));
        const files = filesOf("y", newer(Y), {
          id,
          continues: x.id,
          ...(!same && { confirmed_id_column: 0 }),
        });
        const { read_as } = await preview(files);
        assert.deepEqual(
          read_as,
          (["asset", "location"] as const).map((kind) => ({
            source: `y-${kind}s.csv`,
            kinds: [kind],
            continues: { import: numbered(x), file: null },
            files: named("x"),
          })),
        );
      });

      it("links to what only the other system has say which record that is, and only its code links", async () => {
        await run(filesOf("x", X));
        const [bay, press] = [
          await codeOf("location", "x L2"),
          await codeOf("asset", "x A1"),
        ];
        const rows = [
          "1,Tap,L2,,",
          "2,Tap,Coil Bay,,",
          `3,Tap,${bay},A1,`,
          `4,Tap,${bay},Press,`,
          `5,Tap,${bay},${press},`,
          "6,Tap,Nowhere,,",
        ];
        for (const more of [{}, { location: ["9,Annex,"] }]) {
          const seen = await preview(
            filesOf("y", { ...more, asset: rows }, { id, ...NEW }),
          );
          assert.deepEqual(
            seen.outcomes
              .filter((o) => o.kind === "asset")
              .map((o) => [o.result, o.reason]),
            [
              ["location", "L2", bay],
              ["location", "Coil Bay", bay],
              ["parent", "A1", press],
              ["parent", "Press", press],
            ]
              .map(([field, value, code]) => [
                "error",
                {
                  code: "ambiguous",
                  field,
                  value,
                  matches: [{ by: "code", value: code }],
                },
              ])
              .concat([
                ["new", null as never],
                [
                  "error",
                  { code: "unknown", field: "location", value: "Nowhere" },
                ],
              ] as never),
          );
        }
      });
    });

    describe(`first together, with ${headings}`, () => {
      const joint = (x: Rows, y: Rows) => [
        ...filesOf("x", x, newOf("x")),
        ...filesOf("y", y, { id, ...newOf("y") }),
      ];

      it("files of one kind that don't say whether they are one system are asked", async () => {
        for (const choice of [{}, NEW])
          for (const files of orders([
            ...filesOf("x", X, choice),
            ...filesOf("y", Y, { id, ...choice }),
          ]))
            await refused(
              asFiles(files),
              needed(
                ...["x-assets.csv", "x-locations.csv"].map((name) =>
                  asked(
                    name,
                    [name.includes("asset") ? "asset" : "location"],
                    [],
                    { group: true },
                  ),
                ),
                ...["y-assets.csv", "y-locations.csv"].map((name) =>
                  asked(
                    name,
                    [name.includes("asset") ? "asset" : "location"],
                    [],
                    { group: true },
                  ),
                ),
              ),
            );
      });

      for (const [what, rows] of Object.entries(bothWays))
        it(`two systems with the same numbers for ${what} each make their own, and keep them`, async () => {
          const ends: unknown[] = [];
          for (const how of ["alone", "together", "turned"]) {
            site = await newSite();
            const parts = joint(X, rows);
            const first = await run(how === "turned" ? parts.reverse() : parts);
            assert.deepEqual(
              [first.counts.new, first.outcomes.length, first.missing],
              [8, 8, []],
            );
            const steps = [
              await state("x"),
              (await state("y")).map((r) => r.replaceAll(/\by /g, "x ")),
            ];
            if (rows === X) assert.deepEqual(steps[0], steps[1]);
            const x = again(first, filesOf("x", newer(X)));
            const y = again(
              first,
              filesOf("y", newer({ ...rows, location: undefined }), { id }),
            );
            for (const files of how === "alone"
              ? [x, y]
              : how === "together"
                ? [[...x, ...y]]
                : [[...x, ...y].reverse()]) {
              const other = files === x ? "y" : files === y ? "x" : "none";
              const was = await rowsOf(other);
              const report = await run(files);
              assert.equal(report.counts.refreshed, files.length * 2);
              assert.deepEqual(await missing(report), []);
              assert.deepEqual(await rowsOf(other), was);
            }
            ends.push([steps, await state()]);
          }
          assert.deepEqual(ends[1], ends[0]);
          assert.deepEqual(ends[2], ends[0]);
        });

      it("a number only the other system gave is a new record, whatever its row says", async () => {
        const own: Rows = {
          location: ["1,Tank Farm,"],
          asset: ["11,Mixer,1,,S9"],
        };
        const first = await run(joint(X, own));
        const was = await rowsOf("x");
        const later: Rows = {
          location: ["1,Tank Farm,", "L1,Kiln Hall,", "L3,Slip,L1"],
          asset: ["11,Mixer,1,,S9", "A1,Press,L1,,S1", "A9,Winch,L1,A1,"],
        };
        const mine = again(first, filesOf("y", later, { id }));
        for (const files of [
          mine,
          ...orders([...mine, ...again(first, filesOf("x", X))]),
        ]) {
          const seen = await preview(files);
          assert.deepEqual(
            said(seen).filter((o) => o.startsWith("y")),
            [
              "y 1 no_change",
              "y L1 new",
              "y L3 new",
              "y 11 no_change",
              "y A1 new",
              "y A9 new",
            ],
          );
          assert.deepEqual(seen.missing, []);
        }
        await run(mine);
        assert.deepEqual(await rowsOf("x"), was);
        assert.deepEqual(
          (await state("y")).filter((r) => /Press|Winch|Slip/.test(r)),
          [
            "y A1 | Press | under - | at y L1 | S1",
            "y A9 | Winch | under y A1 | at y L1 | -",
            "y L3 | Slip | under y L1",
          ],
        );
      });

      it("what one system does to a record they both had stays with its own", async () => {
        const first = await run(joint(TWIN, TWIN));
        assert.equal(first.counts.new, 8);
        assert.deepEqual(
          first.outcomes.map((o) => o.origins?.length),
          Array.from({ length: 8 }, () => 1),
        );
        const was = await rowsOf("x");
        // Its values, its links and the place it is in.
        await run(
          again(
            first,
            filesOf(
              "y",
              {
                location: ["H1,Depot,", "H2,Pit,"],
                asset: ["P1,Skid,H2,,S9", "P2,Drive,H1,,"],
              },
              { id },
            ),
          ),
        );
        assert.deepEqual(await rowsOf("x"), was);
        assert.deepEqual(await state("y"), [
          "y P1 | Skid | under - | at y H2 | S9",
          "y P2 | Drive | under - | at y H1 | -",
          "y H1 | Depot | under -",
          "y H2 | Pit | under -",
        ]);
        await edit("asset", "y P1", "Skid by hand");
        const both = await run(
          again(first, [
            ...filesOf("x", { asset: ["P1,Pump X,H1,,"] }),
            ...filesOf("y", { asset: ["P1,Pump Y,H1,,"] }, { id }),
          ]),
        );
        assert.deepEqual(said(both), ["x P1 refreshed", "y P1 skipped edited"]);
        assert.deepEqual(await missing(both), ["x P2", "y P2"]);
      });

      it("children name their own system's place and parent, by number, name or code", async () => {
        const first = await run(joint(X, Y));
        for (const by of ["number", "name", "code"] as const) {
          const childOf = async (system: "x" | "y") => {
            const [hall, press] =
              system === "x" ? ["Kiln Hall", "Press"] : ["Tank Farm", "Mixer"];
            const to =
              by === "number"
                ? ["L1", "A1"]
                : by === "name"
                  ? [hall, press]
                  : [
                      await codeOf("location", `${system} L1`),
                      await codeOf("asset", `${system} A1`),
                    ];
            return again(
              first,
              filesOf(
                system,
                {
                  location: [`N${by},Nook,${to[0]}`],
                  asset: [
                    `T${by},Tap,${to[0]},,`,
                    `U${by},Lamp,${system === "x" ? "L2" : "L1"},${to[1]},`,
                  ],
                },
                { id: system === "y" ? id : "ID" },
              ),
            );
          };
          const [x, y] = [await childOf("x"), await childOf("y")];
          for (const files of orders([...x, ...y]))
            assert.equal((await preview(files)).counts.new, 6, by);
          await run([...y, ...x]);
          assert.deepEqual(
            (await state()).filter((r) => r.includes(by)),
            [
              `x T${by} | Tap | under - | at x L1 | -`,
              `x U${by} | Lamp | under x A1 | at x L2 | -`,
              `y T${by} | Tap | under - | at y L1 | -`,
              `y U${by} | Lamp | under y A1 | at y L1 | -`,
              `x N${by} | Nook | under x L1`,
              `y N${by} | Nook | under y L1`,
            ],
          );
        }
      });

      it("undone, what each system kept is only its own again", async () => {
        const flat = (rows: Rows): Rows => ({
          ...rows,
          asset: rows.asset?.map((r) => r.replace(",A1,", ",,")),
        });
        const first = await run(joint(flat(X), flat(Y)));
        await retire("x A1", "y A2");
        await undo(first);
        // Each with the place it is in, and what that is in.
        assert.equal((await state("x")).length, 3);
        assert.equal((await state("y")).length, 2);
        const was = await rowsOf("x");
        const mine = filesOf("y", flat(Y), { id });
        await refused(
          asFiles(mine),
          needed(
            ...(["asset", "location"] as const).map((kind) =>
              asked(
                `y-${kind}s.csv`,
                [kind],
                offers(kind, [first, "x", same], [first, "y", true]),
                same ? {} : { suggested: 1 },
              ),
            ),
          ),
        );
        const back = await run(again(first, mine));
        assert.deepEqual(said(back), [
          "y L1 refreshed",
          "y L2 new",
          "y A1 new",
          "y A2 refreshed",
        ]);
        assert.deepEqual(await rowsOf("x"), was);
        assert.deepEqual(said(await run(again(first, filesOf("x", flat(X))))), [
          "x L1 refreshed",
          "x L2 refreshed",
          "x A1 refreshed",
          "x A2 new",
        ]);
        assert.equal((await state()).filter((r) => /hidden/.test(r)).length, 0);
      });

      it("a joint refresh undone, each system has back what it had, and what is left is only its own (#1506)", async () => {
        const first = await run(joint(X, Y));
        await edit("asset", "x A2", "Guard by hand");
        // The same new number and name in both, and changes to what they share.
        const later = (rows: Rows): Rows => ({
          location: newer(rows).location,
          asset: [...(newer(rows).asset ?? []), "N1,Lamp,L1,,"],
        });
        const mine = {
          x: again(first, filesOf("x", later(X))),
          y: again(first, filesOf("y", later(Y), { id })),
        };
        const plans = ({ outcomes, missing }: ImportPreview) => ({
          outcomes,
          missing,
        });
        for (const parts of orders([...mine.x, ...mine.y])) {
          const was = { state: await state(), left: await imported() };
          const seen = await preview(parts);
          const second = await run(parts);
          assert.deepEqual(said(second), said(seen));
          assert.ok(said(second).includes("x A2 skipped edited"));
          assert.ok(said(second).includes("y A2 refreshed"));
          const plan = await undo(second);
          assert.equal(plan.removed, 2);
          assert.equal(plan.refreshes?.restored, 7);
          assert.deepEqual(plan.refreshes?.edited, []);
          assert.deepEqual(await state(), was.state);
          assert.deepEqual(
            (await imported()).slice(0, 1),
            was.left.slice(0, 1),
          );
          assert.deepEqual(plans(await preview(parts)), plans(seen));
        }

        // Of one with a Retired lamp of Y, only Y's is left, for Y alone.
        const second = await run([...mine.x, ...mine.y]);
        await retire("y N1");
        const kept = await undo(second);
        assert.deepEqual(kept.kept, {
          retired: 1,
          linked: 0,
          invited: 0,
          cancelled: 0,
        });
        assert.equal(kept.removed, 1);
        const y = await rowsOf("y");
        const left = await state("y");
        assert.ok(left.some((r) => /^y N1 .* hidden$/.test(r)));
        const xs = await run(mine.x);
        assert.ok(said(xs).includes("x N1 new"));
        assert.deepEqual(await rowsOf("y"), y);
        const x = await rowsOf("x");
        for (const at of [first, second]) {
          const back = await run(
            again(at, filesOf("y", { asset: ["N1,Lamp II,L1,,"] }, { id })),
          );
          assert.deepEqual(said(back), ["y N1 refreshed"]);
          assert.ok(!(await state("y")).some((r) => r.endsWith("hidden")));
          await undo(back);
          assert.deepEqual(await state("y"), left);
        }
        assert.deepEqual(await rowsOf("x"), x);
      });

      it("undone with nothing of one system kept, that system can only come in as new", async () => {
        const flat = { ...X, asset: ["A1,Press,L2,,S1"] };
        const first = await run(joint(flat, Y));
        await retire("x A1");
        await undo(first);
        const was = await rowsOf("x");
        await refused(
          asFiles(again(first, filesOf("y", Y, { id }))),
          needed(
            ...(["asset", "location"] as const).map((kind) =>
              asked(
                `y-${kind}s.csv`,
                [kind],
                offers(kind, [first, "x", same]),
                {
                  ...(same && { suggested: 0 }),
                },
              ),
            ),
          ),
        );
        assert.equal(
          (await run(filesOf("y", Y, { id, ...NEW }))).counts.new,
          4,
        );
        assert.deepEqual(await rowsOf("x"), was);
      });
    });
  }

  /** A system's records when nothing else ever came in at its site. */
  async function stateAlone(...steps: Part[][]) {
    const here = site;
    site = await newSite();
    let last: ImportReport | undefined;
    for (const parts of steps)
      last = await run(last ? again(last, parts) : parts);
    const end = await state();
    site = here;
    return end;
  }

  describe("files, sheets and pages", () => {
    const sentBy: Record<Way, (parts: readonly Part[]) => Promise<Sent[]>> = {
      files: async (parts) => asFiles(parts),
      sheets: asSheets,
      "split sheets": async (parts) => asSplit(parts),
    };
    for (const way of ["files", "sheets", "split sheets"] as const)
      it(`three systems with the same headings, numbers and rows stay three, in ${way}`, async () => {
        const parts = (rows: Rows, choiceOf: (s: string) => Choice) =>
          ["x", "y", "z"].flatMap((s) => filesOf(s, rows, choiceOf(s)));
        for (const turned of [false, true]) {
          site = await newSite();
          const send = parts(TWIN, newOf);
          const first = await runSent(
            await sentBy[way](turned ? send.reverse() : send),
          );
          assert.equal(first.counts.new, 12);
          const heads = (await sourcesOf(first.id)).map((s) => s.first_system);
          assert.deepEqual(
            [...new Set(heads)].sort(),
            ["x", "y", "z"].map((s) =>
              way === "split sheets"
                ? `${s}-all.csv`
                : sentAs(`${s}-assets`, way),
            ),
          );
          const was = [await rowsOf("x"), await rowsOf("z")];
          const y = again(first, filesOf("y", newer(TWIN)), way);
          assert.equal(
            (await runSent(await sentBy[way](y))).counts.refreshed,
            4,
          );
          assert.deepEqual([await rowsOf("x"), await rowsOf("z")], was);
          const all = again(
            first,
            parts(newer(TWIN), () => ({})),
            way,
          );
          const seen = await previewSent(
            await sentBy[way](turned ? all.reverse() : all),
          );
          assert.deepEqual(
            [seen.counts.refreshed, seen.counts.no_change, seen.missing],
            [8, 4, []],
          );
        }
      });

    it("pages of one system are one export beside another system's", async () => {
      const pages = (choice: Choice, last: string) => [
        ...filesOf(
          "x",
          { location: ["L1,Kiln Hall,"], asset: ["A1,Press,L1,,"] },
          { ...choice, page: 1 },
        ),
        ...filesOf(
          "x",
          { location: ["L1,Kiln Hall,", "L2,Bay,L1"], asset: [last] },
          { ...choice, page: 2 },
        ),
      ];
      const y = filesOf(
        "y",
        { ...X, location: ["L1,Kiln Hall,", "L2,Bay,L1"] },
        newOf("y"),
      );
      for (const files of orders([
        ...pages(newOf("x"), "A1,Press,L1,,"),
        ...y,
      ])) {
        const seen = await preview(files);
        assert.equal(seen.counts.new, 7);
        const [hall] = seen.outcomes;
        assert.deepEqual(
          hall?.origins?.map((o) => o.source),
          ["x-locations-1.csv", "x-locations-2.csv"],
        );
      }
      // Rows of one system that differ are both errors. The other's isn't.
      for (const files of orders([...pages(newOf("x"), "A1,Ram,L1,,"), ...y])) {
        const seen = await preview(files);
        assert.deepEqual(
          said(seen).filter((o) => o.includes("A1")),
          ["x A1 error rows_differ", "y A1 new"],
        );
      }
      const first = await run([...pages(newOf("x"), "A2,Ram,L1,,"), ...y]);
      const was = await rowsOf("y");
      const [page] = filesOf("x", { location: ["L2,Bay II,L1"] });
      assert.ok(page);
      const later = await run([
        {
          ...page,
          choice: { continues: first.id, continues_file: "x-locations-2.csv" },
        },
      ]);
      assert.deepEqual(said(later), ["x L2 refreshed"]);
      assert.deepEqual(await missing(later), ["x L1"]);
      assert.deepEqual(await rowsOf("y"), was);
    });

    it("one system's buildings and areas name each other, and a number of the other list is an error", async () => {
      const list = (name: string, id: string, rows: string[], choice: Choice) =>
        filesOf("x", { location: rows }, { id, ...choice }).map((p) => ({
          ...p,
          name: `x-${name}`,
        }));
      const parts = [
        ...list(
          "buildings",
          "Building No",
          ["1,Main,", "2,Annex,"],
          newOf("x"),
        ),
        ...list(
          "areas",
          "Area No",
          ["11,Paint shop,1", "12,Store,Annex"],
          newOf("x"),
        ),
        ...filesOf(
          "y",
          { location: ["1,Main,", "11,Paint shop,1"] },
          newOf("y"),
        ),
      ];
      const first = await run(parts);
      assert.equal(first.counts.new, 6);
      const was = await rowsOf("y");
      for (const said of ["x-areas.csv", "x-buildings.csv"]) {
        const at = { continues: first.id, continues_file: said };
        const files =
          said === "x-areas.csv"
            ? list("areas", "Area No", ["1,Main,", "13,Lab,2"], at)
            : list(
                "buildings",
                "Building No",
                ["11,Paint shop,", "3,Shed,12"],
                at,
              );
        const seen = await run(files);
        assert.deepEqual(
          seen.outcomes.map((o) => [o.result, o.reason?.code, o.parent]),
          [
            ["error", "source_unconfirmed", null],
            ["new", undefined, said === "x-areas.csv" ? "Annex" : "Store"],
          ],
        );
      }
      assert.deepEqual(await rowsOf("y"), was);
    });

    it("a third system comes in beside one that continues, once it has a key", async () => {
      const first = await run([
        ...filesOf("x", X, newOf("x")),
        ...filesOf("y", Y, newOf("y")),
      ]);
      const x = again(first, filesOf("x", newer(X)));
      const was = await rowsOf("y");
      const z = (choice: Choice) => filesOf("z", X, choice);
      for (const choice of [{}, NEW])
        for (const files of orders([...x, ...z(choice)]))
          await refused(
            asFiles(files),
            needed(
              ...(["asset", "location"] as const).map((kind) =>
                asked(
                  `z-${kind}s.csv`,
                  [kind],
                  offers(kind, [first, "x", true], [first, "y", true]),
                  { group: true },
                ),
              ),
            ),
          );
      const digests = new Set<string>();
      for (const files of orders([...x, ...z(newOf("z"))]))
        digests.add((await preview(files)).digest);
      const report = await run([...z(newOf("z")), ...x]);
      assert.deepEqual([report.counts.refreshed, report.counts.new], [4, 4]);
      assert.deepEqual(await rowsOf("y"), was);
      assert.deepEqual(
        (await state("z")).map((r) => r.replaceAll(/\bz /g, "x ")),
        await stateAlone(filesOf("x", X)),
      );
      // The new system goes by this import from now on, the other by its first.
      assert.deepEqual(
        (await sourcesOf(report.id)).map((s) => [
          s.name,
          s.first_import,
          s.first_system,
          s.first_file,
        ]),
        [
          ["z-locations.csv", null, "z-assets.csv", "z-locations.csv"],
          ["z-assets.csv", null, "z-assets.csv", "z-assets.csv"],
          ["x-locations.csv", first.id, "x-assets.csv", "x-locations.csv"],
          ["x-assets.csv", first.id, "x-assets.csv", "x-assets.csv"],
        ],
      );
    });

    it("renaming the keys alone changes nothing, and joining two files under one does", async () => {
      const parts = (x: string, y: string) =>
        asFiles([
          ...filesOf("x", X, newOf(x)),
          ...filesOf(
            "y",
            { asset: ["B1,Fan,L1,,"], location: ["L1,Kiln Hall,"] },
            newOf(y),
          ),
        ]);
      const { digest } = await previewSent(parts("1", "2"));
      assert.equal(
        (await previewSent(parts("press shop", "1"))).digest,
        digest,
      );
      const one = await previewSent(parts("1", "1"));
      assert.notEqual(one.digest, digest);
      assert.deepEqual(
        [one.counts.new, one.read_as?.map((r) => r.files.length)],
        [5, [4, 4, 4, 4]],
      );
      const { status, body } = await confirm(parts("a", "b"), digest);
      assert.equal(status, 201, JSON.stringify(body));
    });
  });

  describe("a system that gets another kind later", () => {
    const HALLS = { location: X.location };
    const MACHINES = { asset: X.asset };
    for (const [first, then, how] of [
      [HALLS, MACHINES, "places first, then assets"],
      [MACHINES, HALLS, "assets first, then places"],
    ] as const)
      it(`${how}: each means its own`, async () => {
        if (first === MACHINES) {
          // No place yet: they name one by its Hum code.
          const made = await call("POST", `/sites/${site}/locations`, {
            name: "Yard",
          });
          assert.equal(made.status, 201);
        }
        const start =
          first === MACHINES
            ? { asset: X.asset?.map((r) => r.replace(",L2,", ",Yard,")) }
            : first;
        const joint = await run([
          ...filesOf("x", start, newOf("x")),
          ...filesOf("y", start, newOf("y")),
        ]);
        const [had, gets] =
          first === HALLS ? ["location", "asset"] : ["asset", "location"];
        const at = (s: string) => ({
          continues: joint.id,
          continues_file: `${s}-${had}s.csv`,
        });
        await refused(
          asFiles(filesOf("y", then)),
          needed(
            asked(
              `y-${gets}s.csv`,
              [gets as Kind],
              ["x", "y"].map((s) =>
                from(
                  joint,
                  `${s}-${had}s.csv`,
                  [`${s}-${had}s.csv`],
                  [had as Kind],
                  false,
                ),
              ),
            ),
          ),
        );
        const later = await run([
          ...filesOf("y", then, at("y")),
          ...filesOf("x", then, at("x")),
        ]);
        assert.equal(later.counts.new, 4);
        const moved = {
          asset: X.asset?.map((r) => r.replace(/,(L2|Yard),/, ",L1,")),
        };
        await run(
          again(
            first === HALLS ? later : joint,
            ["x", "y"].flatMap((s) => filesOf(s, moved)),
          ),
        );
        assert.deepEqual(await state(), [
          "x A1 | Press | under - | at x L1 | S1",
          "x A2 | Guard | under x A1 | at x L1 | S2",
          "y A1 | Press | under - | at y L1 | S1",
          "y A2 | Guard | under y A1 | at y L1 | S2",
          "x L1 | Kiln Hall | under -",
          "x L2 | Coil Bay | under x L1",
          "y L1 | Kiln Hall | under -",
          "y L2 | Coil Bay | under y L1",
        ]);
        // Its next file needs only the file of its own kind.
        const { read_as } = await preview(again(later, filesOf("y", then)));
        assert.deepEqual(read_as?.[0]?.files, [
          `y-${had}s.csv`,
          `y-${gets}s.csv`,
        ]);
      });
  });

  describe("what an answer has to say", () => {
    it("contradictions are 400", async () => {
      const first = await run([
        ...filesOf("x", X, newOf("x")),
        ...filesOf("y", Y, newOf("y")),
      ]);
      const id = first.id;
      const here = site;
      site = await newSite();
      const elsewhere = (await run(filesOf("x", X))).id;
      site = here;
      for (const choice of [
        { system: "x" },
        { continues: id, system: "x" },
        { continues: id, continues_file: "x-assets.csv", system: "x" },
        { continues: null, continues_file: "x-assets.csv" },
        { continues: null, continues_file: null },
        { continues_file: "x-assets.csv" },
        { continues_file: null },
        { continues: null, system: "" },
        { continues: null, system: " " },
        { continues: null, system: "x".repeat(301) },
        { continues: null, system: 1 },
        { continues: null, system: null },
        { continues: id, continues_file: "" },
        { continues: id, continues_file: 1 },
        { continues: "x-assets.csv" },
        { continues: null, confirmed_id_column: 0 },
        { continues: null, system: "x", confirmed_id_column: 0 },
        { continues: randomUUID() },
        { continues: elsewhere },
        { continues: elsewhere, continues_file: "x-assets.csv" },
      ])
        await refused(
          asFiles(filesOf("x", { asset: X.asset }, choice as Choice)),
          { error: "bad_request" },
          400,
        );
    });

    it("every file that has no answer, or one that doesn't work, is asked at once, by name", async () => {
      const joint = await run([
        ...filesOf("x", X, newOf("x")),
        ...filesOf("y", Y, { id: "Tag", ...newOf("y") }),
      ]);
      const gone = await run(filesOf("w", { location: ["W1,Shed,"] }, NEW));
      await undo(gone);
      const [none, unknown, several, undone, fine, fresh] = [
        filesOf("a", { asset: X.asset }),
        filesOf(
          "b",
          { location: X.location },
          { continues: joint.id, continues_file: "z-locations.csv" },
        ),
        filesOf("c", { asset: X.asset }, { continues: joint.id }),
        filesOf("d", { location: X.location }, { continues: gone.id }),
        again(joint, filesOf("x", { asset: X.asset })),
        filesOf("e", { location: ["E1,Shed,"] }, NEW),
      ].map(([part]) => part as Part);
      const parts = [none, unknown, several, undone, fine, fresh] as Part[];
      const offered = (kind: Kind) =>
        offers(kind, [joint, "x", true], [joint, "y", false]);
      const ask = (name: string, kind: Kind) =>
        asked(`${name}-${kind}s.csv`, [kind], offered(kind), {
          group: true,
          suggested: 0,
        });
      const error = needed(
        ask("a", "asset"),
        ask("b", "location"),
        ask("c", "asset"),
        ask("d", "location"),
        {
          ...ask("e", "location"),
          suggested: null,
          could_be: offered("location"),
        },
      );
      // E's one place reads like X's too: only its columns count.
      const last = error.files.at(-1);
      if (last)
        last.suggested = { import: numbered(joint), file: "x-locations.csv" };
      for (const files of orders(parts)) await refused(asFiles(files), error);
    });

    it("once one new file has a key, every new file needs one", async () => {
      const parts = [
        ...filesOf("x", { asset: ["A1,Fan,Yard,,"] }, newOf("x")),
        ...filesOf("y", { location: ["Y1,Yard,"] }),
      ];
      for (const files of orders(parts))
        await refused(
          asFiles(files),
          needed(asked("y-locations.csv", ["location"], [], { group: true })),
        );
      const one = parts.map((p) => ({ ...p, choice: newOf("x") }));
      assert.equal((await preview(one)).counts.new, 2);
    });

    it("a first import of one file for each kind needs no answer, and one of nothing Hum has no key", async () => {
      const first = await run(filesOf("x", X));
      assert.deepEqual(
        (await sourcesOf(first.id)).map((s) => [
          s.first_import,
          s.first_system,
          "continues" in s,
        ]),
        [
          [null, null, false],
          [null, null, false],
        ],
      );
      // Its system can be named by no file, by null or by either file.
      for (const continues_file of [undefined, null, ...named("x")]) {
        const seen = await preview(
          filesOf("x", X, {
            continues: first.id,
            ...(continues_file !== undefined && { continues_file }),
          }),
        );
        assert.deepEqual(
          [seen.counts.no_change, seen.read_as?.map((r) => r.files)],
          [4, [named("x"), named("x")]],
        );
      }
    });

    it("the one-file request works on a first import, and is asked after that", async () => {
      const csv = "ID,Name\nL1,Dock";
      const one = {
        file_name: "docks.csv",
        file: Buffer.from(csv).toString("base64"),
        mapping: { kind: "location", columns: [null, "name"], identify: 0 },
      };
      const seen = await see(one);
      assert.equal(seen.status, 200);
      const id = randomUUID();
      const { digest } = parseImportPreview(seen.body);
      const made = await call("POST", imports(), { ...one, id, digest });
      assert.equal(made.status, 201);
      const first = parseImportReport(made.body);
      const { status, body } = await see(one);
      assert.deepEqual(
        [status, body],
        [
          409,
          needed(
            asked(
              "docks.csv",
              ["location"],
              [from(first, "docks.csv", ["docks.csv"], ["location"], true)],
              { suggested: 0 },
            ),
          ),
        ],
      );
    });

    it("any import of a system names it, by the file it came in as there", async () => {
      const joint = await run([
        ...filesOf("x", X, newOf("x")),
        ...filesOf("y", Y, newOf("y")),
      ]);
      const renamed = again(joint, filesOf("y", newer(Y))).map((p) => ({
        ...p,
        name: p.name.replace("y-", "y-july-"),
      }));
      const later = await run(renamed);
      const seen = await preview(
        filesOf("y", Y).map((p) => ({
          ...p,
          choice: {
            continues: later.id,
            continues_file: `y-july-${p.kind}s.csv`,
          },
        })),
      );
      assert.equal(seen.counts.refreshed, 4);
      assert.deepEqual(
        seen.read_as?.map((r) => [r.source, r.kinds, r.continues, r.files]),
        (["asset", "location"] as const).map((kind) => [
          `y-${kind}s.csv`,
          [kind],
          { import: numbered(later), file: `y-july-${kind}s.csv` },
          [...named("y"), "y-july-assets.csv", "y-july-locations.csv"],
        ]),
      );
      // Its system is the only one that import had, so naming the file is enough or not needed.
      assert.equal(
        (await preview(filesOf("y", Y, { continues: later.id }))).digest.length,
        64,
      );
    });
  });

  describe("under a new ID heading, after both came in together", () => {
    const LATER: Record<"x" | "y", Rows> = {
      x: {
        location: ["L1,Kiln Hall,", "N1,Annex,L1"],
        asset: ["A1,Press II,L2,,S1", "N1,Lamp,N1,,"],
      },
      y: {
        location: ["L1,Tank Farm,", "N1,Yard,L1"],
        asset: ["A1,Mixer II,L1,,S9", "N1,Light,N1,,"],
      },
    };
    const start = () =>
      run([...filesOf("x", X, newOf("x")), ...filesOf("y", Y, newOf("y"))]);
    const renamed = (
      first: ImportReport,
      system: "x" | "y",
      confirmed = true,
    ) =>
      again(
        first,
        filesOf(system, LATER[system], {
          id: `${system} no`,
          ...(confirmed && { confirmed_id_column: 0 }),
        }),
      );

    it("each system's new numbers come in once its own column is confirmed", async () => {
      const first = await start();
      for (const system of ["x", "y"] as const) {
        const where = { source: `${system}-locations.csv`, kind: "location" };
        await refused(asFiles(renamed(first, system, false)), {
          error: "identifier_unconfirmed",
          batch: 1,
          heading: "ID",
          value: "N1",
          ...where,
        });
      }
      const others = await rowsOf("x");
      const y = await run(renamed(first, "y"));
      assert.deepEqual(said(y), [
        "y L1 no_change",
        "y N1 new",
        "y A1 refreshed",
        "y N1 new",
      ]);
      assert.deepEqual(await rowsOf("x"), others);
      // It is the heading of Y's list now, and not of X's.
      const heading = (system: "x" | "y") =>
        again(
          first,
          filesOf(
            system,
            { location: ["N2,Shed,", "L1,Hall,"] },
            { id: "y no" },
          ),
        );
      assert.deepEqual(said(await preview(heading("y"))), [
        "y N2 new",
        "y L1 refreshed",
      ]);
      await refused(asFiles(heading("x")), {
        error: "identifier_unconfirmed",
        batch: 1,
        heading: "ID",
        value: "N2",
        source: "x-locations.csv",
        kind: "location",
      });
      const both = await run([...renamed(first, "x"), ...renamed(first, "y")]);
      assert.deepEqual(
        [both.counts.new, both.counts.refreshed, both.counts.no_change],
        [2, 1, 5],
      );
      assert.deepEqual(
        (await state("x")).filter((r) => r.includes("N1")),
        ["x N1 | Lamp | under - | at x N1 | -", "x N1 | Annex | under x L1"],
      );
    });

    it("answers nothing but the new heading", async () => {
      const first = await run([
        ...filesOf("x", X, newOf("x")),
        ...filesOf("y", { location: ["Hall,,"] }, { ...newOf("y"), id: "Ref" }),
      ]);
      const at = { source: "x-locations.csv", kind: "location" };
      const sending = (csv: string, choice: Choice = {}): Sent[] =>
        asFiles(
          again(first, [
            {
              name: "x-locations",
              kind: "location",
              csv,
              choice: { confirmed_id_column: 0, ...choice },
            },
          ]),
        );
      await refused(sending("Tag,Title\nT1,Kiln Hall"), {
        error: "no_shared_ids",
        batch: 1,
        ...at,
      });
      await refused(sending("Tag,Title,ID\nL1,Kiln Hall,7"), {
        error: "identified_by_other_column",
        batch: 1,
        column: 2,
        ...at,
      });
    });

    describe("between the preview and the import", () => {
      const ready = async () => {
        const first = await start();
        const parts = [...renamed(first, "y"), ...renamed(first, "x")];
        const files = asFiles(parts);
        const { digest } = await previewSent(files);
        return { first, parts, files, digest };
      };
      const change = (
        files: readonly Sent[],
        to: (source: Sent["sources"][number]) => Values,
      ): Sent[] =>
        files.map((f, i) =>
          i > 0
            ? f
            : { ...f, sources: f.sources.map((s) => ({ ...s, ...to(s) })) },
        );
      const stale: Record<
        string,
        (at: Awaited<ReturnType<typeof ready>>) => [Sent[], unknown]
      > = {
        "another system": ({ files }) => [
          change(files, () => ({ continues_file: "x-locations.csv" })),
          "preview_changed",
        ],
        "a new system": ({ files }) => [
          change(files, () => ({
            continues: null,
            continues_file: undefined,
            confirmed_id_column: undefined,
            system: "new",
          })),
          "preview_changed",
        ],
        "no answer": ({ files }) => [
          change(files, () => ({
            continues: undefined,
            continues_file: undefined,
            confirmed_id_column: undefined,
          })),
          "sources_needed",
        ],
        "no confirmation": ({ files }) => [
          change(files, () => ({ confirmed_id_column: undefined })),
          "identifier_unconfirmed",
        ],
        "another ID column": ({ files }) => [
          change(files, () => ({
            mappings: [
              { kind: "location", identify: 1, columns: [null, null, "name"] },
            ],
          })),
          "identified_by_other_column",
        ],
        "another mapping": ({ files }) => [
          change(files, () => ({
            mappings: [
              { kind: "location", identify: 0, columns: [null, "name", null] },
            ],
          })),
          "preview_changed",
        ],
        "another header row": ({ files }) => [
          change(files, () => ({ header_row: 2 })),
          "no_shared_ids",
        ],
        "other bytes": ({ files, parts }) => [
          files.map((f, i) =>
            i > 0
              ? f
              : {
                  ...f,
                  file: Buffer.from(`${parts[0]?.csv}\nN9,Nook,`).toString(
                    "base64",
                  ),
                },
          ),
          "preview_changed",
        ],
      };
      for (const [what, changed] of Object.entries(stale))
        it(`${what}: the confirmed preview doesn't hold, and nothing is written`, async () => {
          const at = await ready();
          const was = await database();
          const [files, error] = changed(at);
          const { status, body } = await confirm(files, at.digest);
          assert.deepEqual(
            [status, body.error],
            [409, error],
            JSON.stringify(body).slice(0, 400),
          );
          assert.deepEqual(await database(), was);
        });

      it("the import they continue undone: each file is asked again", async () => {
        const { first, files, digest } = await ready();
        await undo(first);
        const was = await database();
        const { status, body } = await confirm(files, digest);
        assert.deepEqual(
          [status, body],
          [
            409,
            needed(
              ...["x-assets", "x-locations", "y-assets", "y-locations"].map(
                (name) =>
                  asked(
                    `${name}.csv`,
                    [name.endsWith("assets") ? "asset" : "location"],
                    [],
                    { group: true },
                  ),
              ),
            ),
          ],
        );
        assert.deepEqual(await database(), was);
      });

      it("an edit in Hum: a new preview says so, and the edit stays", async () => {
        const { files, digest } = await ready();
        await edit("asset", "y A1", "Mixer by hand");
        const was = await database();
        const { status, body } = await confirm(files, digest);
        assert.deepEqual([status, body.error], [409, "preview_changed"]);
        assert.deepEqual(await database(), was);
        const next = parseImportPreview(body.preview);
        assert.ok(said(next).includes("y A1 skipped edited"));
        assert.equal((await confirm(files, next.digest)).status, 201);
        assert.equal(
          (await recordOf("asset", "y A1")).row.name,
          "Mixer by hand",
        );
      });

      it("a failure half-way leaves every table as it was, and trying again writes it once", async () => {
        const { files, digest } = await ready();
        const was = await database();
        await h.pool.query(`CREATE FUNCTION fail_late() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RAISE EXCEPTION 'out of disk'; END $$`);
        await h.pool.query(`CREATE TRIGGER fail_late BEFORE INSERT ON asset
          FOR EACH ROW WHEN (NEW.name = 'Lamp') EXECUTE FUNCTION fail_late()`);
        const log = console.error;
        console.error = () => {};
        try {
          const sent = await confirm(files, digest).catch(() => null);
          assert.equal(sent?.status ?? 500, 500);
        } finally {
          console.error = log;
          await h.pool.query("DROP TRIGGER fail_late ON asset");
          await h.pool.query("DROP FUNCTION fail_late()");
        }
        assert.deepEqual(await database(), was);
        const id = randomUUID();
        const sent = await Promise.all([
          confirm(files, digest, id),
          confirm(files, digest, id),
        ]);
        const after = await database();
        sent.push(await confirm(files, digest, id));
        for (const { body } of sent) assert.deepEqual(body, sent[0]?.body);
        assert.deepEqual(await database(), after);
        assert.equal(
          await count(
            h.pool,
            "SELECT count(*) AS n FROM import_batch WHERE site_id = $1",
            [site],
          ),
          2,
        );
      });
    });
  });

  describe("imports from before Hum asked", () => {
    /** What each earlier version of Hum kept with an import's files. */
    const FORMATS = {
      "main's": {
        drop: ["first_import", "first_file", "links_by_number"],
        continues: false,
      },
      "869694319 to d53012722": {
        drop: ["first_import", "first_file", "links_by_number"],
        continues: true,
      },
      "7bc3e603a's": {
        drop: ["first_file", "links_by_number"],
        continues: true,
      },
      "27b921f4d's": { drop: [], continues: true },
    };
    type Format = keyof typeof FORMATS;
    async function madeBy(format: Format, { id }: ImportReport) {
      const { drop, continues } = FORMATS[format];
      await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
      await h.pool.query(
        `UPDATE import_batch SET
           sources = (SELECT jsonb_agg(s - $2::text[]) FROM jsonb_array_elements(sources) s),
           continues = CASE WHEN $3 THEN continues END
         WHERE id = $1`,
        [
          id,
          ["first_system", "continues", "continues_file", "system", ...drop],
          continues,
        ],
      );
      await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
    }
    /** Numbers of their own, beside a row that read the same in both. */
    const FIRST = {
      x: {
        location: ["H1,Main hall,", "L1,Kiln Hall,"],
        asset: ["P1,Pump,H1,,", "A1,Press,L1,,S1"],
      },
      y: {
        location: ["H1,Main hall,", "K1,Tank Farm,"],
        asset: ["P1,Pump,H1,,", "B1,Mixer,K1,,S9"],
      },
    };
    /** The request for one file, which keeps no list of files. */
    async function runOne({ location = [] }: Rows): Promise<ImportReport> {
      const one = {
        file_name: "x-locations.csv",
        file: Buffer.from([HEADS.location, ...location].join("\n")).toString(
          "base64",
        ),
        mapping: {
          kind: "location",
          columns: [null, "name", "parent"],
          identify: 0,
        },
      };
      const { digest } = parseImportPreview((await see(one)).body);
      const id = randomUUID();
      const { body } = await call("POST", imports(), { ...one, id, digest });
      await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
      await h.pool.query(
        "UPDATE import_batch SET continues = NULL WHERE id = $1",
        [id],
      );
      await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
      return parseImportReport(body);
    }
    const start = async (format: Format, id = "ID") => {
      const one = newOf("one");
      const first = await run([
        ...filesOf("x", FIRST.x, one),
        ...filesOf("y", FIRST.y, { id, ...one }),
      ]);
      await madeBy(format, first);
      return { first, was: await storedText(first.id) };
    };

    it("explicit ID confirmation context covers all of a legacy import only by explicit null", async () => {
      const { first } = await start("main's");
      const files = asFiles(
        filesOf(
          "x",
          { location: ["N9,Orchard,"] },
          { continues: first.id, continues_file: null, id: "Plot" },
        ),
      );
      const source = files[0]?.sources[0];
      assert.ok(source);
      const { body } = await see({ files });
      assert.equal(body.error, "identifier_unconfirmed");
      assert.ok(typeof body.context === "string");
      source.confirmed_id_column = 0;
      source.id_context = { location: body.context };
      const seen = await previewSent(files);
      assert.equal(seen.counts.new, 1);
      assert.deepEqual(seen.read_as?.[0]?.continues, {
        import: numbered(first),
        file: null,
      });
      source.continues_file = undefined;
      assert.equal((await see({ files })).body.error, "bad_request");
    });

    for (const format of Object.keys(FORMATS) as Format[]) {
      it(`${format} with several files of a kind: each is offered, and all as one`, async () => {
        for (const id of Object.values(HEADINGS)) {
          site = await newSite();
          const { first, was } = await start(format, id);
          const files = [
            "x-assets.csv",
            "x-locations.csv",
            "y-assets.csv",
            "y-locations.csv",
          ];
          const same = id === "ID";
          const could_be = (kind: Kind) => [
            ...files.map((file) => {
              const its = file.includes("asset") ? "asset" : "location";
              return from(
                first,
                file,
                [file],
                [its],
                its === kind && (same || file.startsWith("y")),
              );
            }),
            from(first, null, files, ["location", "asset"], true),
          ];
          await refused(
            asFiles(filesOf("y", FIRST.y, { id })),
            needed(
              ...(["asset", "location"] as const).map((kind) =>
                asked(`y-${kind}s.csv`, [kind], could_be(kind)),
              ),
            ),
          );
          assert.deepEqual(await storedText(first.id), was);
        }
      });

      it(`${format}: a file said to be apart has only what its own rows made`, async () => {
        const { first, was } = await start(format);
        const others = (await records()).filter((r) => !r.key.includes("y"));
        const hall = await codeOf("location", "x+y H1");
        const farm = await codeOf("location", "y K1");
        const kiln = await codeOf("location", "x L1");
        const mine = again(
          first,
          filesOf("y", {
            location: [
              "H1,Main hall II,",
              "K1,Tank Farm,",
              "L1,Kiln Hall,",
              "K2,Gate,K1",
            ],
            asset: [
              `P1,Pump II,${hall},,`,
              `B1,Mixer,${farm},,S9`,
              `A1,Press,${farm},,`,
              `B2,Tap,${farm},B1,`,
            ],
          }),
        );
        const report = await run(mine);
        assert.deepEqual(said(report), [
          "y H1 refreshed",
          "y K1 no_change",
          "y L1 error source_unconfirmed",
          "y K2 new",
          "y P1 refreshed",
          "y B1 no_change",
          "y A1 error source_unconfirmed",
          "y B2 new",
        ]);
        assert.deepEqual(report.missing, []);
        assert.deepEqual(
          (await records()).filter((r) => !r.key.includes("y")),
          others,
        );
        assert.deepEqual(await storedText(first.id), was);
        assert.deepEqual(
          (await sourcesOf(report.id)).map((s) => [
            s.first_import,
            s.first_system,
          ]),
          [
            [first.id, "y-locations.csv"],
            [first.id, "y-assets.csv"],
          ],
        );
        // Said once to be apart, it is never all one again.
        const [halls] = filesOf(
          "x",
          { location: FIRST.x.location },
          {
            continues: first.id,
            continues_file: null,
          },
        );
        const seen = await see({ files: asFiles([halls as Part]) });
        const { files } = seen.body as ReturnType<typeof needed>;
        assert.deepEqual(
          [seen.status, files[0]?.could_be.map((o) => o.file).sort()],
          [
            409,
            [
              "x-assets.csv",
              "x-locations.csv",
              "y-assets.csv",
              "y-locations.csv",
            ],
          ],
        );
        const x = await preview(
          again(
            first,
            filesOf("x", {
              location: FIRST.x.location,
              asset: [`P1,Pump,${hall},,`, `A1,Press,${kiln},,S1`],
            }),
          ),
        );
        assert.deepEqual(said(x), [
          "x H1 refreshed",
          "x L1 no_change",
          "x P1 refreshed",
          "x A1 no_change",
        ]);
        // Which places go with which machines nobody said, so only a Hum code
        // names one, also for a row that didn't change.
        const alone = again(
          report,
          filesOf("y", {
            asset: [
              "B1,Mixer,K1,,S9",
              "B3,Fan,Tank Farm,,",
              "B4,Fan,K2,,",
              `B5,Fan,${await codeOf("location", "y K2")},,`,
            ],
          }),
        );
        const places = again(
          report,
          filesOf("y", { location: ["K1,Tank Farm,", "K2,Gate,K1"] }),
        );
        for (const files of orders([...alone, ...places]).concat([alone]))
          assert.deepEqual(
            (await preview(files)).outcomes
              .filter((o) => o.kind === "asset")
              .map((o) => o.reason ?? o.location),
            [
              ...(
                [
                  ["K1", farm],
                  ["Tank Farm", farm],
                  ["K2", await codeOf("location", "y K2")],
                ] as const
              ).map(([value, code]) => ({
                code: "ambiguous",
                field: "location",
                value,
                matches: [{ by: "code", value: code }],
              })),
              "Gate",
            ],
          );
      });

      it(`${format}: said to be one system, every file has all it made`, async () => {
        const { first, was } = await start(format);
        const all = { continues: first.id, continues_file: null };
        const mine = filesOf(
          "y",
          {
            location: ["L1,Kiln Hall II,", "K2,Gate,L1"],
            asset: ["A1,Press II,K1,,S1"],
          },
          all,
        );
        const report = await run(mine);
        assert.deepEqual(said(report), [
          "y L1 refreshed",
          "y K2 new",
          "y A1 refreshed",
        ]);
        assert.deepEqual(report.missing.map((m) => m.source_id).sort(), [
          "B1",
          "H1",
          "K1",
          "P1",
        ]);
        assert.deepEqual(await storedText(first.id), was);
        assert.deepEqual(
          (await sourcesOf(report.id)).map((s) => [
            s.first_import,
            s.first_system,
            s.first_file,
          ]),
          [
            [first.id, null, null],
            [first.id, null, null],
          ],
        );
        // It is one system now, whichever file is named.
        const later = await preview(
          again(first, filesOf("x", { asset: ["B1,Mixer II,K1,,"] })),
        );
        assert.deepEqual(said(later), ["x B1 refreshed"]);
      });
    }

    it("files said to be apart still mean the import's only file of places", async () => {
      const one = newOf("one");
      const first = await run([
        ...filesOf("x", FIRST.x, one),
        ...filesOf("y", { asset: ["B1,Mixer,H1,,S9"] }, one),
      ]);
      await madeBy("main's", first);
      const y = again(
        first,
        filesOf("y", { asset: ["B1,Mixer,L1,,S9", "B2,Tap,Main hall,,"] }),
      );
      const x = again(first, filesOf("x", { location: FIRST.x.location }));
      for (const files of [y, ...orders([...y, ...x])])
        assert.deepEqual(
          (await preview(files)).outcomes
            .filter((o) => o.kind === "asset")
            .map((o) => [o.result, o.location]),
          [
            ["refreshed", "Kiln Hall"],
            ["new", "Main hall"],
          ],
        );
    });

    it("places that came in beside assets are not another import's assets' places, also once said to be apart", async () => {
      const one = newOf("one");
      const first = await run([
        ...filesOf("x", FIRST.x, one),
        ...filesOf("y", { asset: ["B1,Mixer,H1,,S9"] }, one),
      ]);
      const kiln = await codeOf("location", "x L1");
      const hall = await codeOf("location", "x H1");
      const saws = await run(
        filesOf("z", { asset: [`Z1,Saw,${kiln},,`] }, NEW),
      );
      for (const batch of [first, saws]) await madeBy("7bc3e603a's", batch);
      const mine = (asset: string[]) =>
        filesOf("z", { asset }, { continues: saws.id });
      const refused = ["Z1,Saw II,L1,,", "Z2,Saw,Main hall,,"];
      const rows = [...refused, `Z3,Saw,${kiln},,`];
      const theirs = again(
        first,
        filesOf("y", { asset: ["B1,Mixer II,,,S9"] }),
      );
      const places = async (parts: readonly Part[]) =>
        (await preview(parts)).outcomes
          .filter((o) => o.source_id?.startsWith("Z"))
          .map((o) => o.reason ?? o.location);
      const nobodys = (value: string, code: string) => ({
        code: "ambiguous",
        field: "location",
        value,
        matches: [{ by: "code", value: code }],
      });
      const expected = [
        nobodys("L1", kiln),
        nobodys("Main hall", hall),
        "Kiln Hall",
      ];
      for (const parts of [mine(rows), ...orders([...mine(rows), ...theirs])])
        assert.deepEqual(await places(parts), expected);
      const was = await state("z");
      await run([...mine(rows), ...theirs]);
      assert.deepEqual(await state("z"), [
        ...was,
        ...was.map((r) => r.replace("Z1", "Z3")),
      ]);
      // From then on it is so for the assets alone, and writes nothing.
      assert.deepEqual(await places(mine(rows)), expected);
      const all = await database();
      const files = asFiles(mine(refused));
      const { digest } = await previewSent(files);
      const sent = await confirm(files, digest);
      assert.equal(sent.body.error, "nothing_new");
      assert.deepEqual(await database(), all);
    });

    it("places that came in as several files are one source for later assets, until someone says they are apart", async () => {
      const one = newOf("one");
      const first = await run([
        ...filesOf("x", { location: FIRST.x.location }, one),
        ...filesOf("y", { location: FIRST.y.location }, one),
      ]);
      const farm = await codeOf("location", "y K1");
      const assets = await run(
        filesOf("z", { asset: [`Z1,Saw,${farm},,`] }, NEW),
      );
      for (const batch of [first, assets]) await madeBy("main's", batch);
      const saws = again(
        assets,
        filesOf("z", { asset: ["Z1,Saw,K1,,", "Z2,Saw,L1,,"] }),
      );
      const places = async (more: readonly Part[]) => {
        const ends = [];
        for (const files of orders([...saws, ...more]))
          ends.push(
            (await preview(files)).outcomes
              .filter((o) => o.kind === "asset")
              .map((o) => (o.reason ? o.reason.code : o.location)),
          );
        assert.deepEqual(ends[0], ends[1]);
        return ends[0];
      };
      const halls = filesOf("x", { location: ["L1,Kiln Hall II,"] });
      const whole = halls.map((p) => ({
        ...p,
        choice: { continues: first.id, continues_file: null },
      }));
      const apart = again(first, halls);
      assert.deepEqual(await places([]), ["Tank Farm", "Kiln Hall"]);
      assert.deepEqual(await places(whole), ["Tank Farm", "Kiln Hall"]);
      assert.deepEqual(await places(apart), ["ambiguous", "ambiguous"]);
      await run(apart);
      assert.deepEqual(await places([]), ["ambiguous", "ambiguous"]);
    });

    describe("one request that says both that its files are one system and that they are apart", () => {
      const LATER = {
        x: { location: ["L1,Kiln Hall II,"], asset: ["A1,Press II,,,S1"] },
        y: { location: ["K1,Tank Farm II,"], asset: ["B1,Mixer II,,,S9"] },
      };
      const files = [
        "x-assets.csv",
        "x-locations.csv",
        "y-assets.csv",
        "y-locations.csv",
      ];
      const question = (first: ImportReport, name: string, group: boolean) => {
        const kind = name.includes("asset") ? "asset" : "location";
        return asked(
          name,
          [kind],
          [
            ...files.map((file) => {
              const its = file.includes("asset") ? "asset" : "location";
              return from(first, file, [file], [its], its === kind);
            }),
            from(first, null, files, ["location", "asset"], true),
          ],
          { group },
        );
      };
      const all = ({ id }: ImportReport) => ({
        continues: id,
        continues_file: null,
      });
      const only = (parts: readonly Part[], name: string) =>
        parts.filter((p) => p.name === name);
      const partsOf = (
        first: ImportReport,
      ): Record<"apart" | "one", Part[]> => {
        const given = [...filesOf("x", LATER.x), ...filesOf("y", LATER.y)];
        const apart = again(first, given);
        const one = given.map((p) => ({ ...p, choice: all(first) }));
        return { apart, one };
      };

      for (const [what, sayOne, sayApart] of [
        ["one kind", ["x-locations"], ["y-locations"]],
        ["two kinds", ["x-locations"], ["y-assets"]],
        ["the other two kinds", ["y-assets"], ["y-locations"]],
        [
          "every file",
          ["x-locations", "x-assets"],
          ["y-locations", "y-assets"],
        ],
      ] as const)
        it(`in ${what}: each file that said either is asked again, and nothing is written`, async () => {
          const { first } = await start("main's");
          const { apart, one } = partsOf(first);
          const parts = [
            ...sayOne.flatMap((name) => only(one, name)),
            ...sayApart.flatMap((name) => only(apart, name)),
          ];
          const names = parts.map((p) => `${p.name}.csv`).sort();
          const two = new Set(parts.map((p) => p.kind)).size < parts.length;
          for (const sent of orders(parts))
            await refused(
              asFiles(sent),
              needed(...names.map((name) => question(first, name, two))),
            );
          // A file of another system said nothing about it.
          const other = filesOf("z", { asset: ["Z1,Saw,,,"] }, newOf("z"));
          await refused(
            asFiles([...parts, ...other]),
            needed(...names.map((name) => question(first, name, true))),
          );
        });

      it("files that agree still come in, and settle it", async () => {
        for (const how of ["apart", "one"] as const) {
          site = await newSite();
          const { first, was } = await start("main's");
          const parts = partsOf(first);
          for (const sent of orders(parts[how]))
            assert.equal((await preview(sent)).counts.refreshed, 4);
          await run(parts[how]);
          assert.deepEqual(await storedText(first.id), was);
          assert.deepEqual(
            (await state()).filter((r) => r.includes(" II ")).length,
            4,
          );
        }
      });

      it("previews that say each, confirmed one after the other or at once: only one is written", async () => {
        for (const how of ["one, then apart", "apart, then one", "at once"]) {
          site = await newSite();
          const { first } = await start("main's");
          const { apart, one } = partsOf(first);
          const sent = [
            asFiles(only(one, "x-locations")),
            asFiles(only(apart, "y-locations")),
          ];
          const ready = [];
          for (const upload of sent)
            ready.push({ upload, digest: (await previewSent(upload)).digest });
          if (how === "apart, then one") ready.reverse();
          const total = () =>
            count(
              h.pool,
              "SELECT count(*) AS n FROM import_batch WHERE site_id = $1",
              [site],
            );
          const answers = [];
          if (how === "at once")
            answers.push(
              ...(await Promise.all(
                ready.map(({ upload, digest }) => confirm(upload, digest)),
              )),
            );
          else {
            const [a, b] = ready;
            assert.ok(a && b);
            answers.push(await confirm(a.upload, a.digest));
            const was = await database();
            answers.push(await confirm(b.upload, b.digest));
            assert.deepEqual(await database(), was);
          }
          assert.deepEqual(
            answers.map((r) => r.status).sort(),
            [201, 409],
            how,
          );
          const no = answers.find((r) => r.status === 409)?.body.error;
          assert.ok(
            no === "sources_needed" || no === "preview_changed",
            String(no),
          );
          if (how === "one, then apart") assert.equal(no, "preview_changed");
          if (how === "apart, then one") assert.equal(no, "sources_needed");
          assert.equal(await total(), 2);
        }
      });
    });

    for (const format of Object.keys(FORMATS) as Format[])
      describe(`${format}, once the import that answered is undone (#1506)`, () => {
        const given = {
          x: { location: ["L1,Kiln Hall II,"], asset: ["A1,Press II,,,S1"] },
          y: { location: ["K1,Tank Farm II,"], asset: ["B1,Mixer II,,,S9"] },
        };
        /** The same files, said to be apart, or one system. */
        const saying = (
          first: ImportReport,
          how: "apart" | "one",
          { x, y }: Record<"x" | "y", Rows> = given,
        ): Part[] => {
          const parts = [...filesOf("x", x), ...filesOf("y", y)];
          return how === "apart"
            ? again(first, parts)
            : parts.map((p) => ({
                ...p,
                choice: { continues: first.id, continues_file: null },
              }));
        };
        const other = { apart: "one", one: "apart" } as const;
        /** What Hum asks of files that say nothing. */
        const question = async () => {
          const { status, body } = await see({
            files: asFiles([
              ...filesOf("x", given.x),
              ...filesOf("y", given.y),
            ]),
          });
          assert.equal(status, 409);
          return body as ReturnType<typeof needed>;
        };
        /** Whether each system Hum offers has files of X and of Y, or of one only. */
        const offered = async () => [
          ...new Set(
            (await question()).files.flatMap((q) =>
              q.could_be.map((o) =>
                [...new Set(o.files.map(systemIn))].sort().join("+"),
              ),
            ),
          ),
        ];
        /** What the files would do, or that Hum asks. */
        const plan = async (parts: readonly Part[]) => {
          const { status, body } = await see({ files: asFiles(parts) });
          if (status !== 200) return body.error;
          const { outcomes, missing } = parseImportPreview(body);
          return { outcomes, missing };
        };
        const firstsOf = async (id: string) =>
          (await sourcesOf(id)).map((s) => [s.first_import, s.first_system]);

        for (const how of ["apart", "one"] as const) {
          it(`with nothing kept, that they are ${how} is taken back, and either can be said again`, async () => {
            const { first } = await start(format);
            const was = {
              state: await state(),
              asked: await question(),
              apart: await plan(saying(first, "apart")),
              one: await plan(saying(first, "one")),
            };
            for (const turned of [false, true]) {
              const parts = saying(first, how);
              const later = await run(turned ? parts.toReversed() : parts);
              assert.equal(later.counts.refreshed, 4);
              assert.notDeepEqual(await question(), was.asked);
              const theirs = await plan(saying(first, other[how]));
              assert.notDeepEqual(theirs, was[other[how]]);
              const history = await imported();
              const read = later.read_as;
              assert.ok(read);

              const done = await undo(later);
              assert.deepEqual(
                [done.removed, done.kept, done.refreshes?.restored],
                [0, { retired: 0, linked: 0, invited: 0, cancelled: 0 }, 4],
              );
              assert.deepEqual(await state(), was.state);
              assert.deepEqual(await imported(), history);
              // Its own report still says what its files were read as.
              const report = await call("GET", `${imports()}/${later.id}`);
              assert.deepEqual(parseImportReport(report.body).read_as, read);

              assert.deepEqual(await question(), was.asked);
              for (const say of ["apart", "one"] as const)
                assert.deepEqual(await plan(saying(first, say)), was[say], say);
              // Nothing of it is left to continue.
              const { error, files } = was.asked;
              await refused(
                asFiles(
                  again(later, [
                    ...filesOf("x", given.x),
                    ...filesOf("y", given.y),
                  ]),
                ),
                { error, files },
              );
            }
            const now = await run(saying(first, other[how]));
            assert.deepEqual(
              (await firstsOf(now.id)).sort(),
              (other[how] === "one"
                ? [null, null, null, null]
                : [
                    "x-assets.csv",
                    "x-locations.csv",
                    "y-assets.csv",
                    "y-locations.csv",
                  ]
              ).map((head) => [first.id, head]),
            );
          });

          it(`with something kept, that they are ${how} still counts, also after what it left came back and went`, async () => {
            const { first } = await start(format);
            const hall = await codeOf("location", "x+y H1");
            const parts = saying(first, how, {
              x: given.x,
              y: { ...given.y, asset: [...given.y.asset, `B2,Tap,${hall},,`] },
            });
            const later = await run(parts);
            const check = async () => {
              // Said apart, all as one isn't offered or taken; said one, only that is.
              assert.deepEqual(
                (await offered()).sort(),
                how === "apart" ? ["x", "y"] : ["x+y"],
              );
              if (how === "apart")
                assert.equal(
                  await plan(saying(first, "one")),
                  "sources_needed",
                );
              else
                assert.deepEqual(
                  await plan(saying(first, "apart")),
                  await plan(saying(first, "one")),
                );
            };
            await check();
            await edit("asset", "y B2", "Tap by hand");
            await retire("y B2");
            const history = await imported();
            const done = await undo(later);
            assert.deepEqual(
              [done.removed, done.kept, done.refreshes?.restored],
              [0, { retired: 1, linked: 0, invited: 0, cancelled: 0 }, 4],
            );
            assert.deepEqual(await imported(), history);
            const left = {
              state: await state(),
              asked: await question(),
              edits: await edits(),
            };
            assert.ok(
              left.state.includes(
                "y B2 | Tap by hand | under - | at x+y H1 | - | hidden",
              ),
            );
            await check();

            // Its number is in the system it came in under, by either import.
            const tap = filesOf("y", { asset: [`B2,Tap II,${hall},,`] });
            const sayTap = (batch: ImportReport) =>
              how === "apart"
                ? again(batch, tap)
                : tap.map((p) => ({
                    ...p,
                    choice: { continues: batch.id, continues_file: null },
                  }));
            for (const batch of [first, later]) {
              const back = await run(sayTap(batch));
              assert.deepEqual(said(back), ["y B2 refreshed"]);
              assert.deepEqual(await firstsOf(back.id), [
                [first.id, how === "apart" ? "y-assets.csv" : null],
              ]);
              assert.ok(
                (await state()).includes(
                  "y B2 | Tap II | under - | at x+y H1 | -",
                ),
              );
              assert.deepEqual(await edits(), []);
              await undo(back);
              assert.deepEqual(await state(), left.state);
              assert.deepEqual(await edits(), left.edits);
              assert.deepEqual(await question(), left.asked);
              await check();
            }
            // The other machines' file still doesn't have it.
            if (how === "apart") {
              const theirs = await preview(
                again(first, filesOf("x", { asset: [`B2,Tap II,${hall},,`] })),
              );
              assert.deepEqual(said(theirs), ["x B2 new"]);
            }
          });
        }

        it("an edited record its undo left alone doesn't keep the answer", async () => {
          const { first } = await start(format);
          const asked = await question();
          const later = await run(saying(first, "apart"));
          await edit("asset", "y B1", "Mixer by hand");
          const done = await undo(later);
          assert.deepEqual(
            done.refreshes?.edited.map((r) => r.name),
            ["Mixer by hand"],
          );
          assert.deepEqual(await question(), asked);
          assert.deepEqual(said(await preview(saying(first, "one"))), [
            "x L1 refreshed",
            "y K1 refreshed",
            "x A1 refreshed",
            "y B1 skipped edited",
          ]);
        });

        it("a row nobody could confirm has no record, and its undo leaves the other file's alone", async () => {
          const { first } = await start(format);
          const others = (await records()).filter((r) =>
            r.key.startsWith("x "),
          );
          const later = await run(
            again(
              first,
              filesOf("y", {
                location: ["K1,Tank Farm II,", "L1,Kiln Hall,"],
                asset: ["B1,Mixer II,,,S9", "A1,Press,,,S1"],
              }),
            ),
          );
          const unsure = () =>
            h.pool
              .query(
                `SELECT source_id, result, reason ->> 'code' AS code, record_id
                 FROM import_batch_row WHERE batch_id = $1 AND result = 'error' ORDER BY 1`,
                [later.id],
              )
              .then(({ rows }) => rows);
          const rows = ["A1", "L1"].map((source_id) => ({
            source_id,
            result: "error",
            code: "source_unconfirmed",
            record_id: null,
          }));
          assert.deepEqual(await unsure(), rows);
          const done = await undo(later);
          assert.deepEqual([done.removed, done.refreshes?.restored], [0, 2]);
          assert.deepEqual(await unsure(), rows);
          assert.deepEqual(
            (await records()).filter((r) => r.key.startsWith("x ")),
            others,
          );
        });
      });

    for (const format of [
      "the one-file request's",
      ...(Object.keys(FORMATS) as Format[]),
    ])
      it(`${format} with one file of a kind is one system, and is never rewritten`, async () => {
        const rows = { location: X.location };
        const first =
          format in FORMATS
            ? await run(filesOf("x", rows))
            : await runOne(rows);
        if (format in FORMATS) await madeBy(format as Format, first);
        const was = await storedText(first.id);
        const could_be = [
          from(
            first,
            "x-locations.csv",
            ["x-locations.csv"],
            ["location"],
            true,
          ),
        ];
        await refused(
          asFiles(filesOf("y", rows)),
          needed(
            asked("y-locations.csv", ["location"], could_be, { suggested: 0 }),
          ),
        );
        const y = await run(filesOf("y", rows, NEW));
        assert.equal(y.counts.new, 2);
        for (const continues_file of [undefined, null, "x-locations.csv"])
          assert.equal(
            (
              await preview(
                filesOf("x", rows, {
                  continues: first.id,
                  ...(continues_file !== undefined && { continues_file }),
                }),
              )
            ).counts.no_change,
            2,
          );
        await run([
          ...again(first, filesOf("x", newer(rows))),
          ...filesOf(
            "x",
            { asset: ["A1,Press,L1,,"] },
            { continues: first.id },
          ),
        ]);
        assert.deepEqual(
          (await state()).filter((r) => /Press|Hall/.test(r)),
          [
            "x A1 | Press | under - | at x L1 | -",
            "x L1 | Kiln Hall II | under -",
            "y L1 | Kiln Hall | under -",
          ],
        );
        assert.deepEqual(await storedText(first.id), was);
      });
  });

  it("whatever the systems, pages, headings and order, each has the records it has alone on its own site", async () => {
    const seen = new Map<string, number>();
    for (let seed = 1; seed <= 14; seed++) {
      const random = randomFrom(seed);
      const pick = <T>(of: readonly T[]) =>
        of[Math.floor(random() * of.length)] as T;
      const some = <T>(of: readonly T[]) => of.filter(() => random() < 0.7);
      const systems = pick([
        ["x", "y"],
        ["x", "y", "z"],
      ]);
      const rows = (): Rows => ({
        location: [
          `L1,${pick(["Hall", "Hall II"])},`,
          ...some(["L2", "L3"]).map(
            (n) => `${n},${pick(["Bay", "Pit"])},${pick(["", "L1"])}`,
          ),
        ],
        asset: [
          `A1,${pick(["Pump", "Fan"])},L1,,`,
          ...some(["A2", "A3", "A4"]).map(
            (n) =>
              `${n},${pick(["Pump", "Fan", ""])},L1,${pick(["", "A1"])},${pick(["", "S1"])}`,
          ),
        ],
      });
      const headings = new Map(systems.map((s) => [s, pick(["ID", "Tag"])]));
      const steps = Array.from({ length: 3 }, () =>
        systems.map((s) => ({ s, rows: rows(), pages: random() < 0.4 })),
      );
      const partsOf = ({
        s,
        rows: its,
        pages,
      }: (typeof steps)[number][number]) => {
        const id = headings.get(s) ?? "ID";
        return pages
          ? [
              ...filesOf(s, its, { id }),
              ...filesOf(s, { asset: its.asset?.slice(0, 1) }, { id, page: 2 }),
            ]
          : filesOf(s, its, { id });
      };
      /** Each step's systems in one import, or one after the other. */
      const go = async (only: string | null) => {
        site = await newSite();
        const last = new Map<string, Choice>();
        const told: string[] = [];
        for (const step of steps) {
          const its = step.filter(({ s }) => only === null || s === only);
          const parts = its.flatMap((one) =>
            partsOf(one).map((p) => ({
              ...p,
              choice: last.get(`${one.s}-${p.kind}`) ?? newOf(one.s),
            })),
          );
          const sent = asFiles(random() < 0.5 ? parts.reverse() : parts);
          const plan = await previewSent(sent);
          const { status, body } = await confirm(sent, plan.digest);
          if (body.error !== "nothing_new") {
            assert.equal(status, 201, JSON.stringify(body));
            for (const p of parts)
              if (!/-\d$/.test(p.name))
                last.set(`${systemIn(p.name)}-${p.kind}`, {
                  continues: String(body.id),
                  continues_file: `${p.name}.csv`,
                });
          }
          for (const { result } of plan.outcomes)
            seen.set(result, (seen.get(result) ?? 0) + 1);
          told.push(...said(plan).sort());
        }
        return { told: told.sort(), state: await state() };
      };
      const together = await go(null);
      const alone = [];
      for (const s of systems) alone.push(await go(s));
      const all = {
        told: alone.flatMap((a) => a.told).sort(),
        state: alone.flatMap((a) => a.state).sort(),
      };
      assert.deepEqual(
        { ...together, state: together.state.sort() },
        all,
        `seed ${seed}`,
      );
    }
    for (const what of ["new", "refreshed", "no_change", "error"])
      assert.ok((seen.get(what) ?? 0) > 10, `${what}: ${seen.get(what)}`);
  });
});
