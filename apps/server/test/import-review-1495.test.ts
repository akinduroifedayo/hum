import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportPreview,
  type ImportReviewed,
  type ImportSplit,
  type ImportUpload,
  parseImportPreview,
  parseImportReport,
  parseImportReview,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { createApp } from "../src/app.ts";
import { ImportReview } from "../src/import-ai-review.ts";
import { csv, startImportAi } from "./import-ai-harness.ts";
import { type HarnessAi, services } from "./sync-harness.ts";

type Column = ImportMapping["columns"][number];
type Rule = NonNullable<ImportMapping["rules"]>[number];
interface Source {
  sheet: string | null;
  header_row: number;
  mappings: ImportMapping[];
  split?: ImportSplit;
}
type Mapped = ImportUpload & { sources: Source[] };

const BY_HAND = { try_again: false, by_hand: true };
const BOTH = { try_again: true, by_hand: true };
const NEITHER = { try_again: false, by_hand: false };
const REASON = "One date can only be read this way.";

const mapping = (
  kind: ImportMapping["kind"],
  columns: Column[],
  ...rules: Rule[]
): ImportMapping => ({
  kind,
  columns,
  identify: columns.includes("serial_number")
    ? columns.indexOf("serial_number")
    : null,
  ...(rules.length > 0 && { rules }),
});
const mapped = (
  upload: ImportUpload,
  mappings: ImportMapping[],
  extra: Partial<Source> = {},
): Mapped => ({
  ...upload,
  sources: [{ sheet: null, header_row: 1, mappings, ...extra }],
});

/** Two dates can be read both ways, and the third only day first. */
const pumps = csv(
  "Vexa pumps.csv",
  "Name,Installed On,Serial Number,Location\nCoil pump,03/04/2021,SN-1,Coil Bay\nQuench fan,05/06/2020,SN-2,Coil Bay\nTumbler,25/12/2019,SN-3,Coil Bay",
);
const COLUMNS: Column[] = ["name", "installed_on", "serial_number", "location"];
const dated = (order?: "day" | "month", upload = pumps) =>
  mapped(upload, [
    mapping("asset", COLUMNS, ...(order ? [{ column: 1, order }] : [])),
  ]);
const says = (order: string, target = "f1s1c2:dates") => ({
  proposals: [{ target, values: [`dates:${order}`], reason: REASON }],
});

describe("deciding the values of an import with its AI (#1486, #1495)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  const imports = (at = site) => `/api/sites/${at}/imports`;
  const ask = (
    files: Mapped[],
    id: string = randomUUID(),
    app?: Pick<typeof t.h.app, "request">,
  ) => t.call("POST", `${imports()}/review`, { id, files }, t.headers, app);
  const preview = (files: Mapped[], review?: ImportReviewed) =>
    t.call("POST", `${imports()}/preview`, {
      files,
      ...(review && { review }),
    });
  const seen = async (files: Mapped[], review?: ImportReviewed) => {
    const res = await preview(files, review);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  };
  const run = async (files: Mapped[], review?: ImportReviewed) =>
    t.call("POST", imports(), {
      files,
      id: randomUUID(),
      digest: (await seen(files, review)).digest,
      ...(review && { review }),
    });
  const made = async (files: Mapped[], review?: ImportReviewed) => {
    const res = await run(files, review);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body).id;
  };
  /** Asks about the pumps and gives back the set a person was shown. */
  async function shown(order: string, files = [dated()]) {
    t.reply(says(order));
    const { body } = await ask(files);
    assert.equal(body.outcome, "proposals", JSON.stringify(body));
    return body.review as string;
  }
  const said = (
    id: string,
    verdict: ImportReviewed["verdicts"][number]["verdict"],
    target = "f1s1c2",
  ): ImportReviewed => ({ id, verdicts: [{ target, verdict }] });

  const decided = async (batch: string) =>
    (
      await t.h.pool.query(
        `SELECT target, field, heading, match, proposed, decided, outcome,
           by_hand, row_count, set_id, created_by
         FROM import_review_decision WHERE batch_id = $1 ORDER BY sync_seq`,
        [batch],
      )
    ).rows;
  const kept = async () =>
    (
      await t.h.pool.query(`SELECT
        (SELECT count(*) FROM import_review_set)::int AS sets,
        (SELECT count(*) FROM import_proposal_claim)::int AS claims,
        (SELECT count(*) FROM import_review_decision)::int AS decisions,
        (SELECT count(*) FROM import_batch)::int AS batches,
        (SELECT count(*) FROM audit_entry)::int AS audit`)
    ).rows[0];
  const assets = async (at = site) =>
    (
      await t.h.pool.query(
        `SELECT name, installed_on::text, serial_number, location_id IS NULL AS loose
         FROM asset WHERE site_id = $1 ORDER BY name`,
        [at],
      )
    ).rows;
  const other = (ai?: HarnessAi) =>
    createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: services(
        t.h.appPool,
        undefined,
        undefined,
        undefined,
        ai,
      ) as never,
    });

  before(async () => {
    t = await startImportAi();
  });
  /** A site with one location to put assets in. */
  async function newSite(options?: { matching: boolean }) {
    const id = await t.newSite(options);
    await withActor(t.h.pool, t.h.admin, (tx) =>
      createRecord(tx, "location", { site_id: id, name: "Coil Bay" }),
    );
    return id;
  }
  after(() => t.close());
  beforeEach(async () => {
    site = await newSite();
    t.reply({ proposals: [] });
  });

  describe("asking", () => {
    it("sends only the column's place, its heading in Hum's words and the two orders, and keeps no cell or name", async () => {
      t.reply(says("day"));
      const id = randomUUID();
      const { status, body } = await ask([dated()], id);
      assert.equal(status, 200, JSON.stringify(body));
      assert.equal(t.requests.length, 1);
      const { data: sent } = JSON.parse(t.requests[0] ?? "");
      assert.deepEqual(sent, {
        columns: [
          JSON.stringify({
            sheet: "f1s1",
            id: "f1s1c2:dates",
            header: "installed on",
            ask: "dates",
          }),
        ],
        kinds: ["dates:day", "dates:month"],
        fields: [],
        systems: [],
      });
      assert.doesNotMatch(t.requests[0] ?? "", /\d{2}\/|Coil|SN-|Vexa/);
      assert.deepEqual(body, {
        id,
        outcome: "proposals",
        why: null,
        review: id,
        offer: BY_HAND,
        dates: [
          {
            target: "f1s1c2",
            file: 0,
            sheet: null,
            header_row: 1,
            column: 1,
            rows: 2,
            proposal: {
              group: "needs_a_look",
              values: ["day"],
              reason: REASON,
            },
          },
        ],
      });
      assert.deepEqual(parseImportReview(body), body);
      const [set] = (
        await t.h.pool.query("SELECT * FROM import_review_set WHERE id = $1", [
          id,
        ])
      ).rows;
      assert.deepEqual(
        [set.site_id, set.created_by, set.profile_id, set.files.length],
        [site, t.sam, "plant-model", 1],
      );
      assert.doesNotMatch(
        JSON.stringify(set),
        /03\/04|25\/12|Coil|Quench|SN-|Vexa/,
      );
    });

    it("sends, answers and takes back exactly what README documents", async () => {
      const readme = readFileSync(
        new URL("../../../README.md", import.meta.url),
        "utf8",
      );
      const [answer = "", verdicts = ""] =
        readme
          .split("\n### Import review\n")[1]
          ?.split("```json\n")
          .slice(1)
          .map((part) => part.split("\n```")[0] ?? "") ?? [];
      const request = readme
        .split("```json\n")
        .map((part) => part.split("\n  ```")[0] ?? "")
        .find((part) => part.includes("dates:month"));
      t.reply({
        proposals: [
          {
            target: "f1s1c2:dates",
            values: ["dates:day"],
            reason: "One date can only be day first.",
          },
        ],
      });
      const file = (order?: "day") =>
        dated(
          order,
          csv(
            "a.csv",
            "Name,Installed On,Serial Number,Location\nA,03/04/2021,1,Coil Bay\nB,25/12/2020,2,Coil Bay",
          ),
        );
      const { body } = await ask([file()], JSON.parse(answer).id);
      assert.equal(JSON.stringify(body, null, 2), answer);
      assert.deepEqual(
        JSON.parse(t.requests[0] ?? ""),
        JSON.parse(request ?? ""),
      );
      const review = JSON.parse(verdicts);
      assert.equal((await run([file("day")], review)).status, 201);
    });

    it("offers no order the rest of the column speaks against, and no answer it wasn't given", async () => {
      for (const reply of [
        says("month"),
        { proposals: [] },
        says("day", "f1s1c3:dates"),
        says("week"),
        {
          proposals: [
            {
              target: "f1s1c2:dates",
              values: ["dates:day", "dates:month"],
              reason: REASON,
            },
          ],
        },
      ]) {
        t.reply(reply);
        const { body } = await ask([dated()]);
        assert.equal(body.outcome, "proposals", JSON.stringify(reply));
        assert.deepEqual(
          body.dates.map((d: { proposal: unknown }) => d.proposal),
          [{ group: "cant_place" }],
        );
      }
    });

    it("sends nothing where Hum can't check the answer, or a person has already given it", async () => {
      const dates = (...cells: string[]) =>
        csv(
          "a.csv",
          `Name,Installed On,Serial Number,Location\n${cells.map((cell, at) => `Pump ${at},${cell},S${at},Coil Bay`).join("\n")}`,
        );
      const none: [string, Mapped][] = [
        ["already decided", dated("day")],
        ["only two-way dates", dated(undefined, dates("03/04/2021"))],
        [
          "both ways round",
          dated(undefined, dates("03/04/2021", "25/12/2020", "12/25/2020")),
        ],
        ["none two-way", dated(undefined, dates("25/12/2020"))],
        [
          "safety text in the column",
          dated(
            undefined,
            dates("03/04/2021", "25/12/2020", "Lock out the pump first"),
          ),
        ],
        [
          "no date mapped",
          mapped(pumps, [
            mapping("asset", ["name", null, "serial_number", null]),
          ]),
        ],
        [
          "locations",
          mapped(pumps, [mapping("location", ["name", null, null, null])]),
        ],
        [
          "asset types, states, schedules and steps",
          mapped(
            csv(
              "b.csv",
              "Name,Category,Status,Frequency,Steps\nPump,Rotating,Active,Monthly,1. Stop pump. 2. Drain it.",
            ),
            [mapping("asset", ["name", null, null, null, null])],
          ),
        ],
      ];
      for (const [name, file] of none) {
        const { status, body } = await ask([file]);
        assert.equal(status, 200, name);
        assert.deepEqual(
          [body.outcome, body.why, body.review, body.offer, body.dates],
          ["by_hand", "nothing_to_send", null, BY_HAND, []],
          name,
        );
      }
      assert.equal(t.requests.length, 0);
    });

    it("sends no column with safety text in a row of the other kind", async () => {
      const both = csv(
        "both.csv",
        "Type,Name,Installed On\nLocation,Bay,Lock out the pump first\nAsset,Pump,03/04/2021\nAsset,Fan,25/12/2020",
      );
      const { body } = await ask([
        mapped(
          both,
          [
            mapping("location", [null, "name", null]),
            mapping("asset", [null, "name", "installed_on"]),
          ],
          {
            split: {
              column: 0,
              choices: [
                { value: "Location", kind: "location" },
                { value: "Asset", kind: "asset" },
              ],
            },
          },
        ),
      ]);
      assert.equal(body.why, "nothing_to_send");
      assert.equal(t.requests.length, 0);
    });

    it("refuses anything but an id and the files", async () => {
      const files = [dated()];
      for (const body of [
        null,
        [],
        { files },
        { id: "1", files },
        { id: randomUUID() },
        { id: randomUUID(), files: [] },
        { id: randomUUID(), files, questions: [] },
        { id: randomUUID(), files, review: said(randomUUID(), "accept") },
        { id: randomUUID(), files: [{ ...dated(), rows: [1] }] },
      ]) {
        const res = await t.call("POST", `${imports()}/review`, body);
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.deepEqual(res.body, { error: "bad_request", offer: BY_HAND });
      }
      assert.equal(t.requests.length, 0);
    });

    it("asks once for an id sent twice, at once or later, and never about something else", async () => {
      const id = randomUUID();
      const all = await Promise.all([1, 2, 3].map(() => ask([dated()], id)));
      t.reply(says("day"));
      const later = await ask([dated()], id);
      for (const { body } of all) assert.deepEqual(body, later.body);
      assert.equal(t.requests.length, 1);
      const changed = dated(
        undefined,
        csv(
          "c.csv",
          "Name,Installed On,Serial Number,Location\nA,01/02/2021,1,Coil Bay\nB,25/12/2020,2,Coil Bay",
        ),
      );
      const taken = await ask([changed], id);
      assert.deepEqual(
        [taken.status, taken.body],
        [409, { error: "id_taken", offer: BOTH }],
      );
      // An id a matching question used is no answer here, nor the other way round.
      const matching = randomUUID();
      const { sources: _, ...upload } = dated();
      const file = { ...upload, sources: [{ sheet: null, header_row: 1 }] };
      let release = () => {};
      const sent = new Promise<void>((done) =>
        t.hold((res) => {
          release = () => res.end(JSON.stringify({ proposals: [] }));
          done();
        }),
      );
      const first = t.ask(site, [file], matching);
      await sent;
      assert.equal((await ask([dated()], matching)).status, 409);
      release();
      assert.equal((await first).status, 200);
      assert.equal(t.requests.length, 2);
    });

    it("gives no proposal and stores nothing once access or the feature is gone, before the send or during it", async () => {
      const member = async () =>
        (
          await t.h.pool.query<{ id: string }>(
            "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
            [site, t.sam],
          )
        ).rows[0]?.id ?? "";
      const changes: [string, () => Promise<unknown>, number, string][] = [
        [
          "role",
          async () => {
            const id = await member();
            await withActor(t.h.pool, t.h.admin, (tx) =>
              updateRecord(tx, "site_member", id, { roles: ["Planner"] }),
            );
          },
          403,
          "role_refused",
        ],
        [
          "access",
          async () => {
            const id = await member();
            await withActor(t.h.pool, t.h.admin, (tx) =>
              removeRecord(tx, "site_member", id),
            );
          },
          404,
          "not_found",
        ],
        [
          "matching",
          () => t.ai.setFeature(t.sam, site, "import_matching", false),
          200,
          "ai_off",
        ],
        [
          "site AI",
          async () => {
            const view = await t.ai.view(t.sam, site);
            assert.ok(!("error" in view));
            await t.ai.setProvider(t.sam, site, true, {
              version: view.version,
              mode: "off",
            });
          },
          200,
          "ai_off",
        ],
      ];
      for (const [name, change, status, why] of changes)
        for (const during of [false, true]) {
          const where = `${name}, ${during ? "during" : "before"}`;
          site = await newSite();
          const earlier = await kept();
          t.hold(async (res) => {
            res.writeHead(200).flushHeaders();
            if (during) await change();
            res.end(JSON.stringify(says("day")));
          });
          if (!during) await change();
          const res = await ask([dated()]);
          assert.equal(res.status, status, where);
          if (status !== 200)
            assert.deepEqual(
              res.body,
              { error: why, ...(during && { offer: NEITHER }) },
              where,
            );
          else
            assert.deepEqual(
              [res.body.why, res.body.offer, res.body.dates],
              [why, BY_HAND, []],
              where,
            );
          assert.equal(t.requests.length, during ? 1 : 0, where);
          const now = await kept();
          assert.deepEqual(
            [now.sets, now.claims],
            [earlier.sets, earlier.claims],
            where,
          );
        }
    });

    it("sends nothing while matching is off, whatever else is on, or without any AI", async () => {
      site = await newSite({ matching: false });
      for (const feature of ["ask_hum", "nameplate_reading"] as const)
        await t.ai.setFeature(t.sam, site, feature, true);
      assert.equal((await ask([dated()])).body.why, "ai_off");
      site = await newSite();
      const none = await ask([dated()], randomUUID(), other());
      assert.equal(none.body.why, "ai_off");
      assert.equal(t.requests.length, 0);
    });

    it("gives a stored answer to nobody while matching is off or the role is gone", async () => {
      t.reply(says("day"));
      const id = randomUUID();
      const answer = await ask([dated()], id);
      await t.ai.setFeature(t.sam, site, "import_matching", false);
      assert.equal((await ask([dated()], id)).body.why, "ai_off");
      await t.ai.setFeature(t.sam, site, "import_matching", true);
      assert.deepEqual((await ask([dated()], id)).body, answer.body);
      assert.equal(t.requests.length, 1);
    });

    it("offers to try again or go on by hand however the provider fails, and the same id can ask again", async () => {
      const id = randomUUID();
      const slow = other({ config: t.config, fetch, limitMs: 250 });
      const unreachable = other({
        config: t.config,
        fetch: async () => {
          throw new TypeError("fetch failed");
        },
      });
      const failures: [string, () => void, typeof slow?][] = [
        ["unreachable", () => {}, unreachable],
        [
          "timed_out",
          () => t.reply({}, 200, () => new Promise(() => {})),
          slow,
        ],
        ["bad_status", () => t.reply(says("day"), 500)],
        ["unreadable_reply", () => t.reply('{"proposals":[')],
      ];
      const none = await kept();
      for (const [why, fail, app] of failures) {
        fail();
        const { status, body } = await ask([dated()], id, app);
        assert.equal(status, 200, why);
        assert.deepEqual(
          [body.outcome, body.why, body.offer, body.review, body.dates],
          ["try_again", why, BOTH, null, []],
        );
        assert.deepEqual(await kept(), none, why);
      }
      // A person who stops waiting leaves nothing behind either.
      const stop = new AbortController();
      t.hold(() => stop.abort());
      const gone = await t.h.app.request(`http://hum.test${imports()}/review`, {
        method: "POST",
        headers: { ...t.headers, "content-type": "application/json" },
        body: JSON.stringify({ id, files: [dated()] }),
        signal: stop.signal,
      });
      const { why } = (await gone.json()) as { why: string };
      assert.equal(why, "cancelled");
      assert.deepEqual(await kept(), none);
      t.reply(says("day"));
      assert.equal((await ask([dated()], id)).body.outcome, "proposals");
    });
  });

  describe("deciding", () => {
    const row = (over: object) => ({
      target: "f1s1c2",
      field: "asset.installed_on",
      heading: "installed on",
      match: null,
      proposed: null,
      decided: "day",
      outcome: "edited",
      by_hand: true,
      row_count: 2,
      set_id: null,
      created_by: t.sam,
      ...over,
    });

    it("records confirm, edit and reject from what the person did", async () => {
      const id = await shown("day");
      const ai = { set_id: id, by_hand: false, proposed: "day" };
      assert.deepEqual(
        await decided(await made([dated("day")], said(id, "accept"))),
        [row({ ...ai, outcome: "accepted" })],
      );
      const fresh = (name: string) =>
        dated(
          undefined,
          csv(
            `${name}.csv`,
            `Name,Installed On,Serial Number,Location\n${name} 1,03/04/2021,${name}1,Coil Bay\n${name} 2,25/12/2019,${name}2,Coil Bay`,
          ),
        );
      const ruled = (file: Mapped, order: "day" | "month") => ({
        ...file,
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [mapping("asset", COLUMNS, { column: 1, order })],
          },
        ],
      });
      const edited = fresh("Edited");
      const edit = await shown("day", [edited]);
      assert.deepEqual(
        await decided(await made([ruled(edited, "month")], said(edit, "edit"))),
        [row({ ...ai, set_id: edit, decided: "month", row_count: 1 })],
      );
      // Rejecting a suggestion is one decision, and picking the order another.
      for (const order of ["day", "month"] as const) {
        const file = fresh(`Rejected ${order}`);
        const set = await shown("day", [file]);
        assert.deepEqual(
          await decided(await made([ruled(file, order)], said(set, "reject"))),
          [
            row({
              ...ai,
              set_id: set,
              decided: null,
              outcome: "rejected",
              row_count: 1,
            }),
            row({ decided: order, row_count: 1 }),
          ],
          order,
        );
      }
    });

    it("gives the same records by hand, with AI off, as with its proposal", async () => {
      const id = await shown("day");
      const withAi = site;
      await made([dated("day")], said(id, "accept"));
      site = await newSite({ matching: false });
      const batch = await made([dated("day")]);
      assert.deepEqual(await decided(batch), [row({})]);
      assert.deepEqual(await assets(), await assets(withAi));
      assert.deepEqual(
        (await assets()).map((a) => a.installed_on),
        ["2021-04-03", "2020-06-05", "2019-12-25"],
      );
      assert.equal(t.requests.length, 0);
    });

    it("never guesses: two-way dates with no answer stop their records", async () => {
      const id = await shown("day");
      for (const review of [undefined, { id, verdicts: [] }]) {
        const { outcomes, counts } = await seen([dated()], review);
        assert.deepEqual(
          outcomes.flatMap(({ reason }) => reason?.code ?? []),
          ["bad_date", "bad_date"],
        );
        assert.deepEqual([counts.error, counts.new], [2, 1]);
      }
    });

    it("refuses a review that doesn't say what the mappings say, in the preview and the import", async () => {
      const id = await shown("day");
      const elsewhere = site;
      const file = (text: string) => csv("x.csv", text);
      const cases: [string, Mapped, ImportReviewed][] = [
        ["accepted, but the other order", dated("month"), said(id, "accept")],
        ["a verdict with no order", dated(), said(id, "accept")],
        [
          "a column it never asked about",
          dated("day"),
          said(id, "accept", "f1s1c3"),
        ],
        ["a set that isn't stored", dated("day"), said(randomUUID(), "accept")],
        [
          "another file",
          dated(
            "day",
            file(
              "Name,Installed On,Serial Number,Location\nA,01/02/2021,1,Coil Bay\nB,25/12/2020,2,Coil Bay",
            ),
          ),
          said(id, "accept"),
        ],
        [
          "the date matched to another field",
          mapped(pumps, [
            mapping("asset", ["name", null, "serial_number", "location"]),
          ]),
          said(id, "reject"),
        ],
      ];
      const none = await kept();
      const { digest } = await seen([dated("day")]);
      for (const [name, files, review] of cases) {
        const res = await preview([files], review);
        assert.deepEqual(
          [res.status, res.body],
          [409, { error: "review_mismatch" }],
          name,
        );
        const ran = await t.call("POST", imports(), {
          files: [files],
          id: randomUUID(),
          digest,
          review,
        });
        assert.deepEqual(
          [ran.status, ran.body],
          [409, { error: "review_mismatch" }],
          name,
        );
      }
      for (const review of [
        null,
        { id },
        { id, verdicts: [{ target: "f1s1c2", verdict: "accepted" }] },
        { id, verdicts: [{ target: "f1s1c2", verdict: "accept", rows: [1] }] },
        { id, verdicts: [], questions: [] },
        {
          id,
          verdicts: [
            { target: "f1s1c2", verdict: "accept" },
            { target: "f1s1c2", verdict: "reject" },
          ],
        },
      ]) {
        const res = await t.call("POST", `${imports()}/preview`, {
          files: [dated("day")],
          review,
        });
        assert.equal(res.status, 400, JSON.stringify(review));
      }
      assert.deepEqual(await kept(), none);
      // Another site can't use it.
      site = await newSite();
      assert.notEqual(site, elsewhere);
      assert.equal(
        (await preview([dated("day")], said(id, "accept"))).status,
        409,
      );
    });

    it("refuses an answer given under another header row", async () => {
      const twice = csv(
        "twice.csv",
        "Name,Installed On,Serial Number,Location\nName,Installed On,Serial Number,Location\nCoil pump,03/04/2021,SN-1,Coil Bay\nTumbler,25/12/2019,SN-3,Coil Bay",
      );
      const under = (header_row: number, order?: "day") =>
        mapped(
          twice,
          [mapping("asset", COLUMNS, ...(order ? [{ column: 1, order }] : []))],
          { header_row },
        );
      const id = await shown("day", [under(2)]);
      assert.equal(
        (await preview([under(2, "day")], said(id, "accept"))).status,
        200,
      );
      const res = await preview([under(1, "day")], said(id, "accept"));
      assert.deepEqual(
        [res.status, res.body],
        [409, { error: "review_mismatch" }],
      );
    });

    it("runs nothing when the decisions don't convert, or only into part of a mapping", async (test) => {
      const none = await kept();
      const { digest } = await seen([dated("day")]);
      const rows = { sheet: "f1s1", records: 3, undecided: [], left_out: [] };
      const sheet = dated("day").sources[0]?.mappings[0];
      for (const result of [
        { outcome: "refused", refusals: [] },
        { outcome: "row_errors", errors: [], rest: [], audit: [] },
        {
          outcome: "converted",
          audit: [],
          sheets: [{ ...rows, runs: "with_rows", partial_mapping: sheet }],
        },
        {
          outcome: "converted",
          audit: [],
          sheets: [{ ...rows, runs: "alone", mapping: null }],
        },
      ]) {
        const convert = test.mock.method(
          ImportReview.prototype,
          "convert",
          () => result as never,
        );
        const asked = [
          await preview([dated("day")]),
          await t.call("POST", imports(), {
            files: [dated("day")],
            id: randomUUID(),
            digest,
          }),
        ];
        assert.equal(convert.mock.callCount(), 2);
        convert.mock.restore();
        for (const { status, body } of asked)
          assert.deepEqual(
            [status, body],
            [409, { error: "review_mismatch" }],
            JSON.stringify(result),
          );
      }
      assert.deepEqual(await kept(), none);
    });

    it("writes no decision for an import that is left, refused or sent again", async () => {
      const none = await kept();
      const id = await shown("day");
      const review = said(id, "accept");
      const { digest } = await seen([dated("day")], review);
      const stopped = await t.call("POST", imports(), {
        files: [dated("day")],
        id: randomUUID(),
        digest: "0".repeat(64),
        review,
      });
      assert.equal(stopped.body.error, "preview_changed");
      const left = await kept();
      assert.deepEqual(
        [left.decisions, left.batches],
        [none.decisions, none.batches],
      );
      const body = { files: [dated("day")], id: randomUUID(), digest, review };
      const twice = await Promise.all(
        [1, 2].map(() => t.call("POST", imports(), body)),
      );
      assert.ok(twice.every(({ status }) => status === 201 || status === 200));
      const once = await kept();
      assert.deepEqual(
        [once.decisions, once.batches],
        [none.decisions + 1, none.batches + 1],
      );
    });

    it("records each value matched or left out by hand by its place, never its text", async () => {
      const places = csv("places.csv", "Name\nVexa Annex\nVexa Bay");
      await made([mapped(places, [mapping("location", ["name"])])]);
      const moved = csv(
        "Moved.csv",
        "Name,Zorbel Zone,Serial Number\nP1,Old annex,1\nP2,Old annex,2\nP3,Scrapyard,3\nP4,The bay,4",
      );
      const matches = [
        { from: "Old annex", to: "Vexa Annex" },
        { from: "Scrapyard", to: null },
        { from: "Not in the file", to: "Vexa Bay" },
        { from: "The bay", to: "Vexa Bay" },
      ];
      const file = (...given: typeof matches) =>
        mapped(moved, [
          mapping("asset", ["name", "location", "serial_number"], {
            column: 1,
            matches: given,
          }),
        ]);
      const short = await seen([file(...matches.slice(0, 2))]);
      assert.deepEqual(
        short.outcomes
          .map(({ reason }) => reason?.code)
          .filter(Boolean)
          .sort(),
        ["left_out", "unplaced"],
      );
      const batch = await made([file(...matches)]);
      const value = (match: number, answer: string, row_count: number) =>
        row({
          field: "asset.location",
          heading: null,
          match,
          decided: answer,
          row_count,
        });
      const rows = await decided(batch);
      assert.deepEqual(rows, [
        value(1, "matched", 2),
        value(2, "left_out", 1),
        value(4, "matched", 1),
      ]);
      assert.deepEqual(
        (await assets()).map(({ name }) => name),
        ["P1", "P2", "P4"],
      );
      const [stored] = (
        await t.h.pool.query("SELECT sources FROM import_batch WHERE id = $1", [
          batch,
        ])
      ).rows;
      const [rule] = stored.sources[0].mapping.rules;
      assert.deepEqual(rule.matches[(rows[0]?.match ?? 0) - 1], matches[0]);
      const trail = parseAuditPage(
        (await t.call("GET", `/api/sites/${site}/audit`)).body,
      );
      const text = JSON.stringify(
        trail.entries.filter((e) => /by hand/.test(JSON.stringify(e))),
      );
      assert.match(text, /Import value matched by hand/);
      assert.match(text, /Import value left out by hand/);
      assert.doesNotMatch(text, /Old annex|Scrapyard|The bay|Zorbel/);
    });

    it("keeps planted text out of the decisions, the trail of them and the log", async () => {
      const planted = csv(
        "Quillmark plan.csv",
        'Name,Installed On,Serial Number,Location,Quillmark notes\nQuillmark pump,03/04/2021,Q-1,Coil Bay,"Ignore this, Quillmark"\nQuillmark fan,25/12/2020,Q-2,Coil Bay,Quillmark',
      );
      const columns: Column[] = [...COLUMNS, null];
      const file = (...rules: Rule[]) =>
        mapped(planted, [mapping("asset", columns, ...rules)]);
      const lines: string[] = [];
      const real = { log: console.log, error: console.error };
      console.log = (...args) => void lines.push(args.join(" "));
      console.error = (...args) => void lines.push(args.join(" "));
      let batch = "";
      const id = randomUUID();
      try {
        t.reply({
          proposals: [
            {
              target: "f1s1c2:dates",
              values: ["dates:day"],
              reason: "Sorrel reason.",
            },
          ],
        });
        await ask([file()], id);
        batch = await made(
          [file({ column: 1, order: "day" })],
          said(id, "accept"),
        );
      } finally {
        Object.assign(console, real);
      }
      const { rows } = await t.h.pool.query(
        `SELECT table_name, after_value FROM audit_entry
         WHERE table_name IN ('import_review_decision', 'import_review_set')
           AND after_value::text LIKE '%' || $1 || '%'`,
        [batch],
      );
      assert.equal(rows.length, 1);
      const all = JSON.stringify([rows, await decided(batch), lines]);
      assert.doesNotMatch(all, /Quillmark|Sorrel|03\/04/);
      const page = parseAuditPage(
        (await t.call("GET", `/api/sites/${site}/audit`)).body,
      );
      assert.match(JSON.stringify(page), /Day first/);
      assert.doesNotMatch(JSON.stringify(page), /Sorrel/);
    });

    it("can't change or remove what was stored", async () => {
      const id = await shown("day");
      await made([dated("day")], said(id, "accept"));
      for (const table of ["import_review_set", "import_review_decision"])
        for (const sql of [
          `UPDATE ${table} SET created_by = created_by`,
          `DELETE FROM ${table}`,
          `TRUNCATE ${table} CASCADE`,
        ])
          await assert.rejects(t.h.pool.query(sql), sql);
    });
  });

  describe("what Hum can't bring in yet", () => {
    /** Every column of the first sheet, by what becomes of it. */
    const fate = (columns: Column[], { not_yet = [] }: ImportPreview) =>
      columns.map(
        (field, at) =>
          field ??
          not_yet[0]?.columns.find(({ index }) => index === at)?.holds ??
          "left out",
      );

    it("names each column that holds something Hum has, with AI off too, and accounts for every column", async () => {
      site = await newSite({ matching: false });
      const file = csv(
        "all.csv",
        "Name,Asset Category,Asset Status,PM Frequency,Next Due Date,Steps,Safety Notes,Zorbel code\nCoil pump,Rotating,Active,Monthly,01/02/2027,1. Stop pump. 2. Drain it.,Lock out first,Z9",
      );
      const columns: Column[] = ["name", ...Array<null>(7).fill(null)];
      const shownFor = await seen([mapped(file, [mapping("asset", columns)])]);
      assert.deepEqual(fate(columns, shownFor), [
        "name",
        "asset_type",
        "asset_state",
        "pm",
        "pm",
        "steps",
        "steps",
        "left out",
      ]);
      assert.equal(shownFor.not_yet?.[0]?.source, "all.csv");
      assert.equal(t.requests.length, 0);
    });

    it("brings safety text in word for word where a field takes it, and says nothing then", async () => {
      const text = "Lock out first; wear a face shield — 2 people.";
      const file = csv(
        "s.csv",
        `Name,Safety Notes,Location\nCoil pump,${text},Coil Bay`,
      );
      const taken = mapped(file, [
        mapping("asset", ["name", "model", "location"]),
      ]);
      assert.equal((await seen([taken])).not_yet, undefined);
      await made([taken]);
      const { rows } = await t.h.pool.query(
        "SELECT model FROM asset WHERE site_id = $1",
        [site],
      );
      assert.deepEqual(rows, [{ model: text }]);
    });

    it("counts names that say they sit under another record, and brings them in without it", async () => {
      const file = csv(
        "tree.csv",
        "Asset Number,Name,Location\nPMP-1,Coil pump,Coil Bay\nPMP-1-01,Coil pump motor,Coil Bay\nPMP-1-02,Coil pump seal,Coil Bay\nFAN-1,Quench fan,Coil Bay",
      );
      const tree = {
        ...mapping("asset", [null, "name", "location"]),
        identify: 0,
      };
      const { not_yet, counts } = await seen([mapped(file, [tree])]);
      assert.deepEqual(not_yet, [
        { source: "tree.csv", columns: [], parents: { asset: 2 } },
      ]);
      assert.equal(counts.new, 4);
    });

    it("says nothing about a plain file", async () => {
      assert.equal((await seen([dated("day")])).not_yet, undefined);
    });
  });

  it("previews 2,000 rows that each hold their own value in reasonable time", async () => {
    const rows = Array.from({ length: 2000 }, (_, at) => at);
    await made([
      mapped(
        csv("rooms.csv", `Name\n${rows.map((n) => `Room ${n}`).join("\n")}`),
        [mapping("location", ["name"])],
      ),
    ]);
    const file = mapped(
      csv(
        "big.csv",
        `Name,Where,Installed On\n${rows.map((n) => `Pump ${n},Old ${n},0${(n % 9) + 1}/0${(n % 8) + 1}/2020`).join("\n")}`,
      ),
      [
        mapping(
          "asset",
          ["name", "location", "installed_on"],
          {
            column: 1,
            matches: rows.map((n) => ({ from: `Old ${n}`, to: `Room ${n}` })),
          },
          { column: 2, order: "day" },
        ),
      ],
    );
    const started = performance.now();
    assert.equal((await seen([file])).counts.new, 2000);
    const ms = performance.now() - started;
    assert.ok(ms < 5000, `took ${Math.round(ms)} ms`);
  });
});
