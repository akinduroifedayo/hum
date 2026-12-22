import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogChange,
  type BacklogChangeAnswer,
  compareBacklog,
  labourTotal,
  parseBacklogCauseAnswer,
  parseBacklogChange,
  type Role,
} from "@hum/session";
import { parseAiConfig } from "../src/ai.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Who = Role | "Outsider";
const WHO: Who[] = ["Planner", "Manager", "Viewer", "Requester", "Outsider"];

let h: SyncHarness;
const people = new Map<Who, { id: string; token: string }>();
const person = (who: Who) => people.get(who)?.id ?? "";

const provider = {
  sent: [] as string[],
  answer: { causes: [] } as unknown,
};

async function call(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  token = people.get(who)?.token ?? "",
) {
  const res = await h.app.request(path, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

const base = (site: string) => `/api/sites/${site}/backlog`;

async function read(
  who: Who,
  site: string,
  from: string,
  token?: string,
): Promise<BacklogChangeAnswer> {
  const res = await call(
    who,
    "GET",
    `${base(site)}/change?from=${encodeURIComponent(from)}`,
    undefined,
    token,
  );
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return parseBacklogChange(res.data);
}

function compared(answer: BacklogChangeAnswer): BacklogChange {
  assert.equal(answer.before.state, "available");
  return compareBacklog(
    answer.before as Extract<typeof answer.before, { state: "available" }>,
    answer.after,
  );
}

const lines = (change: BacklogChange) =>
  change.attribution.state === "withheld"
    ? null
    : Object.fromEntries(
        change.attribution.places.map((p) => [
          p.path.at(-1)?.name,
          [p.before, p.after],
        ]),
      );

async function instantBetweenWrites(): Promise<string> {
  await wait(5);
  const at = new Date().toISOString();
  await wait(5);
  return at;
}

async function newSite(name: string) {
  const site = (await h.createSite(name, [])).id;
  return withActor(h.appPool, h.admin, async (tx) => {
    for (const who of WHO)
      if (who !== "Outsider")
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: person(who),
          roles: [who],
        });
    const line = async (placeName: string) => {
      const location = await createRecord(tx, "location", {
        site_id: site,
        name: placeName,
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name: `Filler on ${placeName}`,
      });
      return { location: location.id as string, asset: asset.id as string };
    };
    return { site, line3: await line("Line 3"), line4: await line("Line 4") };
  });
}

async function makeOrders(site: string, asset: string, count: number) {
  const ids = Array.from({ length: count }, () => randomUUID());
  await withActor(h.appPool, person("Planner"), async (tx) => {
    for (const id of ids)
      await createRecord(tx, "work_order", {
        id,
        site_id: site,
        asset_id: asset,
        title: "Replace private seal",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
      });
  });
  return ids;
}

async function grown(name: string) {
  const made = await newSite(name);
  await makeOrders(made.site, made.line3.asset, 5);
  await makeOrders(made.site, made.line4.asset, 13);
  const from = await instantBetweenWrites();
  const joined = await makeOrders(made.site, made.line3.asset, 5);
  await makeOrders(made.site, made.line4.asset, 1);
  return { ...made, from, joined };
}

before(async () => {
  h = await startSyncHarness({
    ai: {
      config: parseAiConfig(
        {
          install: "cloud",
          managed: {
            id: "sample",
            label: "Sample provider",
            base_url: "https://ai.example.test",
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        },
        { HUM_AI_MANAGED_KEY: "sample-key" },
      ),
      fetch: async (_url, init) => {
        provider.sent.push(String(init?.body));
        return Response.json(provider.answer);
      },
    },
  });
  for (const who of WHO) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
beforeEach(() => {
  provider.sent = [];
  provider.answer = { causes: [] };
});
after(() => h?.close());

it("compares 18 with 24 and names Line 3 from 5 to 10, without asking the provider", async () => {
  const { site, from } = await grown("Example Change 1");
  const answer = await read("Viewer", site, from);
  const change = compared(answer);
  assert.equal(change.before.as_of, from);
  assert.deepEqual(
    [change.before.orders.length, change.after.orders.length],
    [18, 24],
  );
  assert.deepEqual(lines(change), { "Line 3": [5, 10], "Line 4": [13, 14] });
  assert.deepEqual(answer.insight, { ai: true, hidden: false, offered: true });
  assert.deepEqual(provider.sent, []);
});

it("compares exactly the two dates asked for, whatever joined since", async () => {
  const { site, line3, from } = await grown("Example Change 15");
  const to = await instantBetweenWrites();
  await makeOrders(site, line3.asset, 4);
  const res = await call(
    "Viewer",
    "GET",
    `${base(site)}/change?${new URLSearchParams({ from, to })}`,
  );
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const change = compared(parseBacklogChange(res.data));
  assert.deepEqual([change.before.as_of, change.after.as_of], [from, to]);
  assert.deepEqual(lines(change), { "Line 3": [5, 10], "Line 4": [13, 14] });
  assert.equal(
    compared(await read("Viewer", site, from)).after.orders.length,
    28,
  );
});

it("shows an asset moving off Line 3 under each date's own line", async () => {
  const { site, line3, line4 } = await newSite("Example Change 2");
  await makeOrders(site, line3.asset, 3);
  const from = await instantBetweenWrites();
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", line3.asset, { location_id: line4.location }),
  );
  const change = compared(await read("Viewer", site, from));
  assert.deepEqual([change.joined.length, change.left.length], [0, 0]);
  assert.deepEqual(lines(change), { "Line 3": [3, 0], "Line 4": [0, 3] });
});

it("keeps a dismissal across devices until the figures move, for that person only", async () => {
  const { site, line3, from } = await grown("Example Change 3");
  const seen = await read("Viewer", site, from);
  const dismiss = () =>
    call("Viewer", "PUT", `${base(site)}/dismissal`, {
      as_of: seen.after.as_of,
    });
  assert.equal((await dismiss()).status, 200);
  assert.equal((await dismiss()).status, 200);

  const other = (await h.signIn(person("Viewer"))).token;
  const again = await read("Viewer", site, from, other);
  assert.equal(again.insight.offered, false);
  assert.equal(compared(again).after.orders.length, 24);
  assert.equal((await read("Manager", site, from)).insight.offered, true);

  await makeOrders(site, line3.asset, 2);
  assert.equal((await read("Viewer", site, from)).insight.offered, false);
  await makeOrders(site, line3.asset, 1);
  assert.equal((await read("Viewer", site, from)).insight.offered, true);

  const { rows } = await h.pool.query(
    `SELECT 1 FROM audit_entry
     WHERE table_name = 'backlog_insight_dismissal' AND site_id = $1`,
    [site],
  );
  assert.equal(rows.length, 1);
});

it("offers a change that began after the dismissal", async () => {
  const { site, line3, line4, from } = await grown("Example Change 4");
  const seen = await read("Viewer", site, from);
  await call("Viewer", "PUT", `${base(site)}/dismissal`, {
    as_of: seen.after.as_of,
  });
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", line3.asset, { location_id: line4.location }),
  );
  const later = await instantBetweenWrites();
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", line3.asset, { location_id: line3.location }),
  );
  assert.equal((await read("Viewer", site, from)).insight.offered, false);
  assert.equal((await read("Viewer", site, later)).insight.offered, true);
});

it("hides Insights for one person at every site and keeps the evidence", async () => {
  const one = await grown("Example Change 5");
  const two = await grown("Example Change 6");
  const hide = (hidden: boolean) =>
    call("Manager", "PUT", `${base(one.site)}/insights`, { hidden });
  assert.equal((await hide(true)).status, 200);
  for (const { site, from } of [one, two]) {
    const answer = await read("Manager", site, from);
    assert.deepEqual(answer.insight, {
      ai: true,
      hidden: true,
      offered: false,
    });
    assert.equal(compared(answer).joined.length, 6);
  }
  assert.equal(
    (await read("Viewer", one.site, one.from)).insight.offered,
    true,
  );
  assert.equal((await hide(false)).status, 200);
  assert.equal(
    (await read("Manager", one.site, one.from)).insight.offered,
    true,
  );
});

it("discloses missing history and still lists the current jobs", async () => {
  const { site, line3 } = await newSite("Example Change 7");
  await makeOrders(site, line3.asset, 4);
  const answer = await read("Viewer", site, "2020-01-01T00:00:00Z");
  assert.partialDeepStrictEqual(answer.before, {
    state: "unavailable",
    reason: "before_history",
  });
  assert.equal(answer.after.orders.length, 4);
  assert.equal(answer.insight.offered, false);
});

async function eraseHistory(table: string, record: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "DELETE FROM audit_entry WHERE table_name = $1 AND record_id = $2",
      [table, record],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

it("withholds the lines, not the counts, when an asset's place wasn't recorded", async () => {
  const { site, line3, from } = await grown("Example Change 8");
  await eraseHistory("asset", line3.asset);
  const change = compared(await read("Viewer", site, from));
  assert.equal(change.before.orders.length, 18);
  assert.equal(lines(change), null);
});

it("keeps the counts and lines when only a crew's history is missing", async () => {
  const { site, line3 } = await newSite("Example Change 13");
  const crew = await withActor(h.appPool, h.admin, async (tx) => {
    const { id } = await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Crew A",
      member_ids: JSON.stringify([person("Planner")]),
    });
    await createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: line3.asset,
      title: "Inspect belt",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      crew_id: id,
    });
    return id as string;
  });
  const from = await instantBetweenWrites();
  await makeOrders(site, line3.asset, 1);
  await eraseHistory("site_crew", crew);

  const change = compared(await read("Viewer", site, from));
  assert.deepEqual(lines(change), { "Line 3": [1, 2] });
  const dated = await call(
    "Viewer",
    "GET",
    `${base(site)}?at=${encodeURIComponent(from)}`,
  );
  assert.partialDeepStrictEqual(dated.data, {
    state: "unavailable",
    reason: "incomplete_history",
  });
});

it("compares each date's own labour, beside the site's limits now", async () => {
  const { site, line3 } = await newSite("Example Change 14");
  const [order = ""] = await makeOrders(site, line3.asset, 1);
  const plan = async (body: Record<string, number>) => {
    const res = await call(
      "Planner",
      "PATCH",
      `/api/work-orders/${order}`,
      body,
    );
    assert.equal(res.status, 200, JSON.stringify(res.data));
  };
  await plan({ estimated_hours: 2, planned_headcount: 3 });
  const from = await instantBetweenWrites();
  await plan({ planned_headcount: 4 });
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { backlog_count_limit: 20 }),
  );

  const { before, after } = compared(await read("Viewer", site, from));
  assert.deepEqual(
    [labourTotal(before.orders), labourTotal(after.orders)],
    [
      { hours: 6, missing: 0 },
      { hours: 8, missing: 0 },
    ],
  );
  for (const { limits, definition } of [before, after]) {
    assert.deepEqual(limits, { count: 20, hours: null });
    assert.match(definition, /Labour hours are/);
  }
});

it("keeps only possible causes that the cited jobs support", async () => {
  const { site, from, joined } = await grown("Example Change 9");
  const { after: now } = await read("Viewer", site, from);
  const ask = async () => {
    const res = await call("Viewer", "POST", `${base(site)}/causes`, {
      from,
      to: now.as_of,
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    return parseBacklogCauseAnswer(res.data);
  };
  const causes = [{ kind: "shared_asset", order_ids: joined.slice(0, 2) }];
  provider.answer = { causes };
  assert.deepEqual(await ask(), { state: "answered", causes });
  assert.equal(provider.sent.length, 1);
  assert.doesNotMatch(provider.sent[0] ?? "", /private seal/);

  provider.answer = { causes: [{ kind: "operator_error", order_ids: joined }] };
  assert.deepEqual(await ask(), { state: "unavailable" });
});

it("reads a typed follow-up without asking the provider", async () => {
  const { site } = await newSite("Example Change 12");
  const ask = async (question: string) =>
    (await call("Viewer", "POST", `${base(site)}/follow-up`, { question }))
      .data;
  assert.deepEqual(await ask("show P1"), { state: "answered", levels: [1] });
  assert.deepEqual(await ask("by priority"), {
    state: "answered",
    levels: [1, 2, 3, 4],
  });
  assert.deepEqual(await ask("why did it rise?"), { state: "unsupported" });
  assert.deepEqual(provider.sent, []);
});

it("keeps every fact and sends nothing with AI off", async () => {
  const { site, from } = await grown("Example Change 10");
  await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_ai_setting", { site_id: site, mode: "off" }),
  );
  const answer = await read("Viewer", site, from);
  assert.deepEqual(answer.insight, {
    ai: false,
    hidden: false,
    offered: false,
  });
  assert.deepEqual(lines(compared(answer)), {
    "Line 3": [5, 10],
    "Line 4": [13, 14],
  });
  const asked = await call("Viewer", "POST", `${base(site)}/causes`, {
    from,
    to: answer.after.as_of,
  });
  assert.deepEqual(asked.data, { state: "ai_off" });
  const followed = await call("Viewer", "POST", `${base(site)}/follow-up`, {
    question: "show P1",
  });
  assert.deepEqual(followed.data, { state: "ai_off" });
  assert.deepEqual(provider.sent, []);
});

it("refuses everyone who can't read the site, and dates it can't use", async () => {
  const { site, from } = await grown("Example Change 11");
  const to = (await read("Viewer", site, from)).after.as_of;
  const calls = [
    ["GET", "/change", undefined],
    ["GET", `/change?${new URLSearchParams({ from, to })}`, undefined],
    ["PUT", "/dismissal", { as_of: to }],
    ["PUT", "/insights", { hidden: true }],
    ["POST", "/causes", { from, to }],
    ["POST", "/follow-up", { question: "show P1" }],
  ] as const;
  for (const [method, path, body] of calls)
    for (const who of ["Requester", "Outsider"] as const)
      assert.deepEqual(await call(who, method, `${base(site)}${path}`, body), {
        status: 404,
        data: { error: "not_found" },
      });
  for (const [method, path, body] of [
    ["GET", "/change?from=yesterday", undefined],
    ["GET", "/change?to=2999-01-01T00:00:00Z", undefined],
    [
      "GET",
      `/change?${new URLSearchParams({ from: to, to: from })}`,
      undefined,
    ],
    ["PUT", "/dismissal", { as_of: "2999-01-01T00:00:00Z" }],
    ["PUT", "/insights", { hidden: "yes" }],
    ["POST", "/causes", { from }],
    ["POST", "/causes", { from: to, to: from }],
    ["POST", "/follow-up", { question: 1 }],
  ] as const)
    assert.equal(
      (await call("Viewer", method, `${base(site)}${path}`, body)).status,
      400,
      path,
    );
  assert.deepEqual(provider.sent, []);
});
