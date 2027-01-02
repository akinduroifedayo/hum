// Ask Hum about the selected backlog (#1828). Every count is compared with the
// Backlog page's own read of the same filters. No model is called.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AskAnswer,
  type AskReply,
  type AskRequest,
  type AskScope,
  askAnswerText,
  askBacklogScope,
  askBacklogView,
  askClearedScope,
  askSelectionQuestions,
  type BacklogFilters,
  type BacklogOrder,
  backlogReport,
  labourTotal,
  openingBacklogView,
  parseAskReply,
  parseBacklog,
  type Role,
  roles,
} from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createAskService } from "../src/ask.ts";
import {
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const { inspect, clear } = askSelectionQuestions;
const ZONE = "America/Chicago";

let h: SyncHarness;
let sent = 0;
const people = new Map<string, { id: string; token: string }>();
const person = (who: string) => people.get(who)?.id ?? "";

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

before(async () => {
  h = await startSyncHarness({ ai });
  for (const who of [...roles, "Lead", "Mate", "Outsider"]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
beforeEach(() => {
  sent = 0;
});
// Nothing here may reach a provider.
afterEach(() => {
  assert.equal(sent, 0);
});
after(async () => {
  assert.equal(sent, 0);
  await h?.close();
});

async function newSite(name: string) {
  const site = (await h.createSite(name, [])).id;
  return withActor(h.appPool, h.admin, async (tx) => {
    const members = new Map<string, string>();
    for (const who of [...roles, "Lead", "Mate"]) {
      const member = await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(who),
        roles: [
          (roles as readonly string[]).includes(who) ? who : "Technician",
        ],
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
    const crew = await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Crew A",
      member_ids: JSON.stringify([person("Lead"), person("Mate")]),
    });
    return {
      site,
      member: (who: string) => members.get(who) ?? "",
      crew: crew.id as string,
      line3: await line("Line 3"),
      line4: await line("Line 4"),
    };
  });
}

async function makeOrder(
  site: string,
  asset: string,
  plan: Record<string, unknown> = {},
) {
  const id = randomUUID();
  await withActor(h.appPool, person("Planner"), (tx) =>
    createRecord(tx, "work_order", {
      id,
      site_id: site,
      asset_id: asset,
      title: "Replace sample seal",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      ...plan,
    }),
  );
  return id;
}

const scopeOf = (
  filters: Partial<BacklogFilters> = {},
  to?: string,
): AskScope => ({
  source: "backlog",
  filters: { ...openingBacklogView.filters, ...filters },
  from: null,
  ...(to === undefined ? {} : { to }),
});

async function post(who: string, site: string, body: unknown) {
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

async function reply(
  who: string,
  site: string,
  request: Partial<AskRequest> & { scope: AskScope },
): Promise<AskReply> {
  const { status, data } = await post(who, site, {
    access: null,
    questions: [],
    ...request,
  });
  assert.equal(status, 200, JSON.stringify(data));
  return parseAskReply(data);
}

type Ready = Extract<AskReply, { state: "ready" }>;
type Jobs = Extract<AskAnswer, { kind: "jobs" }>;

async function ask(
  who: string,
  site: string,
  scope: AskScope,
  question: string,
): Promise<{ ready: Ready; jobs: Jobs; said: string }> {
  const ready = await reply(who, site, { scope, questions: [question] });
  assert.ok(ready.state === "ready", JSON.stringify(ready));
  const [jobs] = ready.answers;
  assert.ok(jobs?.kind === "jobs", JSON.stringify(jobs));
  return { ready, jobs, said: askAnswerText(jobs, ready.as_of, ZONE) };
}

/** The Backlog page's own orders for these filters, by its own route and rules. */
async function manual(
  who: string,
  site: string,
  filters: Partial<BacklogFilters>,
  at?: string,
) {
  const res = await h.app.request(
    `/api/sites/${site}/backlog${at ? `?at=${encodeURIComponent(at)}` : ""}`,
    { headers: h.bearer(people.get(who)?.token ?? "") },
  );
  assert.equal(res.status, 200);
  const { orders } = parseBacklog(await res.json());
  const view = {
    ...openingBacklogView,
    filters: { ...openingBacklogView.filters, ...filters },
  };
  return { all: orders, shown: backlogReport(orders, view).orders };
}
const ids = (orders: readonly BacklogOrder[]) => orders.map((o) => o.id).sort();

const setAi = (site: string, mode: "on" | "off", setting?: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    setting
      ? updateRecord(tx, "site_ai_setting", setting, { mode })
      : createRecord(tx, "site_ai_setting", { site_id: site, mode }),
  );
const change = (table: "work_order", id: string, to: Record<string, unknown>) =>
  withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query(
      "SELECT set_config('hum.reason', 'Sample reason', true)",
    );
    await updateRecord(tx, table, id, to);
  });

/** One job on Line 3 reached three ways, two with no estimate, and others outside. */
async function difficult(name: string) {
  const made = await newSite(name);
  const { site, line3, line4, crew } = made;
  const lead = { lead_id: person("Lead") };
  const estimate = { estimated_hours: 2, planned_headcount: 3 };
  const everyWay = await makeOrder(site, line3.asset, {
    ...lead,
    crew_id: crew,
    assignee_ids: JSON.stringify([person("Mate")]),
  });
  const crewOnly = await makeOrder(site, line3.asset, {
    crew_id: crew,
    ...estimate,
  });
  const leadOnly = await makeOrder(site, line3.asset, {
    ...lead,
    estimated_hours: 4,
  });
  const otherPriority = await makeOrder(site, line3.asset, {
    ...lead,
    ...estimate,
    priority: 1,
  });
  const nobody = await makeOrder(site, line3.asset, estimate);
  const elsewhere = await makeOrder(site, line4.asset, {
    ...lead,
    ...estimate,
  });
  const filters = {
    location: line3.location,
    priority: "3",
    assignee: person("Lead"),
  };
  return {
    ...made,
    filters,
    matching: [everyWay, crewOnly, leadOnly].sort(),
    everyWay,
    leadOnly,
    crewOnly,
    otherPriority,
    nobody,
    elsewhere,
  };
}

it("inspects a combined selection: filters, date, what is left out and why", async () => {
  const { site, filters, matching } = await difficult("Example Selection 1");
  const { ready, jobs, said } = await ask(
    "Planner",
    site,
    scopeOf(filters),
    inspect,
  );
  const page = await manual("Planner", site, filters, ready.as_of);
  // Matched as lead and through the crew, and still counted once.
  assert.deepEqual(ids(jobs.orders), matching);
  assert.deepEqual(ids(jobs.orders), ids(page.shown));
  assert.deepEqual(jobs.selection, {
    filters: [
      { field: "location", name: "Line 3" },
      { field: "priority", name: "P3" },
      { field: "assignee", name: "Sample Lead" },
    ],
    total: page.all.length,
    dated: false,
    cleared: false,
  });
  assert.equal(labourTotal(page.shown).missing, 2);
  assert.match(said, /^.*Line 3.*P3.*Sample Lead.*\n3 matching/);
  assert.match(said, /3 more work orders in Backlog/);
  assert.match(said, /2 of the matching work orders have no complete estimate/);
});

it("counts what the Backlog page counts, for every filter and every role", async () => {
  const { site, filters, line3 } = await difficult("Example Selection 2");
  const choices: Partial<BacklogFilters>[] = [
    {},
    { asset: line3.asset },
    { location: filters.location },
    { priority: "3" },
    { priority: "4" },
    { assignee: filters.assignee },
    { assignee: person("Mate"), priority: "3" },
    filters,
  ];
  for (const role of roles) {
    if (role === "Requester") continue;
    for (const each of choices) {
      const { ready, jobs } = await ask(role, site, scopeOf(each), inspect);
      const page = await manual(role, site, each, ready.as_of);
      const about: string = `${role} ${JSON.stringify(each)}`;
      assert.deepEqual(ids(jobs.orders), ids(page.shown), about);
      assert.equal(jobs.selection?.total, page.all.length, about);
    }
  }
});

it("gives a person who can't read Backlog no count, name or exclusion", async () => {
  const { site, filters } = await difficult("Example Selection 3");
  for (const who of ["Requester", "Outsider"])
    for (const question of [inspect, clear])
      assert.deepEqual(
        await post(who, site, {
          scope: scopeOf(question === clear ? {} : filters),
          access: null,
          questions: [question],
        }),
        { status: 404, data: { error: "not_found" } },
      );
  const res = await h.app.request(`/api/sites/${site}/backlog`, {
    headers: h.bearer(people.get("Requester")?.token ?? ""),
  });
  assert.equal(res.status, 404);
});

it("never counts another site's jobs among those left out", async () => {
  const here = await difficult("Example Selection 4");
  const there = await difficult("Example Selection 5");
  const { jobs } = await ask(
    "Viewer",
    here.site,
    scopeOf({ priority: "1" }),
    inspect,
  );
  assert.equal(jobs.selection?.total, 6);
  assert.deepEqual(
    await post("Viewer", here.site, {
      scope: scopeOf({ location: there.line3.location }),
      access: null,
      questions: [inspect],
    }),
    { status: 404, data: { error: "not_found" } },
  );
});

it("gives back the whole Backlog once cleared", async () => {
  const { site } = await difficult("Example Selection 6");
  const { ready, jobs, said } = await ask("Viewer", site, scopeOf(), clear);
  const page = await manual("Viewer", site, {}, ready.as_of);
  assert.equal(page.all.length, 6);
  assert.deepEqual(ids(jobs.orders), ids(page.all));
  assert.deepEqual(ready.names, []);
  assert.deepEqual(jobs.selection, {
    filters: [],
    total: 6,
    dated: false,
    cleared: true,
  });
  assert.match(said, /No filters are on in this conversation/);
});

it("doesn't claim to have cleared filters the request still carries", async () => {
  const { site, filters } = await difficult("Example Selection 7");
  const { answers } = (await reply("Viewer", site, {
    scope: scopeOf(filters),
    questions: [clear],
  })) as Ready;
  assert.deepEqual(answers, [{ kind: "unsupported" }]);
});

it("follows records that change between turns, as the page does", async () => {
  const { site, filters, crew, crewOnly, everyWay, nobody } = await difficult(
    "Example Selection 8",
  );
  const scope = scopeOf(filters);
  const turn = async () => {
    const found = await ask("Planner", site, scope, inspect);
    const page = await manual("Planner", site, filters, found.ready.as_of);
    assert.deepEqual(ids(found.jobs.orders), ids(page.shown));
    assert.equal(found.jobs.selection?.total, page.all.length);
    return [page.shown.length, page.all.length];
  };
  const first = await ask("Planner", site, scope, inspect);
  assert.deepEqual(await turn(), [3, 6]);

  await change("work_order", nobody, { lead_id: person("Lead") });
  assert.deepEqual(await turn(), [4, 6]);
  await change("work_order", everyWay, {
    estimated_hours: 1,
    planned_headcount: 1,
  });
  const { said } = await ask("Planner", site, scope, inspect);
  assert.match(said, /1 of the matching work orders has no complete estimate/);
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_crew", crew, {
      member_ids: JSON.stringify([person("Mate")]),
    }),
  );
  // Off the crew: the job it alone gave them goes, the one they lead stays.
  const { jobs } = await ask("Planner", site, scope, inspect);
  assert.ok(!ids(jobs.orders).includes(crewOnly));
  assert.ok(ids(jobs.orders).includes(everyWay));
  assert.deepEqual(await turn(), [3, 6]);

  // The first answer's own time still gives its own count.
  const then = await ask(
    "Planner",
    site,
    scopeOf(filters, first.ready.as_of),
    inspect,
  );
  assert.deepEqual(ids(then.jobs.orders), ids(first.jobs.orders));
  assert.equal(then.jobs.selection?.dated, true);
  assert.match(then.said, /Later changes don’t show/);
});

it("starts over when a job outside the filters arrives while it is read", async () => {
  const { site, filters, line4 } = await difficult("Example Selection 9");
  const gateway = createAiGateway({ pool: h.appPool, ...ai });
  let attempts = 0;
  const service = createAskService({
    pool: h.appPool,
    gateway: {
      ...gateway,
      async ready(...asked) {
        const on = await gateway.ready(...asked);
        attempts += 1;
        if (attempts === 1) await makeOrder(site, line4.asset);
        return on;
      },
    },
  });
  const answer = await service.ask(person("Viewer"), site, {
    scope: scopeOf(filters),
    access: null,
    questions: [inspect],
  });
  assert.equal(attempts, 2);
  assert.partialDeepStrictEqual(answer, {
    answers: [{ selection: { total: 7 } }],
  });
});

it("keeps the page's count when AI is off, and recovers once it is on", async () => {
  const { site, filters, matching } = await difficult("Example Selection 10");
  const scope = scopeOf(filters);
  const { ready } = await ask("Planner", site, scope, inspect);
  const setting = await setAi(site, "off");
  assert.deepEqual(
    await reply("Planner", site, {
      scope: scopeOf(),
      access: ready.access,
      questions: [clear],
    }),
    { state: "ai_off" },
  );
  assert.deepEqual(
    ids((await manual("Planner", site, filters)).shown),
    matching,
  );
  await setAi(site, "on", setting.id as string);
  assert.deepEqual(
    await reply("Planner", site, { scope, access: ready.access }),
    { state: "changed" },
  );
  const { jobs } = await ask("Planner", site, scope, inspect);
  assert.deepEqual(ids(jobs.orders), matching);
});

it("ends with access lost between inspecting and clearing", async () => {
  const { site, filters, member } = await difficult("Example Selection 11");
  const { ready } = await ask("Viewer", site, scopeOf(filters), inspect);
  const setRole = (role: Role) =>
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member("Viewer"), { roles: [role] }),
    );
  const again = {
    scope: scopeOf(),
    access: ready.access,
    questions: [clear],
  };
  await setRole("Requester");
  assert.deepEqual(await post("Viewer", site, again), {
    status: 404,
    data: { error: "not_found" },
  });
  await setRole("Viewer");
  assert.deepEqual(await reply("Viewer", site, again), { state: "changed" });
});

it("answers from the actual Backlog drilldown and keeps it across turns", async () => {
  const { site, otherPriority, everyWay, leadOnly } =
    await difficult("Example Drilldown");
  const { all } = await manual("Viewer", site, {});
  for (const [listed, expected] of [
    [1, [otherPriority]],
    ["missing", [everyWay, leadOnly]],
  ] as const) {
    const view = {
      ...openingBacklogView,
      presentation: "bars" as const,
      listed,
    };
    const scope = { ...scopeOf(), listed };
    const first = await ask("Viewer", site, scope, inspect);
    const shown = backlogReport(all, view).evidence.orders;
    assert.deepEqual(ids(shown), [...expected].sort());
    assert.deepEqual(ids(first.jobs.orders), ids(shown));
    assert.equal(first.jobs.selection?.total, 6);

    const followup = await reply("Viewer", site, {
      scope,
      access: first.ready.access,
      questions: [inspect, "Which jobs are in backlog?"],
    });
    assert.equal(followup.state, "ready");
    for (const answer of followup.answers) {
      assert.equal(answer.kind, "jobs");
      assert.deepEqual(ids(answer.orders), ids(shown));
    }
  }
});

it("clears a drilldown at the same dates and can restore the report scope", async () => {
  const { site, everyWay, leadOnly } = await difficult(
    "Example Dated Drilldown",
  );
  const { ready } = await ask("Viewer", site, scopeOf(), inspect);
  const dates = { from: ready.as_of, to: ready.as_of };
  const view = { ...openingBacklogView, listed: "missing" as const };
  const selected = askBacklogScope(view, dates);
  const first = await ask("Viewer", site, selected, inspect);
  assert.deepEqual(ids(first.jobs.orders), [everyWay, leadOnly].sort());
  assert.match(first.said, /\n2 matching/);
  assert.match(first.said, /4 more work orders in Backlog/);
  const cleared = askClearedScope(selected, clear);
  assert.deepEqual(cleared, { ...scopeOf({}, ready.as_of), ...dates });
  assert.ok(cleared);
  const whole = await ask("Viewer", site, cleared, clear);
  assert.equal(whole.jobs.orders.length, 6);
  assert.equal(whole.jobs.before?.count, 6);
  assert.equal(whole.ready.as_of, dates.to);
  assert.deepEqual(askBacklogScope(view, dates), selected);
  assert.deepEqual(
    ids((await ask("Viewer", site, selected, inspect)).jobs.orders),
    ids(first.jobs.orders),
  );
});

it("rejects malformed drilldowns and checks the reader's site permissions", async () => {
  const { site } = await difficult("Example Drilldown Access");
  for (const listed of [0, 5, "1", "all", null, { ids: [] }, [1]]) {
    assert.equal(
      (
        await post("Viewer", site, {
          scope: { ...scopeOf(), listed },
          access: null,
          questions: [inspect],
        })
      ).status,
      400,
    );
  }
  assert.equal(
    (
      await post("Viewer", site, {
        scope: { ...scopeOf(), source: "reports", listed: 1 },
        access: null,
        questions: [inspect],
      })
    ).status,
    400,
  );
  for (const who of ["Requester", "Outsider"])
    assert.deepEqual(
      await post(who, site, {
        scope: { ...scopeOf(), listed: "missing" },
        access: null,
        questions: [inspect],
      }),
      { status: 404, data: { error: "not_found" } },
    );
});

it("rebuilds live drilldowns after edits and leaves the manual reference usable with AI off", async () => {
  const { site, otherPriority, everyWay, leadOnly } = await difficult(
    "Example Live Drilldown",
  );
  const bars = {
    ...openingBacklogView,
    presentation: "bars" as const,
    listed: 1 as const,
  };
  const missing = { ...openingBacklogView, listed: "missing" as const };
  const dates = { from: null };
  const urgent = askBacklogScope(bars, dates);
  const { ready } = await ask("Viewer", site, urgent, inspect);
  await change("work_order", otherPriority, { priority: 2 });
  assert.deepEqual(
    (await ask("Viewer", site, urgent, inspect)).jobs.orders,
    [],
  );
  const setting = await setAi(site, "off");
  const scope = askBacklogScope(missing, dates);
  assert.deepEqual(
    await reply("Viewer", site, { scope, questions: [inspect] }),
    { state: "ai_off" },
  );
  const { all } = await manual("Viewer", site, {});
  assert.equal(askBacklogView(bars, all).listed, null);
  assert.deepEqual(
    ids(backlogReport(all, missing).evidence.orders),
    [everyWay, leadOnly].sort(),
  );
  await setAi(site, "on", setting.id as string);
  assert.deepEqual(
    await reply("Viewer", site, { scope: urgent, access: ready.access }),
    { state: "changed" },
  );
  assert.deepEqual(
    ids((await ask("Viewer", site, scope, inspect)).jobs.orders),
    [everyWay, leadOnly].sort(),
  );
});

it("carries a difficult combined selection through period inspection, Backlog exclusions, explicit clear and a subsequent answer", async () => {
  const { site, filters, line3, nobody, otherPriority } = await difficult(
    "Example Combined Clear",
  );
  // Work orders Backlog itself leaves out: In progress, fully scheduled (day + shift), Cancelled.
  const excludedInProgress = await withActor(
    h.appPool,
    person("Lead"),
    async (tx) => {
      const id = randomUUID();
      await createRecord(tx, "work_order", {
        id,
        site_id: site,
        asset_id: line3.asset,
        title: "Unplanned breakdown in progress",
        work_type: "breakdown",
        urgency: "normal",
        priority: 3,
        unplanned: true,
        status: "in_progress",
        lead_id: person("Lead"),
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
      });
      return id;
    },
  );
  const excludedScheduled = await makeOrder(site, line3.asset, {
    lead_id: person("Lead"),
  });
  await change("work_order", excludedScheduled, { status: "planned" });
  await readyToSchedule(h.appPool, person("Planner"), excludedScheduled);
  await change("work_order", excludedScheduled, { status: "scheduled" });
  const excludedCancelled = await makeOrder(site, line3.asset, {
    lead_id: person("Lead"),
  });
  await change("work_order", excludedCancelled, { status: "cancelled" });
  // Planned work stays in Backlog alongside approved work.
  const plannedOrder = await makeOrder(site, line3.asset, {
    lead_id: person("Lead"),
    estimated_hours: 1,
    planned_headcount: 1,
  });
  await change("work_order", plannedOrder, { status: "planned" });

  const beforeSnap = await ask("Planner", site, scopeOf(filters), inspect);
  const from = beforeSnap.ready.as_of;
  await change("work_order", nobody, { lead_id: person("Lead") });
  const afterSnap = await ask("Planner", site, scopeOf(filters), inspect);
  const to = afterSnap.ready.as_of;
  // A later job added after `to` must not change the fixed-period answers.
  const afterPeriod = await makeOrder(site, line3.asset, {
    lead_id: person("Lead"),
    priority: 1,
  });

  const selected = askBacklogScope(
    {
      ...openingBacklogView,
      filters: { ...openingBacklogView.filters, ...filters },
    },
    { from, to },
  );
  const inspected = await ask("Planner", site, selected, inspect);
  const pageTo = await manual("Planner", site, filters, to);
  const pageFrom = await manual("Planner", site, filters, from);

  assert.equal(pageTo.all.length, 7);
  assert.equal(pageFrom.shown.length, 4);
  assert.equal(pageTo.shown.length, 5);
  assert.deepEqual(ids(inspected.jobs.orders), ids(pageTo.shown));
  assert.ok(ids(inspected.jobs.orders).includes(plannedOrder));
  for (const out of [
    excludedInProgress,
    excludedScheduled,
    excludedCancelled,
    afterPeriod,
  ]) {
    assert.ok(!ids(inspected.jobs.orders).includes(out));
    assert.ok(!ids(pageTo.all).includes(out));
  }
  assert.deepEqual(inspected.jobs.before, {
    as_of: from,
    count: pageFrom.shown.length,
  });
  assert.deepEqual(inspected.jobs.selection, {
    filters: [
      { field: "location", name: "Line 3" },
      { field: "priority", name: "P3" },
      { field: "assignee", name: "Sample Lead" },
    ],
    total: 7,
    dated: true,
    cleared: false,
  });
  assert.match(inspected.said, /Later changes don’t show/);
  assert.match(inspected.said, /2 more work orders in Backlog/);
  assert.match(inspected.said, /Scheduled with a day and shift/);

  // Inside the P3 selection, asking for P1 returns 0.
  const insideP1 = await reply("Planner", site, {
    scope: selected,
    access: inspected.ready.access,
    questions: [inspect, "show P1"],
  });
  assert.equal(insideP1.state, "ready");
  assert.equal(insideP1.answers[1]?.kind, "jobs");
  assert.deepEqual(insideP1.answers[1].orders, []);

  // Explicit clear drops filters, preserves from/to and access stamp, and widens subsequent answers.
  const cleared = askClearedScope(selected, clear);
  assert.deepEqual(cleared, askBacklogScope(openingBacklogView, { from, to }));
  assert.ok(cleared);
  const afterClear = await reply("Planner", site, {
    scope: cleared,
    access: inspected.ready.access,
    questions: [clear, "show P1"],
  });
  assert.equal(afterClear.state, "ready");
  assert.deepEqual(afterClear.names, []);
  assert.equal(afterClear.as_of, to);

  const [clearAnswer, followUpP1] = afterClear.answers;
  assert.ok(clearAnswer?.kind === "jobs");
  assert.deepEqual(ids(clearAnswer.orders), ids(pageTo.all));
  assert.deepEqual(clearAnswer.before, {
    as_of: from,
    count: pageFrom.all.length,
  });
  assert.deepEqual(clearAnswer.selection, {
    filters: [],
    total: 7,
    dated: true,
    cleared: true,
  });
  const clearText = askAnswerText(clearAnswer, afterClear.as_of, ZONE);
  assert.match(clearText, /No filters are on in this conversation/);
  assert.match(clearText, /doesn’t change the filters on the page/);
  assert.match(clearText, /Later changes don’t show/);
  assert.ok(clearText.includes("\n"));

  assert.ok(followUpP1?.kind === "jobs");
  const manualP1 = await manual("Planner", site, { priority: "1" }, to);
  assert.deepEqual(ids(followUpP1.orders), [otherPriority]);
  assert.deepEqual(ids(followUpP1.orders), ids(manualP1.shown));
});

it("handles non-English site records and refuses non-English selection wordings", async () => {
  const site = (await h.createSite("Planta Solvarena", [])).id;
  const { locationId, assetId } = await withActor(
    h.appPool,
    h.admin,
    async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person("Planner"),
        roles: ["Planner"],
      });
      const loc = await createRecord(tx, "location", {
        site_id: site,
        name: "Nave de envasado",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        location_id: loc.id,
        name: "Bomba de alimentación BP-12",
      });
      return { locationId: loc.id as string, assetId: asset.id as string };
    },
  );
  const jobId = await makeOrder(site, assetId, {
    title: "Reemplazar sello de presión",
    lead_id: person("Planner"),
    priority: 3,
  });
  await makeOrder(site, assetId, {
    title: "Revisar válvula",
    priority: 1,
    estimated_hours: 1,
    planned_headcount: 1,
  });
  const filters = {
    location: locationId,
    priority: "3",
    assignee: person("Planner"),
  };
  const { ready, jobs, said } = await ask(
    "Planner",
    site,
    scopeOf(filters),
    inspect,
  );
  const page = await manual("Planner", site, filters, ready.as_of);
  assert.deepEqual(ids(jobs.orders), [jobId]);
  assert.deepEqual(ids(jobs.orders), ids(page.shown));
  assert.equal(jobs.selection?.total, page.all.length);
  assert.match(said, /Nave de envasado/);

  const spanish = await reply("Planner", site, {
    scope: scopeOf(filters),
    questions: ["¿Qué está seleccionado?", "Borrar los filtros"],
  });
  assert.equal(spanish.state, "ready");
  assert.deepEqual(spanish.answers, [
    { kind: "unsupported" },
    { kind: "unsupported" },
  ]);
});
