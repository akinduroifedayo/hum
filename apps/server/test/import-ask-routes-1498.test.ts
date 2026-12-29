import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type ImportAskRequest,
  type ImportFact,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  type ImportSelection,
  type ImportUpload,
  parseImportAsk,
  saidToSend,
} from "@hum/session";
import {
  csv,
  NO_DISCLOSURE,
  partFileAt,
  startImportAi,
} from "./import-ai-harness.ts";
import { PASSWORD } from "./sync-harness.ts";

// The two routes the web app's Import calls (#1498), against real PostgreSQL
// and a scripted loopback provider. Every name and step is invented.

const mapping = (
  kind: ImportMapping["kind"],
  columns: ImportMapping["columns"],
  identify: number | null = 0,
): ImportSelection => ({
  sheet: null,
  header_row: 1,
  mappings: [{ kind, columns, identify }],
});
type Held = [ImportUpload, ImportSelection];

const places: Held = [
  csv("places.csv", "ID,Name\nL1,Coil Bay\nL2,\n"),
  mapping("location", [null, "name"]),
];
const machines: Held = [
  csv(
    "machines.csv",
    "ID,Name,Location\nP1,Coil pump,Coil Bay\nP2,Quench fan,Nowhere Hall\n",
  ),
  mapping("asset", [null, "name", "location"]),
];
const people: Held = [
  csv("people.csv", "Name,Email\nVexa Quillbeam,vexa@example.invalid\n"),
  {
    ...mapping("person", ["name", "email"], null),
    people: { confirmed: true, merges: [] },
  },
];
const meters: Held = [
  csv(
    "meters.csv",
    "ID,Name,Asset,Kind,Unit\nM1,Coil strokes,P1,counter,strokes\n",
  ),
  mapping("meter", [null, "name", "asset", "meter_kind", "unit"]),
];
const pms: Held = [
  csv(
    "plans.csv",
    "ID,Title,Asset,Every,Last,Lockout steps\nW1,Coil check,P1,30,2026-12-01,Lock the drive. Check the guard.\n",
  ),
  mapping("pm", [
    null,
    "title",
    "asset",
    "interval_days",
    "last_done_on",
    "steps",
  ]),
];
/** What none of these files may put in a request. */
const WORDS =
  /Coil|Quench|Nowhere|Vexa|Quillbeam|example\.invalid|Lock the|guard|\.csv|strokes|\d/;

describe("Ask Hum's import routes (#1498)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  /** The stand-in chooses every id it is offered. */
  const choosesAll = (meanwhile?: () => Promise<unknown>) =>
    t.hold(async (res) => {
      const { data } = JSON.parse(t.requests.at(-1) ?? "");
      await meanwhile?.();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          facts: data.sources.map((text: string) => JSON.parse(text).id),
        }),
      );
    });

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    choosesAll();
  });

  const bodyOf = (files: Held[]) => ({
    files: files.map(([upload, source]) => ({ ...upload, sources: [source] })),
  });
  async function preview(files: Held[]): Promise<ImportPreview> {
    const { status, body } = await t.call(
      "POST",
      `/api/sites/${site}/imports/preview`,
      bodyOf(files),
    );
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  }
  async function run(files: Held[]): Promise<ImportReport> {
    const { digest } = await preview(files);
    const { status, body } = await t.call(
      "POST",
      `/api/sites/${site}/imports`,
      { ...bodyOf(files), id: randomUUID(), digest },
    );
    assert.equal(status, 201, JSON.stringify(body));
    return body;
  }
  /** What the page sends to ask about these files, with its preview when they have one. */
  async function requestOf(
    files: Held[],
    question: string,
    over: Partial<ImportAskRequest> = {},
  ): Promise<ImportAskRequest> {
    return {
      question,
      disclosure: await t.told(site),
      files: files.map(([upload]) => ({
        ...upload,
        sources: [{ sheet: null, header_row: 1 }],
      })),
      open: [],
      plan:
        over.plan === null
          ? null
          : {
              digest: (await preview(files)).digest,
              sources: files.map(([, source]) => [source]),
            },
      ...over,
    };
  }
  const post = (body: unknown, who?: Record<string, string>) =>
    t.call("POST", `/api/sites/${site}/imports/ask`, body, who);
  const summarise = async (id: string, body?: unknown) =>
    t.call(
      "POST",
      `/api/sites/${site}/imports/${id}/summary`,
      body ?? { disclosure: await t.told(site) },
    );
  const facts = (body: unknown) => {
    const read = parseImportAsk(body);
    assert.ok(read.outcome === "answered", JSON.stringify(read));
    return read.facts.map(({ id, count }) => `${id} ${count}`);
  };

  for (const job of ["ask", "summary"]) {
    it(`keeps the fresh web session when a late ${job} reply arrives`, async () => {
      const request = await requestOf([places], "What is new?");
      const summary = job === "summary";
      const path = summary ? `${(await run([places])).id}/summary` : "ask";
      // One origin, one root-path session cookie, applied in response order.
      let cookie = "";
      async function visit(path: string, body?: unknown) {
        const res = await t.h.app.request(`https://hum.test${path}`, {
          method: body === undefined ? "GET" : "POST",
          headers: {
            "content-type": "application/json",
            ...(cookie && { cookie }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        for (const header of res.headers.getSetCookie()) {
          if (header.startsWith("hum_session="))
            cookie = header.includes("Max-Age=0")
              ? ""
              : (header.split(";")[0] ?? "");
        }
        return res;
      }
      const device = randomUUID();
      const signIn = () =>
        visit("/api/auth/sign-in", {
          client: "web",
          device_id: device,
          email: "sam.sample@example.test",
          password: PASSWORD,
        });
      const send = () =>
        visit(
          `/api/sites/${site}/imports/${path}`,
          summary ? { disclosure: request.disclosure } : request,
        );
      assert.equal((await signIn()).status, 200);
      const original = cookie;
      assert.ok(original);
      const statuses: number[] = [];
      let cleared = false;
      let signedIn = "";
      choosesAll(async () => {
        statuses.push((await visit("/api/auth/sign-out", {})).status);
        cleared = !cookie;
        statuses.push((await signIn()).status);
        signedIn = cookie;
        statuses.push((await visit("/api/session")).status);
      });
      const late = await send();
      assert.deepEqual(statuses, [204, 200, 200]);
      assert.ok(cleared && signedIn && signedIn !== original);
      assert.equal(late.status, 401);
      assert.deepEqual(await late.json(), { error: "signed_out" });
      const after = (await visit("/api/session")).status;
      assert.deepEqual(
        { setCookies: late.headers.getSetCookie().length, after },
        { setCookies: 0, after: 200 },
      );
      choosesAll();
      const fresh = await send();
      assert.equal(fresh.status, 200);
      facts(await fresh.json());
      assert.ok(
        fresh.headers
          .getSetCookie()
          .some(
            (line) =>
              line.startsWith(`${signedIn};`) &&
              line.includes("Max-Age=34560000"),
          ),
      );
      assert.equal(t.requests.length, 2);
    });

    it(`drops the ${job} reply when its session signs out while the provider waits`, async () => {
      const request = await requestOf([places], "What is new?");
      const id = job === "summary" ? (await run([places])).id : null;
      const send = (who: Record<string, string>) =>
        job === "ask"
          ? post(request, who)
          : t.call(
              "POST",
              `/api/sites/${site}/imports/${id}/summary`,
              { disclosure: request.disclosure },
              who,
            );
      const who = t.h.bearer((await t.h.signIn(t.sam)).token);
      let signedOut = false;
      choosesAll(async () => {
        const out = await t.call("POST", "/api/auth/sign-out", {}, who);
        signedOut = out.status === 204;
      });
      const pending = await send(who);
      assert.ok(signedOut);
      const next = await send(who);
      assert.deepEqual(next, { status: 401, body: { error: "signed_out" } });
      assert.deepEqual(pending, next);
      assert.equal(t.requests.length, 1);

      choosesAll();
      facts((await send(t.h.bearer((await t.h.signIn(t.sam)).token))).body);
      assert.equal(t.requests.length, 2);
    });
  }

  it("distinguishes new locations we have from ones we need", async () => {
    const request = await requestOf(
      [places],
      "How many new locations do we have?",
    );
    for (const question of [
      request.question,
      "How many new locations are there?",
    ]) {
      const answer = await post({ ...request, question });
      assert.deepEqual(facts(answer.body), ["new.location 1"], question);
    }
    for (const question of [
      "How many new locations does this import need?",
      "How many new locations do we need?",
      "How many new locations do I still need?",
      "This import needs how many new assets?",
    ]) {
      const hypothetical = await post({ ...request, question });
      assert.deepEqual(
        hypothetical,
        {
          status: 200,
          body: { outcome: "unsupported", show: [] },
        },
        question,
      );
    }
    assert.equal(t.requests.length, 2);
  });

  it("links the missing name row even with only required categories", async () => {
    t.hold((res) => {
      const { data } = JSON.parse(t.requests.at(-1) ?? "");
      const categories = data.sources.map((text: string) => JSON.parse(text));
      res.end(
        JSON.stringify({
          facts: categories
            .filter((c: { required: boolean }) => c.required)
            .map((c: { id: string }) => c.id),
        }),
      );
    });
    const request = await requestOf([places], "Which rows have errors?");
    const read = parseImportAsk((await post(request)).body);
    assert.ok(read.outcome === "answered");
    const missing = read.facts.find(({ id }) => id === "error.missing");
    assert.ok(missing?.about === "records");
    assert.deepEqual(
      missing.links.map(({ position, rows }) => ({ position, rows })),
      [{ position: 1, rows: [{ source: "places.csv", row: 3 }] }],
    );
  });

  it("answers about the preview on screen, and sums up the import, over every kind", async () => {
    const files = [places, machines, people, meters, pms];
    const asked = await post(await requestOf(files, "What will come in?"));
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    const before = facts(asked.body);
    for (const fact of [
      "new 5",
      "new.person 1",
      "new.pm 1",
      "error 2",
      "error.missing 2",
      "new.meter 1",
    ])
      assert.ok(before.includes(fact), `${fact} in ${before.join()}`);

    const report = await run(files);
    const summed = await summarise(report.id);
    assert.equal(summed.status, 200);
    assert.deepEqual(facts(summed.body), before);
    // The people aren't invited and the PMs are switched off, so both wait.
    const read = parseImportAsk(summed.body);
    assert.ok(read.outcome === "answered");
    assert.deepEqual(
      read.facts
        .filter((fact) => fact.needs_person && fact.id.startsWith("new"))
        .map(({ id }) => id),
      ["new.person", "new.pm"],
    );
    assert.equal(t.requests.length, 2);
    for (const request of t.requests) assert.doesNotMatch(request, WORDS);
  });

  it("leaves an old page its import by hand, and asks with the same packet beside it (#1495)", async () => {
    const files = [places, machines];
    const proposals = (sends?: unknown) =>
      t.call("POST", `/api/sites/${site}/imports/proposals`, {
        id: randomUUID(),
        disclosure,
        ...(sends !== undefined && { sends }),
        files: files.map(([upload]) => ({
          ...upload,
          sources: [{ sheet: null, header_row: 1 }],
        })),
      });
    const disclosure = await t.told(site);
    const now = saidToSend("import_matching");
    for (const old of [undefined, now.slice(1)]) {
      const { status, body } = await proposals(old);
      assert.equal(status, 200);
      assert.deepEqual([body.outcome, body.why], ["by_hand", "changed"]);
    }
    assert.equal(t.requests.length, 0, "the old page's files go nowhere");
    // What a page of today sends for matching isn't part of Ask Hum's request.
    const request = await requestOf(files, "What will come in?");
    assert.equal((await post({ ...request, sends: now })).status, 400);
    assert.equal(t.requests.length, 0);
    assert.equal((await post(request)).status, 200);
    const report = await run(files);
    assert.equal(report.outcomes.length, 4);
    assert.equal(t.requests.length, 1, "an import by hand sends nothing");
    assert.equal((await summarise(report.id)).status, 200);
    const [asked, summed] = t.requests.map((text) => JSON.parse(text));
    assert.equal(t.requests.length, 2);
    assert.deepEqual(asked.data.sources, summed.data.sources);
    for (const text of t.requests) assert.doesNotMatch(text, WORDS);
  });

  it("sends the same bytes when no cell of the files may leave Hum", async () => {
    const plain = await requestOf([places], "Which rows have errors?");
    await post(plain);
    const masked: Held = [
      csv(
        "masked.csv",
        "ID,Vexa's list,Lockout steps\n1,vexa@example.invalid,Lock the drive\n2,202-555-0104,Check the guard\n",
      ),
      mapping("asset", [null, "name", null]),
    ];
    const answer = await post(
      await requestOf([masked], "Which rows have errors?"),
    );
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(t.requests.length, 2);
    assert.equal(t.requests[0], t.requests[1]);
  });

  it("keeps a column by hand for one safety step in a late row", async () => {
    const notes = (last: string) =>
      csv(
        "notes.csv",
        `ID,Name,Notes\n${Array.from({ length: 60 }, (_, at) => `A${at},Coil ${at},Spare`).join("\n")}\nA99,Coil last,${last}\n`,
      );
    for (const [last, byHand] of [
      ["Lock the drive before you open the guard", 1],
      ["Never open the guard", 1],
    ] as const) {
      t.requests.length = 0;
      const upload = notes(last);
      const { body } = await post(
        await requestOf([], "What is left for me to decide?", {
          plan: null,
          files: [{ ...upload, sources: [{ sheet: null, header_row: 1 }] }],
          open: [
            {
              sheet: "f1s1",
              what: "column",
              kind: "asset",
              column: 2,
              count: 1,
            },
          ],
        }),
      );
      assert.deepEqual(facts(body), [
        "decisions.all 1",
        `decisions.by_hand ${byHand}`,
      ]);
      assert.equal(t.requests.length, 1);
      assert.doesNotMatch(t.requests[0] ?? "", WORDS);
    }
  });

  it("sends nothing about a preview that isn't the site's now, or from settings nobody was shown", async () => {
    const files = [places, machines];
    const request = await requestOf(files, "Which rows have errors?");
    assert.deepEqual(
      (await post({ ...request, disclosure: NO_DISCLOSURE })).body,
      { outcome: "not_disclosed" },
    );
    await withActor(t.h.pool, t.h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site, name: "Nowhere Hall" }),
    );
    assert.deepEqual((await post(request)).body, { outcome: "changed" });
    assert.equal(t.requests.length, 0);

    // And an answer that arrives after such a change is dropped.
    const fresh = await requestOf(files, "Which rows have errors?");
    choosesAll(() =>
      withActor(t.h.pool, t.h.admin, async (tx) => {
        const { rows } = await tx.client.query<{ id: string }>(
          "SELECT id FROM location WHERE site_id = $1",
          [site],
        );
        return updateRecord(tx, "location", rows[0]?.id ?? "", {
          name: "Dye Loft",
        });
      }),
    );
    assert.deepEqual((await post(fresh)).body, { outcome: "changed" });
    assert.equal(t.requests.length, 1);
  });

  it("asks once and never again by itself when an answer is lost", async () => {
    const files = [places, machines];
    const { id } = await run(files);
    const request = await requestOf([places], "Which rows have errors?", {
      plan: null,
      question: "What is left to decide?",
    });
    t.hold((res) => {
      res.destroy();
    });
    for (const go of [() => post(request), () => summarise(id)]) {
      t.requests.length = 0;
      const { status, body } = await go();
      assert.equal(status, 200);
      assert.deepEqual(body, { outcome: "try_again", why: "unreachable" });
      assert.equal(t.requests.length, 1);
    }
  });

  it("writes nothing: no import, record, decision or audit entry", async () => {
    const { id } = await run([places, machines]);
    const written = async () =>
      (
        await t.h.pool.query(`SELECT
          (SELECT count(*) FROM import_batch) AS imports,
          (SELECT count(*) FROM import_proposal_set) AS proposals,
          (SELECT count(*) FROM asset) AS assets,
          (SELECT count(*) FROM location) AS locations,
          (SELECT count(*) FROM audit_entry) AS audit`)
      ).rows[0];
    const before = await written();
    facts(
      (
        await post(
          await requestOf([places], "What is left to decide?", { plan: null }),
        )
      ).body,
    );
    facts((await summarise(id)).body);
    assert.deepEqual(await written(), before);
  });

  it("leaves the preview and the report as they are with AI off", async () => {
    const files = [places, machines];
    const request = await requestOf(files, "Which rows have errors?");
    await t.ai.setFeature(t.sam, site, "ask_hum", false);
    assert.deepEqual((await post(request)).body, { outcome: "ai_off" });
    const report = await run(files);
    assert.deepEqual((await summarise(report.id)).body, { outcome: "ai_off" });
    assert.deepEqual(report.counts, {
      new: 2,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 2,
    });
    const kept = await t.call("GET", `/api/sites/${site}/imports/${report.id}`);
    assert.deepEqual(kept.body.counts, report.counts);
    assert.equal(t.requests.length, 0);
  });

  it("links refreshed and new parts to their report rows and stops summarising after Undo", async () => {
    const parts = await partFileAt(t.h.appPool, t.sam, site);
    const first = await run([parts("P1,Coil seal,8,2.50\n")]);
    const stock = async () =>
      (
        await t.h.pool.query(
          `SELECT p.id,p.name,b.on_hand::float AS qty,c.stock_value::float AS value
       FROM part p JOIN part_bin b ON b.part_id=p.id
       JOIN part_site_cost c ON c.part_id=p.id
       WHERE p.site_id=$1 AND p.deleted_at IS NULL ORDER BY p.name`,
          [site],
        )
      ).rows;
    const before = await stock();
    const batch = await run([
      parts("P1,Coil ring,80,9\nP2,Shim,3,4\n", first.id),
    ]);
    const old = first.outcomes[0]?.record_id;
    const added = batch.outcomes[1]?.record_id;
    assert.ok(old && added && old !== added);
    assert.deepEqual(await stock(), [
      { id: old, name: "Coil ring", qty: 8, value: 20 },
      { id: added, name: "Shim", qty: 3, value: 12 },
    ]);
    const path = `/api/sites/${site}/imports/${batch.id}`;
    const checkReport = async () => {
      const { body } = await t.call("GET", path);
      assert.equal(body.counts.refreshed, 1);
      assert.equal(body.counts.new, 1);
      assert.deepEqual(body.outcomes, batch.outcomes);
    };
    await checkReport();
    assert.equal(t.requests.length, 0);
    const answer = parseImportAsk((await summarise(batch.id)).body);
    assert.ok(answer.outcome === "answered");
    for (const [position, record_id] of [old, added].entries()) {
      const id = position === 0 ? "refreshed.part" : "new.part";
      const fact: ImportFact | undefined = answer.facts.find(
        (f) => f.id === id,
      );
      assert.ok(fact?.about === "records");
      assert.equal(fact.count, 1);
      assert.deepEqual(fact.links, [
        {
          position,
          record_id,
          rows: [{ source: "parts.csv", row: position + 2 }],
        },
      ]);
    }
    const undo = `${path}/undo`;
    const { body: plan } = await t.call("GET", undo);
    const result = await t.call("POST", undo, { digest: plan.digest });
    assert.equal(result.body.refreshes.restored, 1);
    await checkReport();
    assert.deepEqual(await stock(), before);
    assert.deepEqual((await summarise(batch.id)).body, { outcome: "undone" });
    assert.equal(t.requests.length, 1);
  });

  it("says an undone import is undone, after a refresh is put back too", async () => {
    const first = await run([places, machines]);
    const again: Held = [
      csv("machines.csv", "ID,Name,Location\nP1,Coil pump two,Coil Bay\n"),
      {
        ...machines[1],
        continues: first.id,
        continues_file: "machines.csv",
      },
    ];
    const second = await run([again]);
    assert.deepEqual(facts((await summarise(second.id)).body), [
      "new 0",
      "refreshed 1",
      "refreshed.asset 1",
    ]);
    const undo = `/api/sites/${site}/imports/${second.id}/undo`;
    const { body: plan } = await t.call("GET", undo);
    assert.equal(
      (await t.call("POST", undo, { digest: plan.digest })).status,
      200,
    );
    t.requests.length = 0;
    assert.deepEqual((await summarise(second.id)).body, { outcome: "undone" });
    assert.equal(t.requests.length, 0);
    // The first import still stands, and so does its summary.
    facts((await summarise(first.id)).body);
  });

  it("refuses anyone who may not import at the site", async () => {
    const request = await requestOf([places], "What is new?");
    const { id } = await run([places]);
    const pia = await t.h.person("Pia Planner");
    await withActor(t.h.pool, t.h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: pia,
        roles: ["Planner"],
      }),
    );
    const who = t.h.bearer((await t.h.signIn(pia)).token);
    assert.equal((await post(request, who)).status, 403);
    assert.equal(
      (
        await t.call(
          "POST",
          `/api/sites/${site}/imports/${id}/summary`,
          { disclosure: request.disclosure },
          who,
        )
      ).status,
      403,
    );
    assert.equal(t.requests.length, 0);
  });

  it("refuses a request that isn't the page's", async () => {
    const good = await requestOf([places], "What is new?");
    const [file] = good.files;
    assert.ok(file && good.plan);
    const bad: [string, unknown][] = [
      ["nothing", null],
      ["a list", []],
      ["another key", { ...good, facts: [] }],
      ["no question", { ...good, question: undefined }],
      ["no disclosure", { ...good, disclosure: "" }],
      ["no files", { ...good, files: [] }],
      ["no list of decisions", { ...good, open: null }],
      ["a file that can't be read", { ...good, files: [{ ...file, file: 5 }] }],
      [
        "a sheet not in the file",
        {
          ...good,
          files: [{ ...file, sources: [{ sheet: "Other", header_row: 1 }] }],
        },
      ],
      [
        "one sheet twice",
        {
          ...good,
          files: [{ ...file, sources: [...file.sources, ...file.sources] }],
        },
      ],
      [
        "a heading that is text",
        {
          ...good,
          files: [{ ...file, sources: [{ sheet: null, header_row: "1" }] }],
        },
      ],
      [
        "a plan for other files",
        { ...good, plan: { ...good.plan, sources: [] } },
      ],
      [
        "a plan with outcomes",
        { ...good, plan: { ...good.plan, outcomes: [] } },
      ],
    ];
    for (const [what, body] of bad) {
      const answer = await post(body);
      assert.equal(
        answer.status,
        400,
        `${what}: ${JSON.stringify(answer.body)}`,
      );
      assert.deepEqual(answer.body, { error: "bad_request" }, what);
    }
    const { id } = await run([places]);
    for (const body of [
      null,
      {},
      { disclosure: "x" },
      { disclosure: good.disclosure, id },
    ])
      assert.equal((await summarise(id, body ?? [])).status, 400);
    assert.equal((await summarise("not-an-id")).status, 400);
    assert.equal((await summarise(randomUUID())).status, 404);
    assert.equal(t.requests.length, 0);
  });
});
