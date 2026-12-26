import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AskAnswer,
  type AskReply,
  type AskRequest,
  type AskScope,
  openingBacklogView,
  parseAskReply,
  type Role,
} from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createAskService } from "../src/ask.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Who = Role | "Outsider";
const WHO: Who[] = ["Planner", "Viewer", "Requester", "Outsider"];

let h: SyncHarness;
let sent = 0;
const people = new Map<Who, { id: string; token: string }>();
const person = (who: Who) => people.get(who)?.id ?? "";

async function post(who: Who, site: string, body: unknown) {
  const res = await h.app.request(`/api/sites/${site}/ask`, {
    method: "POST",
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

type Ready = Extract<AskReply, { state: "ready" }>;

async function reply(
  who: Who,
  site: string,
  request: Partial<AskRequest> & { scope: AskScope },
): Promise<AskReply> {
  const res = await post(who, site, {
    access: null,
    questions: [],
    ...request,
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return parseAskReply(res.data);
}

async function ask(
  who: Who,
  site: string,
  scope: AskScope,
  ...questions: string[]
): Promise<Ready> {
  const answer = await reply(who, site, { scope, questions });
  assert.equal(answer.state, "ready");
  return answer as Ready;
}

const cited = (answer: AskAnswer | undefined) => {
  assert.equal(answer?.kind, "jobs");
  return answer?.kind === "jobs" ? answer.orders.map((o) => o.id).sort() : [];
};
const over = (
  filters: Partial<typeof openingBacklogView.filters> = {},
  from: string | null = null,
  to?: string,
): AskScope => ({
  source: "backlog",
  filters: { ...openingBacklogView.filters, ...filters },
  from,
  ...(to === undefined ? {} : { to }),
});

async function newSite(name: string) {
  const site = (await h.createSite(name, [])).id;
  return withActor(h.appPool, h.admin, async (tx) => {
    const members = new Map<Who, string>();
    for (const who of WHO)
      if (who !== "Outsider") {
        const member = await createRecord(tx, "site_member", {
          site_id: site,
          person_id: person(who),
          roles: [who],
        });
        members.set(who, member.id as string);
      }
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
    return {
      site,
      member: (who: Who) => members.get(who) ?? "",
      line3: await line("Line 3"),
      line4: await line("Line 4"),
    };
  });
}

async function makeOrder(site: string, asset: string, priority = 3) {
  const id = randomUUID();
  await withActor(h.appPool, person("Planner"), (tx) =>
    createRecord(tx, "work_order", {
      id,
      site_id: site,
      asset_id: asset,
      title: "Replace sample seal",
      work_type: "corrective",
      urgency: "normal",
      priority,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    }),
  );
  return id;
}

const setRoles = (member: string, roles: Role[]) =>
  withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member, { roles }),
  );

async function instantBetweenWrites(): Promise<string> {
  await wait(5);
  const at = new Date().toISOString();
  await wait(5);
  return at;
}

const ai = {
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
  fetch: async () => {
    sent += 1;
    return Response.json({});
  },
};

/** Asks while `race` commits a change after each attempt's snapshot has begun. */
async function askDuring(
  who: Who,
  site: string,
  request: Partial<AskRequest> & { scope: AskScope },
  race: (attempt: number) => Promise<unknown>,
) {
  const gateway = createAiGateway({ pool: h.appPool, ...ai });
  let attempts = 0;
  const service = createAskService({
    pool: h.appPool,
    gateway: {
      ...gateway,
      async ready(...asked) {
        const on = await gateway.ready(...asked);
        attempts += 1;
        await race(attempts);
        return on;
      },
    },
  });
  const answer = await service.ask(person(who), site, {
    access: null,
    questions: [],
    ...request,
  });
  return { answer, attempts };
}

const once = (change: () => Promise<unknown>) => async (attempt: number) => {
  if (attempt === 1) await change();
};

before(async () => {
  h = await startSyncHarness({ ai });
  for (const who of WHO) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
beforeEach(() => {
  sent = 0;
});
after(() => h?.close());

it("answers for one asset only, from the current jobs", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 1");
  const mine = await makeOrder(site, line3.asset);
  const other = await makeOrder(site, line4.asset);
  const question = "Which backlog jobs concern this asset?";
  const first = await ask(
    "Viewer",
    site,
    { source: "asset", id: line3.asset },
    question,
  );
  assert.match(first.names.join(), /Filler on Line 3/);
  assert.deepEqual(cited(first.answers[0]), [mine]);
  const second = await ask(
    "Viewer",
    site,
    { source: "asset", id: line4.asset },
    question,
  );
  assert.deepEqual(cited(second.answers[0]), [other]);
  assert.equal(sent, 0);
});

it("matches the records behind a location and priority filter", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 2");
  const p1 = await makeOrder(site, line3.asset, 1);
  const p3 = await makeOrder(site, line3.asset, 3);
  await makeOrder(site, line4.asset, 1);
  const onLine = await ask(
    "Viewer",
    site,
    over({ location: line3.location }),
    "show jobs",
    "show P1",
    "why did it rise?",
  );
  assert.deepEqual(onLine.names, ["Line 3"]);
  assert.deepEqual(cited(onLine.answers[0]), [p1, p3].sort());
  assert.deepEqual(cited(onLine.answers[1]), [p1]);
  assert.deepEqual(onLine.answers[2], { kind: "unsupported" });

  const both = await ask(
    "Viewer",
    site,
    over({ asset: line3.asset, priority: "1" }),
    "show jobs",
    "show P3",
  );
  assert.deepEqual(cited(both.answers[0]), [p1]);
  assert.deepEqual(cited(both.answers[1]), []);
  const none = await ask("Viewer", site, over({ priority: "4" }), "show jobs");
  assert.deepEqual(none.names, ["P4"]);
  assert.deepEqual(cited(none.answers[0]), []);
});

it("compares with the period it started from, or discloses the gap", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 3");
  await makeOrder(site, line3.asset);
  await makeOrder(site, line4.asset);
  const from = await instantBetweenWrites();
  await makeOrder(site, line3.asset);
  const before = async (at: string) => {
    const { answers } = await ask(
      "Viewer",
      site,
      over({ location: line3.location }, at),
      "show jobs",
    );
    assert.equal(cited(answers[0]).length, 2);
    return answers[0]?.kind === "jobs" ? answers[0].before : undefined;
  };
  assert.deepEqual(await before(from), { as_of: from, count: 1 });
  assert.equal((await before("2020-01-01T00:00:00Z"))?.count, null);
});

it("answers a dated scope on both its dates, whatever changed since", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 23");
  const planner = person("Planner");
  const first = await makeOrder(site, line3.asset);
  await makeOrder(site, line4.asset);
  const from = await instantBetweenWrites();
  const second = await makeOrder(site, line3.asset);
  const to = await instantBetweenWrites();
  const later = await makeOrder(site, line3.asset);
  await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query(
      "SELECT set_config('hum.reason', 'Sample reason', true)",
    );
    await updateRecord(tx, "work_order", first, {
      priority: 1,
      lead_id: planner,
    });
  });

  const onLine3 = { location: line3.location };
  const questions = ["show jobs", "show P1"];
  const dated = await ask(
    "Viewer",
    site,
    over(onLine3, from, to),
    ...questions,
  );
  assert.equal(dated.as_of, to);
  assert.deepEqual(cited(dated.answers[0]), [first, second].sort());
  assert.deepEqual(cited(dated.answers[1]), []);
  assert.partialDeepStrictEqual(dated.answers[0], {
    before: { as_of: from, count: 1 },
  });

  const now = await ask("Viewer", site, over(onLine3, from), ...questions);
  assert.ok(now.as_of > to);
  assert.deepEqual(cited(now.answers[0]), [first, second, later].sort());
  assert.deepEqual(cited(now.answers[1]), [first]);

  const assigned = { assignee: planner };
  const unnamed = await ask(
    "Viewer",
    site,
    over(assigned, null, to),
    "show jobs",
  );
  assert.deepEqual(cited(unnamed.answers[0]), []);
  assert.doesNotMatch(unnamed.names.join(), /Sample Planner/);
  const named = await ask("Viewer", site, over(assigned), "show jobs");
  assert.deepEqual(cited(named.answers[0]), [first]);
  assert.deepEqual(named.names, ["Sample Planner"]);
  assert.equal(sent, 0);
});

it("matches an asset and priority filter on both dates of a change", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 27");
  const first = await makeOrder(site, line3.asset, 1);
  const from = await instantBetweenWrites();
  const second = await makeOrder(site, line3.asset, 1);
  await makeOrder(site, line3.asset, 3);
  await makeOrder(site, line4.asset, 1);
  const to = await instantBetweenWrites();
  await makeOrder(site, line3.asset, 1);

  const { names, as_of, answers } = await ask(
    "Viewer",
    site,
    over({ asset: line3.asset, priority: "1" }, from, to),
    "show jobs",
  );
  assert.match(names.join(), /Filler on Line 3,P1$/);
  assert.equal(as_of, to);
  assert.deepEqual(cited(answers[0]), [first, second].sort());
  assert.partialDeepStrictEqual(answers[0], {
    before: { as_of: from, count: 1 },
  });
});

it("can't answer as of a time before the site's records", async () => {
  const { site, line3 } = await newSite("Example Ask 24");
  await makeOrder(site, line3.asset);
  const { answers } = await ask(
    "Viewer",
    site,
    over({}, null, "2020-01-01T00:00:00.000Z"),
    "show jobs",
  );
  assert.deepEqual(answers, [{ kind: "unavailable" }]);
});

it("opens a dated scope only with access now, and only at its own site", async () => {
  const here = await newSite("Example Ask 25");
  const there = await newSite("Example Ask 26");
  await makeOrder(here.site, here.line3.asset);
  const to = await instantBetweenWrites();
  const refused = { status: 404, data: { error: "not_found" } };
  assert.deepEqual(
    await post("Viewer", here.site, {
      scope: over({ location: there.line3.location }, null, to),
      access: null,
      questions: ["show jobs"],
    }),
    refused,
  );
  const scope = over({}, null, to);
  const { access } = await ask("Viewer", here.site, scope, "show jobs");
  const again = { scope, access, questions: ["show jobs"] };
  await setRoles(here.member("Viewer"), ["Requester"]);
  assert.deepEqual(await post("Viewer", here.site, again), refused);
  await setRoles(here.member("Viewer"), ["Viewer"]);
  assert.deepEqual(await reply("Viewer", here.site, again), {
    state: "changed",
  });
});

it("answers about a job, or its asset when asked", async () => {
  const { site, line3 } = await newSite("Example Ask 4");
  const job = await makeOrder(site, line3.asset);
  const beside = await makeOrder(site, line3.asset);
  const { answers } = await ask(
    "Viewer",
    site,
    { source: "work_order", id: job },
    "show this job",
    "which jobs concern this asset?",
  );
  assert.deepEqual(cited(answers[0]), [job]);
  assert.deepEqual(cited(answers[1]), [job, beside].sort());
});

it("proposes a linked follow-up to a Planner and writes nothing", async () => {
  const { site, line3 } = await newSite("Example Ask 5");
  const job = await makeOrder(site, line3.asset);
  const written = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*) FROM work_order WHERE site_id = $1) AS orders,
           (SELECT count(*) FROM audit_entry WHERE site_id = $1) AS entries`,
        [site],
      )
    ).rows[0];
  const before = await written();
  const scope: AskScope = { source: "work_order", id: job };
  const question = "Draft a follow-up: Check the sample seal again";
  const [answer] = (await ask("Planner", site, scope, question)).answers;
  assert.partialDeepStrictEqual(answer, {
    kind: "draft",
    draft: {
      source: { id: job, title: "Replace sample seal" },
      title: "Check the sample seal again",
      asset_id: line3.asset,
      location_id: null,
    },
  });
  assert.deepEqual((await ask("Viewer", site, scope, question)).answers, [
    { kind: "not_allowed" },
  ]);
  assert.deepEqual(await written(), before);
  assert.equal(sent, 0);
});

it("ends a thread after a same-site role change, even one put back", async () => {
  const { site, line3, member } = await newSite("Example Ask 6");
  await makeOrder(site, line3.asset);
  const scope = over({ location: line3.location });
  const { access } = await ask("Viewer", site, scope, "show jobs");
  const again = () =>
    reply("Viewer", site, { scope, access, questions: ["show jobs"] });
  assert.equal((await again()).state, "ready");

  await setRoles(member("Viewer"), ["Viewer", "Technician"]);
  assert.deepEqual(await again(), { state: "changed" });
  await setRoles(member("Viewer"), ["Viewer"]);
  assert.deepEqual(await again(), { state: "changed" });
  assert.deepEqual(await reply("Viewer", site, { scope, access }), {
    state: "changed",
  });
});

it("gives a removed reader nothing, not even the label", async () => {
  const { site, line3, member } = await newSite("Example Ask 7");
  const scope = over({ location: line3.location });
  const { access } = await ask("Viewer", site, scope);
  await setRoles(member("Viewer"), ["Requester"]);
  assert.deepEqual(
    await post("Viewer", site, { scope, access, questions: [] }),
    { status: 404, data: { error: "not_found" } },
  );
});

it("delivers nothing to a reader removed while the answer is read", async () => {
  const { site, line3, member } = await newSite("Example Ask 13");
  await makeOrder(site, line3.asset);
  const { answer } = await askDuring(
    "Viewer",
    site,
    { scope: over({ location: line3.location }), questions: ["show jobs"] },
    once(() => setRoles(member("Viewer"), ["Requester"])),
  );
  assert.deepEqual(answer, { error: "not_found" });
});

it("ends a thread whose rights change and return while the answer is read", async () => {
  const { site, line3, member } = await newSite("Example Ask 14");
  const scope = over({ location: line3.location });
  const { access } = await ask("Viewer", site, scope);
  const { answer } = await askDuring(
    "Viewer",
    site,
    { scope, access },
    once(async () => {
      await setRoles(member("Viewer"), ["Requester"]);
      await setRoles(member("Viewer"), ["Viewer"]);
    }),
  );
  assert.deepEqual(answer, { state: "changed" });
});

it("withdraws a draft when planning rights go while it is read", async () => {
  const { site, line3, member } = await newSite("Example Ask 15");
  const job = await makeOrder(site, line3.asset);
  const { answer } = await askDuring(
    "Planner",
    site,
    {
      scope: { source: "work_order", id: job },
      questions: ["Draft a follow-up: Check the sample seal again"],
    },
    once(() => setRoles(member("Planner"), ["Viewer"])),
  );
  assert.partialDeepStrictEqual(answer, {
    state: "ready",
    answers: [{ kind: "not_allowed" }],
  });
});

it("delivers nothing once AI is turned off while the answer is read", async () => {
  const { site, line3 } = await newSite("Example Ask 16");
  const { answer } = await askDuring(
    "Viewer",
    site,
    { scope: { source: "asset", id: line3.asset }, questions: ["show jobs"] },
    once(() =>
      withActor(h.appPool, h.admin, (tx) =>
        createRecord(tx, "site_ai_setting", { site_id: site, mode: "off" }),
      ),
    ),
  );
  assert.deepEqual(answer, { state: "ai_off" });
});

it("answers from sources changed while it was read, not the old ones", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 17");
  await makeOrder(site, line3.asset);
  const { answer, attempts } = await askDuring(
    "Viewer",
    site,
    { scope: over({ location: line3.location }), questions: ["show jobs"] },
    once(() =>
      withActor(h.appPool, h.admin, async (tx) => {
        await updateRecord(tx, "asset", line3.asset, {
          location_id: line4.location,
        });
        await updateRecord(tx, "location", line3.location, { name: "Line 3A" });
      }),
    ),
  );
  assert.equal(attempts, 2);
  assert.partialDeepStrictEqual(answer, { state: "ready", names: ["Line 3A"] });
  assert.deepEqual(cited((answer as Ready).answers[0]), []);
});

it("includes a job made in scope while the answer is read", async () => {
  const { site, line3 } = await newSite("Example Ask 19");
  const first = await makeOrder(site, line3.asset);
  for (const [scope, question] of [
    [over({ location: line3.location }), "show jobs"],
    [{ source: "asset", id: line3.asset }, "show jobs"],
    [{ source: "work_order", id: first }, "which jobs concern this asset?"],
  ] satisfies [AskScope, string][]) {
    const { answers } = await ask("Viewer", site, scope, question);
    const before = cited(answers[0]);
    let joined = "";
    const { answer, attempts } = await askDuring(
      "Viewer",
      site,
      { scope, questions: [question] },
      once(async () => {
        joined = await makeOrder(site, line3.asset);
      }),
    );
    assert.equal(attempts, 2, scope.source);
    assert.deepEqual(
      cited((answer as Ready).answers[0]),
      [...before, joined].sort(),
    );
  }
});

it("includes an existing job that starts to match while the answer is read", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 20");
  const planner = person("Planner");
  const change = (table: string, id: string, fields: Record<string, unknown>) =>
    withActor(h.appPool, h.admin, async (tx) => {
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Sample reason', true)",
      );
      await updateRecord(tx, table, id, fields);
    });
  const crew = await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_crew", {
      site_id: site,
      name: "Sample crew",
      member_ids: JSON.stringify([planner]),
    }),
  );
  const raised = await makeOrder(site, line3.asset);
  const asked = await makeOrder(site, line3.asset);
  const led = await makeOrder(site, line3.asset);
  const crewed = await makeOrder(site, line3.asset);
  const elsewhere = await makeOrder(site, line4.asset);

  const joins = async (
    scope: AskScope,
    question: string,
    job: string,
    race: () => Promise<unknown>,
  ) => {
    const { answers } = await ask("Viewer", site, scope, question);
    const before = cited(answers[0]);
    assert.ok(!before.includes(job));
    const { answer, attempts } = await askDuring(
      "Viewer",
      site,
      { scope, questions: [question] },
      once(race),
    );
    assert.equal(attempts, 2);
    assert.deepEqual(
      cited((answer as Ready).answers[0]),
      [...before, job].sort(),
    );
  };

  await joins(over({ priority: "1" }), "show jobs", raised, () =>
    change("work_order", raised, { priority: 1 }),
  );
  await joins(over(), "show P2", asked, () =>
    change("work_order", asked, { priority: 2 }),
  );
  await joins(over({ assignee: planner }), "show jobs", led, () =>
    change("work_order", led, { lead_id: planner }),
  );
  await joins(over({ assignee: planner }), "show jobs", crewed, () =>
    change("work_order", crewed, { crew_id: crew.id }),
  );
  const onLine3 = over({ location: line3.location });
  await joins(onLine3, "show jobs", elsewhere, () =>
    change("location", line4.location, { parent_id: line3.location }),
  );
  await change("location", line4.location, { parent_id: null });
  await joins(onLine3, "show jobs", elsewhere, () =>
    change("asset", line4.asset, { location_id: line3.location }),
  );
});

it("doesn't start over for a job made outside what was asked", async () => {
  const { site, line3, line4 } = await newSite("Example Ask 21");
  const other = await newSite("Example Ask 22");
  const p1 = await makeOrder(site, line3.asset, 1);
  const { answer, attempts } = await askDuring(
    "Viewer",
    site,
    { scope: over({ location: line3.location }), questions: ["show P1"] },
    once(async () => {
      await makeOrder(site, line4.asset, 1);
      await makeOrder(site, line3.asset, 3);
      await makeOrder(other.site, other.line3.asset, 1);
    }),
  );
  assert.equal(attempts, 1);
  assert.deepEqual(cited((answer as Ready).answers[0]), [p1]);
});

it("delivers no part of an answer whose sources never settle", async () => {
  const { site, line3 } = await newSite("Example Ask 18");
  const { answer } = await askDuring(
    "Viewer",
    site,
    { scope: over({ location: line3.location }) },
    (attempt) =>
      withActor(h.appPool, h.admin, (tx) =>
        updateRecord(tx, "location", line3.location, {
          name: `Line 3 take ${attempt}`,
        }),
      ),
  );
  assert.deepEqual(answer, { error: "records_changed" });
});

it("stops with AI off, and ends the old thread once it is back on", async () => {
  const { site, line3 } = await newSite("Example Ask 8");
  const scope: AskScope = { source: "asset", id: line3.asset };
  const { access } = await ask("Viewer", site, scope);
  const setting = await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_ai_setting", { site_id: site, mode: "off" }),
  );
  assert.deepEqual(await reply("Viewer", site, { scope, access }), {
    state: "ai_off",
  });
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_ai_setting", setting.id as string, { mode: "on" }),
  );
  assert.deepEqual(await reply("Viewer", site, { scope, access }), {
    state: "changed",
  });
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_ai_setting", setting.id as string, {
      features: { ask_hum: false },
    }),
  );
  assert.deepEqual(await reply("Viewer", site, { scope }), { state: "ai_off" });
  assert.equal(sent, 0);
});

it("never names another site's record", async () => {
  const here = await newSite("Example Ask 9");
  const there = await newSite("Example Ask 10");
  const job = await makeOrder(there.site, there.line3.asset);
  for (const scope of [
    { source: "asset", id: there.line3.asset },
    { source: "work_order", id: job },
    { source: "asset", id: randomUUID() },
    over({ location: there.line3.location }),
    over({ asset: there.line3.asset }),
  ] satisfies AskScope[])
    assert.deepEqual(
      await post("Viewer", here.site, { scope, access: null, questions: [] }),
      { status: 404, data: { error: "not_found" } },
      JSON.stringify(scope),
    );
  const { names } = await ask(
    "Viewer",
    here.site,
    over({ assignee: person("Outsider") }),
  );
  assert.doesNotMatch(names.join(), /Sample Outsider/);
});

it("never names an asset an undone import kept", async () => {
  const { site, line3 } = await newSite("Undone plant");
  const scope: AskScope = { source: "asset", id: line3.asset };
  assert.equal((await ask("Viewer", site, scope)).names.length, 1);
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", line3.asset, { undone_at: new Date() }),
  );
  for (const each of [scope, over({ asset: line3.asset })])
    assert.deepEqual(
      await post("Viewer", site, { scope: each, questions: [], access: null }),
      { status: 404, data: { error: "not_found" } },
    );
});

it("refuses people who can't read the site before reading the question", async () => {
  const { site } = await newSite("Example Ask 11");
  for (const who of ["Requester", "Outsider"] as const)
    for (const body of [
      { scope: over(), access: null, questions: ["show jobs"] },
      { scope: "anything" },
    ])
      assert.deepEqual(await post(who, site, body), {
        status: 404,
        data: { error: "not_found" },
      });
});

it("refuses a request it can't read whole", async () => {
  const { site, line3 } = await newSite("Example Ask 12");
  const scope = over();
  for (const body of [
    {},
    { scope, access: null },
    { scope, access: null, questions: [1] },
    { scope: over({}, "yesterday"), access: null, questions: [] },
    { scope: over({}, "2999-01-01T00:00:00Z"), access: null, questions: [] },
    ...["2999-01-01T00:00:00Z", "2026-02-30T00:00:00Z", "2026-01-01"].map(
      (to) => ({ scope: over({}, null, to), access: null, questions: [] }),
    ),
    {
      scope: over({}, "2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z"),
      access: null,
      questions: [],
    },
    { scope: { source: "pump", id: line3.asset }, access: null, questions: [] },
  ])
    assert.equal(
      (await post("Viewer", site, body)).status,
      400,
      JSON.stringify(body),
    );
});
