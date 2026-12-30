import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  type ImportProposalsRequest,
  parseAiSettingsView,
  saidToSend,
} from "@hum/session";
import type { Pool } from "pg";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createImportProposals } from "../src/import-proposals.ts";
import { asked, csv } from "./import-ai-harness.ts";
import { callHeaders, services, startSyncHarness } from "./sync-harness.ts";

type App = Pick<ReturnType<typeof createApp>, "request">;
const SAID = saidToSend("import_matching");
const BY_HAND = { try_again: false, by_hand: true };

describe("a request for proposals goes only where the person was shown (#1486)", () => {
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let ai: ReturnType<typeof createAiService>;
  let sam: string;
  let headers: Record<string, string>;
  let one: AiConfig;
  let files: ImportProposalsRequest["files"];
  /** The same Hum after its operator gave provider `one` another address. */
  let moved: App;
  let site: string;
  const got: Record<"a" | "b", string[]> = { a: [], b: [] };
  let answer: (res: http.ServerResponse) => void | Promise<void>;
  const servers: http.Server[] = [];

  async function listen(name: "a" | "b") {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        if (req.url === "/check") return void res.end();
        got[name].push(body);
        void answer(res);
      });
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  before(async () => {
    const [a, b] = [await listen("a"), await listen("b")];
    const key = randomBytes(32).toString("base64");
    const profile = (id: string, label: string, base_url: string) => ({
      id,
      label,
      base_url,
      check_path: "/check",
      request_path: "/run",
      no_training: true,
    });
    const config = (first: string): AiConfig =>
      parseAiConfig(
        {
          local_servers: [
            profile("one", "Model one", first),
            profile("two", "Model two", b),
          ],
        },
        { HUM_AI_SECRET_KEY: key },
      );
    one = config(a);
    h = await startSyncHarness({ ai: { config: one, fetch } });
    moved = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: services(h.appPool, undefined, undefined, undefined, {
        config: config(b),
        fetch,
      }) as never,
    });
    ai = createAiService({ pool: h.appPool, config: config(a) });
    sam = await h.person("Sam Sample");
    headers = h.bearer((await h.signIn(sam)).token);
    files = [await asked(csv("a.csv", "ID,Name\n1,Coil pump"))];
  });
  after(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
    await h.close();
  });
  beforeEach(async () => {
    got.a = [];
    got.b = [];
    answer = (res) => void res.end('{"proposals":[]}');
    site = await newSite();
  });

  async function call(
    method: string,
    path: string,
    body?: unknown,
    app: App = h.app,
  ) {
    const res = await app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(headers),
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: answers vary by route
    return { status: res.status, body: (await res.json()) as any };
  }
  /** The settings as the page reads them. */
  const settings = async (at = site, app?: App) =>
    parseAiSettingsView(
      (await call("GET", `/api/sites/${at}/ai`, undefined, app)).body,
    );
  async function shown(at = site, app?: App): Promise<string> {
    const { import_disclosure } = await settings(at, app);
    assert.ok(import_disclosure);
    return import_disclosure;
  }
  async function pick(profile_id: string, secret?: string, at = site) {
    const { version } = await settings(at);
    const set = await ai.setProvider(sam, at, true, {
      version,
      mode: "local",
      profile_id,
      ...(secret && { secret }),
    });
    assert.ok(!("error" in set), JSON.stringify(set));
  }
  async function newSite() {
    const { id } = await h.createSite(
      `Plant ${randomUUID().slice(0, 8)}`,
      [sam],
      ["Admin"],
    );
    await pick("one", undefined, id);
    await ai.setFeature(sam, id, "import_matching", true);
    return id;
  }
  const ask = (
    disclosure: string,
    id: string = randomUUID(),
    app?: App,
    sends: unknown = SAID,
  ) =>
    call(
      "POST",
      `/api/sites/${site}/imports/proposals`,
      { id, disclosure, ...(sends !== null && { sends }), files },
      app,
    );
  const sent = () => [got.a.length, got.b.length];
  const kept = async (id: string) =>
    (
      await h.pool.query(
        `SELECT profile_id FROM import_proposal_set WHERE id = $1
         UNION ALL SELECT 'claimed' FROM import_proposal_claim WHERE id = $1`,
        [id],
      )
    ).rows.map((row) => row.profile_id);
  function assertChanged({ status, body }: Awaited<ReturnType<typeof ask>>) {
    assert.deepEqual(
      [status, body.outcome, body.why, body.proposals, body.offer],
      [200, "by_hand", "changed", null, BY_HAND],
      JSON.stringify(body),
    );
    assert.equal(body.files[0].sheets[0].columns.length, 2);
  }

  it("calls nobody when the provider was switched after the page's last look", async () => {
    const before = await shown();
    await pick("two");
    const id = randomUUID();
    assertChanged(await ask(before, id));
    assert.deepEqual([sent(), await kept(id)], [[0, 0], []]);
    // Shown the new one, the person can ask with the same id.
    assert.equal((await ask(await shown(), id)).body.outcome, "proposals");
    assert.deepEqual([sent(), await kept(id)], [[0, 1], ["two"]]);
  });

  describe("a page left open over an upgrade (#1495)", () => {
    // It reads today's id from the server, and shows it beside its own words.
    const OLD = SAID.map(([field, label]) => [
      field,
      field === "words" ? "Hum’s own list of equipment words" : label,
    ]);
    for (const [name, sends] of [
      ["that doesn't say what it shows", null],
      ["that shows other words", OLD],
      ["that shows fewer", SAID.slice(1)],
    ] as const)
      it(`calls nobody for one ${name}, and leaves the files to the person`, async () => {
        const id = randomUUID();
        const now = await shown();
        assertChanged(await ask(now, id, undefined, sends));
        assert.deepEqual([sent(), await kept(id)], [[0, 0], []]);
        // The same request from a page with today's words.
        assert.equal((await ask(now, id)).body.outcome, "proposals");
        assert.deepEqual([sent(), await kept(id)], [[1, 0], ["one"]]);
      });

    it("gets an answer Hum has already, and asks nobody again", async () => {
      const id = randomUUID();
      const now = await shown();
      const first = await ask(now, id);
      const again = await ask(now, id, undefined, null);
      assert.deepEqual([again.status, again.body], [200, first.body]);
      assert.equal(again.body.outcome, "proposals");
      assert.deepEqual(sent(), [1, 0]);
    });

    it("still hears that matching is off", async () => {
      const now = await shown();
      await ai.setFeature(sam, site, "import_matching", false);
      const { body } = await ask(now, undefined, undefined, null);
      assert.equal(body.why, "ai_off");
      assert.deepEqual(sent(), [0, 0]);
    });
  });

  it("calls nobody when the same provider has another address", async () => {
    const before = await shown();
    const [here, there] = [await settings(), await settings(site, moved)];
    assert.deepEqual(here.status, there.status, "it looks the same");
    assertChanged(await ask(before, undefined, moved));
    assert.deepEqual(sent(), [0, 0]);
    const now = await shown(site, moved);
    assert.equal((await ask(now, undefined, moved)).body.outcome, "proposals");
    assert.deepEqual(sent(), [0, 1]);
  });

  it("calls nobody when a switch is saved while the request waits to send", async () => {
    const before = await shown();
    const { version } = await settings();
    const waiting = async (n: number) => {
      for (let look = 0; look < 250; look++) {
        const { rows } = await h.pool.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0].n >= n) return;
        await new Promise((done) => setTimeout(done, 20));
      }
      assert.fail(`${n} statements never waited`);
    };
    const holder = await h.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        "SELECT pg_advisory_xact_lock_shared(hashtextextended('ai_setting:' || $1, 0))",
        [site],
      );
      const change = ai.setProvider(sam, site, true, {
        version,
        mode: "local",
        profile_id: "two",
      });
      await waiting(1);
      const answered = ask(before);
      await waiting(2);
      await holder.query("COMMIT");
      assert.ok(!("error" in (await change)));
      assertChanged(await answered);
      assert.deepEqual(sent(), [0, 0]);
    } finally {
      holder.release();
    }
  });

  it("takes no other site's, and says AI is off before anything else", async () => {
    const mine = await shown();
    const other = await shown(await newSite());
    assert.notEqual(mine, other);
    assertChanged(await ask(other));
    await ai.setFeature(sam, site, "import_matching", false);
    assert.equal((await settings()).import_disclosure, null);
    assert.equal((await ask(mine)).body.why, "ai_off");
    assert.deepEqual(sent(), [0, 0]);
  });

  it("still holds for the same destination, whatever else changed", async () => {
    const before = await shown();
    await ai.setFeature(sam, site, "ask_hum", false);
    await pick("one", "another-sample-token");
    await pick("two");
    await pick("one");
    const { version } = await settings();
    await ai.setProvider(sam, site, true, { version, mode: "off" });
    assert.equal((await settings()).import_disclosure, null);
    await pick("one");
    assert.equal(await shown(), before);
    assert.equal((await ask(before)).body.outcome, "proposals");
    assert.deepEqual(sent(), [1, 0]);
  });

  it("gives a lost answer again without a second send, only to the request that was confirmed", async () => {
    const before = await shown();
    const id = randomUUID();
    const first = await ask(before, id);
    assert.deepEqual((await ask(before, id)).body, first.body);
    await pick("two");
    // It is the first provider's answer, and nothing goes to the second.
    assert.deepEqual((await ask(before, id)).body, first.body);
    const other = await ask(await shown(), id);
    assert.deepEqual([other.status, other.body.error], [409, "id_taken"]);
    assert.deepEqual([sent(), await kept(id)], [[1, 0], ["one"]]);
  });

  it("keeps the answer of the provider that was confirmed when it is switched during the reply", async () => {
    answer = async (res) => {
      res.writeHead(200).flushHeaders();
      await pick("two");
      res.end('{"proposals":[]}');
    };
    const id = randomUUID();
    assert.equal((await ask(await shown(), id)).body.outcome, "proposals");
    assert.deepEqual([sent(), await kept(id)], [[1, 0], ["one"]]);
  });

  it("asks the new provider only for a request that failed and was confirmed again", async () => {
    const before = await shown();
    answer = (res) => void res.writeHead(500).end();
    const id = randomUUID();
    assert.equal((await ask(before, id)).body.why, "bad_status");
    await pick("two");
    assertChanged(await ask(before, id));
    assert.deepEqual(sent(), [1, 0]);
  });

  it("gives the stored answer after a switch only to who asked, while they may import and matching is on", async () => {
    const before = await shown();
    const id = randomUUID();
    const first = await ask(before, id);
    assert.equal(first.body.outcome, "proposals");
    await pick("two");
    const refused = async (status: number, word: string) => {
      const { status: got, body } = await ask(before, id);
      assert.deepEqual([got, body.error ?? body.why], [status, word]);
      assert.equal(body.proposals ?? null, null);
    };
    const { rows } = await h.pool.query(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, sam],
    );
    const roles = (list: string[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", rows[0].id, { roles: list }),
      );
    await roles(["Viewer"]);
    await refused(403, "role_refused");
    await roles(["Admin"]);
    await ai.setFeature(sam, site, "import_matching", false);
    await refused(200, "ai_off");
    await ai.setFeature(sam, site, "import_matching", true);
    const mine = [headers, site] as const;
    headers = h.bearer((await h.signIn(h.admin)).token);
    await refused(409, "id_taken");
    headers = mine[0];
    site = await newSite();
    await refused(409, "id_taken");
    site = mine[1];
    assert.deepEqual((await ask(before, id)).body, first.body);
    assert.deepEqual(sent(), [1, 0]);
  });

  it("shows no safety text from a lost answer stored under older rules, and sends it to neither provider", async () => {
    const plain = files;
    const rule = "Power must be off before anyone reaches in.";
    files = [
      await asked(
        csv("p.csv", `Name,Description,Cost\nMixer seal,${rule},2.50`),
      ),
    ];
    try {
      const before = await shown();
      const id = randomUUID();
      assert.equal((await ask(before, id)).body.outcome, "proposals");
      // The same request, as Hum stored it before it kept such text back.
      const older = randomUUID();
      await withActor(h.appPool, sam, ({ client }) =>
        client.query(
          `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
             profile_id, profile_label, sent_digest)
           SELECT $2, site_id,
             jsonb_insert(files, '{0,sheets,0,columns,-1}', $3::jsonb, true),
             request_digest, profile_id, profile_label, sent_digest
           FROM import_proposal_set WHERE id = $1`,
          [
            id,
            older,
            JSON.stringify({
              id: "f1s1c2",
              heading: "description",
              fields: { values: ["part.description"], reason: "It fits." },
            }),
          ],
        ),
      );
      await pick("two");
      const { body } = await ask(before, older);
      assert.equal(body.outcome, "proposals", JSON.stringify(body));
      const [, description] = body.files[0].sheets[0].columns;
      assert.deepEqual(
        [description.proposal, description.manual],
        [null, "procedure"],
      );
      assert.deepEqual(sent(), [1, 0]);
      assert.ok(!got.a[0]?.includes("anyone reaches in"));
    } finally {
      files = plain;
    }
  });

  it("sends a request the first provider got and dropped nowhere else, and once for each retry the person makes", async () => {
    const before = await shown();
    const id = randomUUID();
    answer = (res) => void res.destroy();
    assert.equal((await ask(before, id)).body.why, "unreachable");
    assert.deepEqual([sent(), await kept(id)], [[1, 0], []]);
    await pick("two");
    for (const { body } of await Promise.all([
      ask(before, id),
      ask(before, id),
    ]))
      assert.ok(["changed", "not_answered"].includes(body.why), body.why);
    assert.deepEqual(sent(), [1, 0]);
    await pick("one");
    answer = async (res) => {
      await new Promise((done) => setTimeout(done, 300));
      res.end('{"proposals":[]}');
    };
    const [a, b] = await Promise.all([ask(before, id), ask(before, id)]);
    assert.equal(a.body.outcome, "proposals");
    assert.deepEqual(a.body, b.body);
    assert.deepEqual([sent(), await kept(id)], [[2, 0], ["one"]]);
    // Choosing the files again under the new provider's name is a new request.
    await pick("two");
    assert.equal((await ask(await shown())).body.outcome, "proposals");
    assert.deepEqual(sent(), [2, 1]);
  });

  it("asks nobody for a request whose server stopped, once the provider was switched", async () => {
    const before = await shown();
    const done = randomUUID();
    await ask(before, done);
    const id = randomUUID();
    // Left by a server that stopped, for the very same files and choices.
    await h.pool.query(
      `INSERT INTO import_proposal_claim (id, request_digest, holder, claimed_at)
       SELECT $1, request_digest, gen_random_uuid(), now() - interval '3 minutes'
       FROM import_proposal_set WHERE id = $2`,
      [id, done],
    );
    await pick("two");
    assertChanged(await ask(before, id));
    assert.deepEqual([sent(), await kept(id)], [[1, 0], []]);
    await pick("one");
    assert.equal((await ask(before, id)).body.outcome, "proposals");
    assert.deepEqual([sent(), await kept(id)], [[2, 0], ["one"]]);
  });

  it("doesn't send for a copy that found another asking, when that one fails at once", async () => {
    const id = randomUUID();
    let claims = 0;
    const query = async (text: string, values: unknown[]) => {
      if (!text.includes("INSERT INTO import_proposal_claim") || claims++)
        return h.appPool.query(text, values);
      // The other copy claims the id just before this one, and fails just after.
      const other = [id, values[1], randomUUID()];
      await h.appPool.query(text, [...other, values[3]]);
      const lost = await h.appPool.query(text, values);
      await h.appPool.query("SELECT hum_end_import_claim($1, $2)", [
        id,
        other[2],
      ]);
      return lost;
    };
    const pool = new Proxy(h.appPool, {
      get: (from, key) =>
        key === "query" ? query : Reflect.get(from, key, from),
    }) as Pool;
    const gateway = createAiGateway({ pool: h.appPool, config: one });
    const answered = await createImportProposals({ pool, gateway }).ask(
      sam,
      site,
      { id, disclosure: await shown(), sends: SAID, files },
    );
    assert.equal("why" in answered && answered.why, "not_answered");
    assert.deepEqual([sent(), await kept(id)], [[0, 0], []]);
  });

  it("shows no address or token, and passes neither it nor them on", async () => {
    await pick("one", "another-sample-token");
    const view = JSON.stringify(await settings());
    assert.doesNotMatch(view, /127\.0\.0\.1|\/run|another-sample/);
    const now = await shown();
    assert.match(now, /^[0-9a-f]{64}$/);
    const id = randomUUID();
    const { body } = await ask(now, id);
    const { rows } = await h.pool.query(
      "SELECT to_jsonb(s)::text AS row FROM import_proposal_set s WHERE id = $1",
      [id],
    );
    for (const text of [got.a[0], rows[0].row, JSON.stringify(body)])
      assert.ok(text && !text.includes(now));
  });
});
