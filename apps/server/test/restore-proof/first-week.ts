import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  aiAcceptancePath,
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  firstWeekProgress,
  newReportChart,
  parseFirstWeek,
  parseFirstWeekSuggestion,
} from "@hum/session";
import type { Pool } from "pg";
import { parseAiConfig } from "../../src/ai.ts";
import { createApp } from "../../src/app.ts";
import {
  callHeaders,
  type HarnessAi,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
} from "../sync-harness.ts";
import { installOf } from "./answer.ts";

/**
 * "Your first week", part done at the first Admin's own site, beside another
 * Admin who never owns it and an AI suggestion that Hum never stores (#1508,
 * AI rule 15). Every name is invented, and both providers listen on loopback.
 */

const MODEL = "fw-model";
const NOTHING = { suggestion: null };
const NOT_FOUND = { error: "not_found" };
/** Words of the plant, which no provider may get. */
const PRIVATE = /FW |Kiln|blower|hopper|mill/i;

/** One fault in each thing the list points at, and every line the comparison may say. */
export const FIRST_WEEK_FAULTS: [
  name: string,
  sql: string,
  problems: string[],
][] = [
  [
    "a first week list that belongs to another Admin",
    `UPDATE first_week_list SET person_id =
       (SELECT id FROM person WHERE name = 'FW Lia Marsh') RETURNING id`,
    ["first_week_list id=$id: person_id"],
  ],
  [
    "a first week step that points at another work order",
    `UPDATE first_week_list SET done = jsonb_set(done, '{close,record_id}', to_jsonb((
       SELECT w.id FROM work_order w
       WHERE w.id::text <> done #>> '{close,record_id}' ORDER BY w.id LIMIT 1)))
     RETURNING id`,
    ["first_week_list id=$id: done"],
  ],
  [
    "a done first week step that was forgotten",
    "UPDATE first_week_list SET done = done - 'report' RETURNING id",
    ["first_week_list id=$id: done"],
  ],
];

interface Request {
  feature: string;
  data: { [name: string]: unknown; facts?: string[] };
}
const firstFact = ({ data }: Request): object => ({
  fact: JSON.parse(data.facts?.[0] ?? "").fact,
});

/** A provider on loopback that answers with `pick`, or the first fact it is offered, and keeps every request. */
export async function loopbackProvider(pick = firstFact) {
  const sent: Request[] = [];
  let checks = 0;
  const server = http.createServer(async (req, res) => {
    if (req.method !== "POST") {
      checks++;
      res.end();
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const request: Request = JSON.parse(body);
    sent.push(request);
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(pick(request)));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const ai: HarnessAi = {
    config: parseAiConfig(
      {
        local_servers: [
          {
            id: MODEL,
            label: "FW model server",
            base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        ],
      },
      { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
    ),
    fetch,
  };
  return {
    ai,
    sent,
    /** Everything it was asked, its health checks included. */
    calls: () => sent.length + checks,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
export type LoopbackProvider = Awaited<ReturnType<typeof loopbackProvider>>;

/** Hum's own routes on `pool`, with `provider` as the AI its operator set up. */
function humAt(pool: Pool, provider: LoopbackProvider) {
  const api = services(pool, undefined, undefined, undefined, provider.ai);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  const as =
    (token: string) =>
    async (
      method: string,
      path: string,
      body?: object,
      status = 200,
    ): Promise<unknown> => {
      const res = await app.request(`http://hum.test/api${path}`, {
        method,
        headers: callHeaders({ authorization: `Bearer ${token}` }),
        ...(body && { body: JSON.stringify(body) }),
      });
      const result: unknown = await res.json();
      assert.equal(res.status, status, `${path}: ${JSON.stringify(result)}`);
      return result;
    };
  return { api, as };
}

const SUGGEST = ["POST", "/first-week/suggestion", {}] as const;

/** The list as it reads now, keeping nothing that reading it finds. */
async function lookAt(pool: Pool, person: string): Promise<FirstWeek> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const list = await services(pool).firstWeek.look(client, person);
    assert.ok(list);
    return list;
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}
const withoutInstall = ({ install: _, ...list }: FirstWeek) => list;

/** The table each step's record is in. */
const EVIDENCE: Record<FirstWeekStep, string> = {
  data: "asset",
  labels: "label_print",
  people: "person",
  pms: "pm",
  close: "work_order",
  report: "report",
};

/** The row to the last digit, and the records its done steps and its owner lead to. */
async function storedAt(pool: Pool) {
  const { rows } = await pool.query<{
    id: string;
    person_id: string;
    site_id: string;
    done: Partial<Record<FirstWeekStep, { record_id: string }>>;
    whole: string;
  }>(
    "SELECT id, person_id, site_id, done, l::text AS whole FROM first_week_list l",
  );
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.ok(row);
  const links: Record<string, object | undefined> = {};
  for (const [step, table] of Object.entries(EVIDENCE)) {
    const id: string | undefined = row.done[step as FirstWeekStep]?.record_id;
    if (!id) continue;
    const named = step === "close" ? "code, status" : "name";
    const found: object[] = (
      await pool.query(
        `SELECT id, ${named} FROM ${table} WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      )
    ).rows;
    assert.equal(found.length, 1, `${step}: ${table} ${id}`);
    links[step] = found[0];
  }
  return { ...row, links };
}

/** What the suggestion's `From` links and its named assets are in the database. */
async function sourcesAt(pool: Pool, suggestion: FirstWeekSuggestion) {
  const { rows } = await pool.query<{ id: string; code: string; name: string }>(
    "SELECT id, code, name FROM asset WHERE id = ANY ($1::uuid[]) AND site_id = $2",
    [suggestion.sources.map(({ id }) => id), suggestion.site_id],
  );
  const named = new Map(rows.map((row) => [row.id, row]));
  return {
    sources: suggestion.sources.map(({ id }) => ({
      kind: "asset" as const,
      id,
      code: named.get(id)?.code ?? "",
    })),
    assets: suggestion.assets.map(({ id }) => named.get(id)),
  };
}

/** Everything a suggestion says but when it was written. */
const words = ({ written_at: _, ...said }: FirstWeekSuggestion) => said;

/** Closes a finished job over sync from the phone `token` is signed in on. */
async function closeOnPhone(h: SyncHarness, site: string, token: string) {
  await noCloseOutRequired(h.pool, site);
  const lead = await h.person("FW Tam Rowe");
  const { id } = await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: lead,
      roles: ["Technician"],
    });
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "FW Mill bay",
    });
    return createRecord(tx, "work_order", {
      site_id: site,
      location_id: place.id,
      title: "FW Reseat the mill door",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
      lead_id: lead,
    });
  });
  const move = (status: string) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "work_order", id, { status }),
    );
  await move("approved");
  await move("planned");
  await readyToSchedule(h.pool, h.admin, id);
  for (const status of ["scheduled", "in_progress", "complete"])
    await move(status);
  const res = await h.app.request("http://hum.test/api/sync/push", {
    method: "POST",
    headers: callHeaders(h.bearer(token)),
    body: JSON.stringify({
      changes: [
        {
          change_id: randomUUID(),
          site_id: site,
          table: "work_order",
          record_id: id,
          op: "command",
          fields: { kind: "close", from: "complete" },
          base: {},
          made_at: new Date().toISOString(),
          queued_install: await installOf(h.pool),
        },
      ],
    }),
  });
  const { receipts, ...rest } = (await res.json()) as {
    receipts?: { outcome: string }[];
  };
  assert.equal(
    receipts?.[0]?.outcome,
    "applied",
    JSON.stringify({ receipts, ...rest }),
  );
  return id;
}

/**
 * Leaves the list part done and hidden: the data, the people, the close and the
 * report are done, the PMs are skipped and the labels are next, with one
 * suggestion about them answered before it was hidden. The plant has invited
 * people already.
 */
export async function seedFirstWeek(
  h: SyncHarness,
  provider: LoopbackProvider,
) {
  const hum = humAt(h.appPool, provider);
  const { token } = await h.signIn(h.admin);
  const ada = hum.as(token);
  const read = async () => parseFirstWeek(await ada("GET", "/first-week"));
  const { install, site_id: site } = await read();

  const lia = await h.person("FW Lia Marsh", "Admin");
  const liaCall = hum.as((await h.signIn(lia)).token);
  const order = await closeOnPhone(h, site, token);
  const report = randomUUID();
  await ada("PUT", `/sites/${site}/reports/${report}`, {
    name: "FW Mill backlog",
    revision: 0,
    definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
  });
  await ada("POST", "/first-week/report-opened", {
    install,
    site_id: site,
    report_id: report,
  });
  await withActor(h.pool, h.admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "FW Kiln row",
    });
    for (const [name, safety] of [
      ["FW Kiln blower", 5],
      ["FW Feed hopper", 1],
    ] as const) {
      const { id } = await createRecord(tx, "asset", {
        site_id: site,
        location_id: place.id,
        name,
      });
      await updateRecord(tx, "asset", id, {
        criticality: JSON.stringify({
          safety,
          production: 1,
          quality: 1,
          repairCost: 1,
        }),
      });
    }
  });
  await ada("PUT", "/first-week/steps/pms", { install, skipped: true });

  // The AI is off until an Admin sets it up, and the list needs none.
  assert.deepEqual(await ada(...SUGGEST), NOTHING);
  assert.equal(provider.calls(), 0);
  const chosen = await hum.api.ai?.setProvider(h.admin, site, true, {
    version: 0,
    mode: "local",
    profile_id: MODEL,
  });
  assert.ok(chosen && !("error" in chosen), JSON.stringify(chosen));
  const suggestion = parseFirstWeekSuggestion(await ada(...SUGGEST));
  assert.ok(suggestion);
  assert.equal(suggestion.fact, "assets_unlabelled");
  assert.deepEqual(
    [suggestion.total, suggestion.critical, suggestion.critical_assets],
    [2, 1, 1],
  );
  assert.deepEqual(
    suggestion.assets.map(({ name }) => name),
    ["FW Kiln blower"],
  );
  assert.deepEqual(parseFirstWeekSuggestion(await ada(...SUGGEST)), suggestion);
  assert.deepEqual(provider.sent, [
    {
      feature: "first_week_suggestions",
      data: {
        step: "labels",
        counts: '{"assets":2,"labelled":0}',
        facts: ['{"fact":"assets_unlabelled","total":2,"critical":1}'],
      },
    },
  ]);
  assert.doesNotMatch(JSON.stringify(provider.sent), PRIVATE);

  // Another Admin of the same company is never told of the list.
  await liaCall("GET", "/first-week", undefined, 404);
  assert.deepEqual(await liaCall(...SUGGEST, 404), NOT_FOUND);

  await ada("PUT", "/first-week/visibility", { install, hidden: true });
  assert.deepEqual(
    await ada(...SUGGEST),
    NOTHING,
    "a hidden list asks nothing",
  );
  const week = await read();
  assert.ok(week.hidden);
  const { done, skipped, next } = firstWeekProgress(week.steps);
  assert.deepEqual([done, skipped, next], [4, 1, "labels"]);
  const calls = provider.calls();
  const quiet = () => assert.equal(provider.calls(), calls);

  /** The same row, steps, counts and evidence in `pool` as in the plant now, before anyone signs in. */
  async function verify(pool: Pool) {
    const [was, now] = [await storedAt(h.appPool), await storedAt(pool)];
    assert.deepEqual(now, was);
    assert.deepEqual([now.person_id, now.site_id], [h.admin, site]);
    assert.deepEqual(Object.keys(now.links), [
      "data",
      "people",
      "close",
      "report",
    ]);
    assert.partialDeepStrictEqual(now.links, {
      close: { id: order, status: "closed" },
      report: { id: report, name: "FW Mill backlog" },
    });
    assert.deepEqual(await sourcesAt(pool, suggestion as FirstWeekSuggestion), {
      sources: suggestion?.sources,
      assets: suggestion?.assets,
    });
    const [source, copy] = [
      await lookAt(h.appPool, h.admin),
      await lookAt(pool, h.admin),
    ];
    assert.deepEqual(copy.steps, source.steps);
    quiet();
  }

  /**
   * The restored list in use. Nothing is asked of either provider until the
   * first Admin opens the list again, and then the question is a new one.
   */
  async function replay(
    pool: Pool,
    password: string,
    receiver: LoopbackProvider,
  ) {
    const asked = receiver.calls();
    const questions = receiver.sent.length;
    const silent = () => {
      quiet();
      assert.equal(receiver.calls(), asked);
    };
    const restored = humAt(pool, receiver);
    const signed = await restored.api.auth.signIn({
      email: "ada@example.test",
      password,
      client: "phone",
      device_id: randomUUID(),
    });
    assert.ok(signed.ok);
    const ada = restored.as(signed.token);
    const read = async () => parseFirstWeek(await ada("GET", "/first-week"));
    const list = await read();
    assert.ok(list.hidden, "the list is not shown as new");
    assert.notEqual(list.install, install);
    const kept = await storedAt(pool);

    // A choice a page made on the old Hum changes nothing here.
    for (const [method, path, body] of [
      ["PUT", "visibility", { hidden: false }],
      ["PUT", "steps/pms", { skipped: false }],
      ["PUT", "steps/labels", { skipped: true }],
      ["PUT", "completion-seen", {}],
      ["POST", "report-opened", { site_id: site, report_id: report }],
    ] as const)
      assert.deepEqual(
        await ada(method, `/first-week/${path}`, { install, ...body }, 409),
        { error: "install_changed" },
        path,
      );
    assert.deepEqual(await storedAt(pool), kept);
    assert.deepEqual(await ada(...SUGGEST), NOTHING);

    // The other Admin gets in by a new link, and still owns no list.
    const reset = await restored.api.people.issueLink(h.admin, lia);
    assert.ok("link" in reset, JSON.stringify(reset));
    const second = await restored.api.people.useLink(
      reset.link.token,
      password,
      "phone",
      randomUUID(),
    );
    assert.ok(second.ok);
    const liaCall = restored.as(second.token);
    const refused = async () => {
      assert.deepEqual(
        await liaCall("GET", "/first-week", undefined, 404),
        NOT_FOUND,
      );
      assert.deepEqual(await liaCall(...SUGGEST, 404), NOT_FOUND);
      assert.deepEqual(
        await liaCall(
          "PUT",
          "/first-week/visibility",
          { install: list.install, hidden: false },
          404,
        ),
        NOT_FOUND,
      );
    };
    await refused();

    // Each client reads the settings it knows of, and none of that asks the AI.
    const rows = async (path: string) => {
      const { features } = (await ada("GET", `/sites/${site}${path}`)) as {
        features: { feature: string; on: boolean }[];
      };
      return Object.fromEntries(features.map((row) => [row.feature, row.on]));
    };
    const current = await rows(aiAcceptancePath);
    assert.equal(Object.keys(current).length, 14);
    assert.deepEqual(
      [
        current.import_matching,
        current.rule_drafts,
        current.first_week_suggestions,
        current.approver_brief,
      ],
      [false, true, true, true],
    );
    assert.equal(Object.keys(await rows("/ai-acceptance")).length, 10);
    silent();

    await ada("PUT", "/first-week/visibility", {
      install: list.install,
      hidden: false,
    });
    await refused();
    silent();

    // The old answer didn't come along: Hum asks once more, about these records.
    const again = parseFirstWeekSuggestion(await ada(...SUGGEST));
    assert.ok(again && suggestion);
    assert.deepEqual(words(again), words(suggestion));
    assert.ok(again.written_at > suggestion.written_at);
    assert.deepEqual(receiver.sent.slice(-1), provider.sent);
    assert.deepEqual(parseFirstWeekSuggestion(await ada(...SUGGEST)), again);
    assert.equal(receiver.calls(), asked + 1);
    assert.deepEqual(
      withoutInstall(await read()),
      { ...withoutInstall(list), hidden: false },
      "a suggestion moves no step",
    );

    // With AI off the list keeps its steps and counts, without a suggestion.
    // Opening the settings checks that the provider answers; it asks nothing.
    const settings = await restored.api.ai?.view(h.admin, site);
    assert.ok(settings && !("error" in settings));
    // One question and one health check, and nothing more once AI is off.
    const checkedOnce = () => assert.equal(receiver.calls(), asked + 2);
    checkedOnce();
    const off = await restored.api.ai?.setProvider(h.admin, site, true, {
      version: settings.version,
      mode: "off",
    });
    assert.ok(off && !("error" in off), JSON.stringify(off));
    assert.deepEqual(await ada(...SUGGEST), NOTHING);
    assert.deepEqual(withoutInstall(await read()), {
      ...withoutInstall(list),
      hidden: false,
    });
    assert.equal(receiver.sent.length, questions + 1);
    checkedOnce();
    quiet();
  }

  // `hidden`: when the suggestion was written, which no file of a package may hold.
  return { week, verify, replay, quiet, hidden: [suggestion.written_at] };
}
