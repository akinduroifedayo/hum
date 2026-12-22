import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  backlogPinCard,
  backlogViewSettings,
  type HomePin,
  openingBacklogView,
  openingPmComplianceView,
  type PmComplianceFilters,
  type PmComplianceViewSettings,
  parseBacklog,
  parseHomePin,
  parseHomePins,
  parsePmComplianceAnswer,
  parseSavedPmComplianceView,
  parseSavedPmComplianceViews,
  pmComplianceGroupTotals,
  pmComplianceSummaryQuery,
  pmDay,
  pmIsoDay,
  pmPinCard,
  readPmRow,
  siteToday,
} from "@hum/session";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const DAY = 86_400_000;
const START = Date.now();
const ZONE = noonZone(new Date(START));
/** The site's day `n` days after the PMs were made; they fall due on day 4. */
const on = (n: number) => pmIsoDay(pmDay(siteToday(new Date(START), ZONE)) + n);

let h: SyncHarness;
let clock = START;
let owner = "";
let site = "";
let otherSite = "";
let dayCrew = "";
let greasing = "";
let phone = "";
let laptop = "";
let colleague = "";
let admin = "";

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  owner = await h.person("Sample Owner");
  const other = await h.person("Sample Colleague");
  const planner = await h.person("Sample Planner");
  site = (
    await h.createSite("Example Bottling 1", [owner, other], ["Viewer"], ZONE)
  ).id;
  otherSite = (await h.createSite("Example Bottling 2", [owner])).id;
  phone = (await h.signIn(owner)).token;
  laptop = (await h.signIn(owner)).token;
  colleague = (await h.signIn(other)).token;
  admin = (await h.signIn(h.admin)).token;
  const planning = (await h.signIn(planner)).token;
  const assets = await withActor(h.appPool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    });
    dayCrew = (
      await createRecord(tx, "site_crew", { site_id: site, name: "Day crew" })
    ).id;
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const asset = async (name: string) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          location_id: line.id,
          name,
        })
      ).id;
    return { filler: await asset("Filler F-1"), capper: await asset("Capper") };
  });
  const makePm = async (body: Record<string, unknown>) => {
    const made = await call(planning, "POST", `/api/sites/${site}/pms`, {
      interval_days: 10,
      start_on: on(-6),
      lead_days: 4,
      ...body,
    });
    const { status, body: answer } = made;
    assert.equal(status, 201, JSON.stringify(answer));
    assert.ok(typeof answer === "object" && answer !== null && "pm" in answer);
    const pm = readPmRow(answer.pm);
    assert.ok(pm);
    return pm.id;
  };
  await makePm({
    asset_id: assets.filler,
    title: "Inspect seals",
    default_crew_id: dayCrew,
  });
  greasing = await makePm({
    asset_id: assets.capper,
    title: "Grease bearings",
  });
});
after(() => h?.close());
beforeEach(async () => {
  clock = START + 6 * DAY;
  for (const pin of await pins(phone))
    assert.equal((await call(phone, "DELETE", pinPath(pin.id))).status, 204);
});

const pinPath = (id = "", at = site) =>
  `/api/sites/${at}/home-pins${id && `/${id}`}`;
const viewPath = (id = "", at = site) =>
  `/api/sites/${at}/pm-compliance-views${id && `/${id}`}`;
async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(to, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: res.status === 204 ? null : await res.json(),
  };
}
async function pins(token: string, at = site) {
  const res = await call(token, "GET", pinPath("", at));
  assert.equal(res.status, 200);
  return parseHomePins(res.body);
}
async function views(token: string, at = site) {
  const res = await call(token, "GET", viewPath("", at));
  assert.equal(res.status, 200);
  assert.equal(res.cache, "no-store");
  return parseSavedPmComplianceViews(res.body);
}

const week = { kind: "days", days: 7 } as const;
const settings = (
  filters: Partial<PmComplianceFilters> = {},
  over: Partial<PmComplianceViewSettings> = {},
): PmComplianceViewSettings => ({
  presentation: "timeline",
  range: week,
  ...over,
  filters: { ...openingPmComplianceView.filters, ...filters },
});
const save = (
  id: string,
  view: PmComplianceViewSettings,
  { name = `View ${id}`, revision = 0, token = phone, at = site } = {},
) => call(token, "PUT", viewPath(id, at), { name, revision, settings: view });
async function saved(view: PmComplianceViewSettings, name?: string) {
  const res = await save(randomUUID(), view, { ...(name && { name }) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseSavedPmComplianceView(res.body);
}
const add = (
  view_id: string,
  {
    id = randomUUID(),
    link = "linked",
    token = phone,
    at = site,
  }: { id?: string; link?: string; token?: string; at?: string } = {},
) =>
  call(token, "PUT", pinPath(id, at), { kind: "pm_compliance", view_id, link });

function pinned(res: Awaited<ReturnType<typeof call>>) {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseHomePin(res.body);
}

async function summary(view: PmComplianceViewSettings, token = laptop) {
  const query = pmComplianceSummaryQuery(view.range, view.filters);
  const res = await call(
    token,
    "GET",
    `/api/sites/${site}/pm-compliance?${query}`,
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parsePmComplianceAnswer(res.body);
}
async function card(pin: HomePin | undefined) {
  assert.ok(pin?.kind === "pm_compliance" && pin.state === "available");
  const answer = await summary(pin.settings);
  const shown = pmPinCard(pin, () => answer);
  assert.ok(shown.state === "shown");
  return shown;
}
const setTarget = (pm_compliance_target: number | null) =>
  withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { pm_compliance_target }),
  );

const tomorrow = { kind: "dates", from: on(0), to: on(7) } as const;
const afterToday = {
  error: "bad_request",
  field: "range",
  problem: "after_today",
};
function refusedRange(res: Awaited<ReturnType<typeof call>>) {
  assert.equal(res.status, 400, JSON.stringify(res.body));
  assert.deepEqual(res.body, afterToday);
}
/** A row as it was stored before Hum checked its dates. */
const stored = (table: string, values: Record<string, unknown>) =>
  withActor(h.appPool, owner, (tx) =>
    createRecord(tx, table, { site_id: site, person_id: owner, ...values }),
  );
const legacyView = (name: string) =>
  stored("pm_compliance_view", {
    name,
    settings: JSON.stringify(settings({}, { range: tomorrow })),
  });

it("saves a customized chart with its filters and period, and pins it to Home", async () => {
  const view = await saved(settings({ crew: dayCrew }), "Day crew");
  assert.deepEqual(
    (await views(laptop)).find((each) => each.id === view.id),
    { ...view, revision: 1, settings: settings({ crew: dayCrew }) },
  );
  const made = pinned(await add(view.id));
  assert.deepEqual(await pins(laptop), [
    {
      id: made.id,
      kind: "pm_compliance",
      view_id: view.id,
      link: "linked",
      state: "available",
      name: "Day crew",
      settings: view.settings,
    },
  ]);
});

it("agrees with Reports, and judges only the whole site on the target now", async () => {
  for (const view of [
    settings(),
    settings({ crew: dayCrew }),
    settings({ crew: "none" }),
    settings({ crew: "none", plan: greasing }),
  ])
    await add((await saved(view)).id);
  const [whole, crew, noCrew, both] = await pins(laptop);
  const report = await summary(settings());
  assert.equal(report.site.due, 2);

  const untargeted = await card(whole);
  assert.deepEqual(untargeted.answer, report);
  assert.deepEqual(untargeted.judgement, {
    target: null,
    state: "no_target_set",
  });
  await setTarget(90);
  try {
    assert.deepEqual((await card(whole)).judgement, {
      target: 90,
      state: "below_target",
    });
    for (const [pin, row] of [
      [crew, { id: dayCrew, name: "Day crew" }],
      [noCrew, null],
      [both, null],
    ] as const) {
      const part = await card(pin);
      const inReports = pmComplianceGroupTotals(report, {
        kind: "crew",
        crew: row,
      });
      assert.equal(part.answer.site.due, 1);
      assert.deepEqual(part.answer.site.counts, inReports?.counts);
      assert.equal(part.answer.site.rate, inReports?.rate);
      assert.equal(part.judgement, null);
      assert.equal(part.targetNote, "Targets apply to the whole site");
      assert.deepEqual(
        [part.answer.site.target, part.answer.definition.target],
        [null, null],
      );
    }
  } finally {
    await setTarget(null);
  }
});

it("moves a relative period on with the site's days, and leaves chosen dates", async () => {
  const chosen = { kind: "dates", from: on(0), to: on(6) } as const;
  await add((await saved(settings())).id);
  await add((await saved(settings({}, { range: chosen }))).id, {
    link: "copy",
  });
  const shown = async () =>
    Promise.all(
      (await pins(laptop)).map(async (pin) => {
        const { range, site } = (await card(pin)).answer;
        return [range.from, range.to, site.due];
      }),
    );
  assert.deepEqual(await shown(), [
    [on(0), on(6), 2],
    [on(0), on(6), 2],
  ]);
  clock = START + 12 * DAY;
  assert.deepEqual(await shown(), [
    [on(6), on(12), 0],
    [on(0), on(6), 2],
  ]);
});

it("refuses to save dates Reports would refuse, and keeps the view as it was", async () => {
  const id = randomUUID();
  refusedRange(await save(id, settings({}, { range: tomorrow })));
  assert.ok(!(await views(phone)).some((view) => view.id === id));

  const today = settings({}, { range: { ...tomorrow, to: on(6) } });
  const view = await saved(today);
  const pin = pinned(await add(view.id));
  refusedRange(
    await save(view.id, settings({}, { range: tomorrow }), { revision: 1 }),
  );
  assert.deepEqual(
    (await views(laptop)).find((each) => each.id === view.id),
    view,
  );
  assert.deepEqual(await pins(laptop), [pin]);

  const report = await call(
    laptop,
    "GET",
    `/api/sites/${site}/pm-compliance?${pmComplianceSummaryQuery(tomorrow)}`,
  );
  assert.equal(report.status, 400);
  assert.deepEqual(report.body, { ...afterToday, field: "to" });
});

it("goes by the site's own day, and takes a relative period anywhere", async () => {
  const east = "Pacific/Kiritimati";
  const west = "Etc/GMT+12";
  const siteIn = async (zone: string) =>
    (await h.createSite(`Example ${zone}`, [owner], ["Viewer"], zone)).id;
  const ahead = await siteIn(east);
  const behind = await siteIn(west);
  const day = siteToday(new Date(clock), east);
  assert.ok(day > siteToday(new Date(clock), west));
  const dates = settings({}, { range: { kind: "dates", from: day, to: day } });
  const kept = randomUUID();
  assert.equal((await save(kept, dates, { at: ahead })).status, 200);
  assert.equal((await add(kept, { at: ahead })).status, 200);
  refusedRange(await save(randomUUID(), dates, { at: behind }));

  for (const at of [ahead, behind]) {
    const id = randomUUID();
    const made = await save(id, settings(), { at });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const { range } = parseSavedPmComplianceView(made.body).settings;
    assert.deepEqual(range, week);
    assert.equal((await add(id, { at })).status, 200);
  }
});

it("lists a view stored with days to come, pins it only once they arrive, and lets its person fix it", async () => {
  const { id } = await legacyView("Stored early");
  const ahead = settings({}, { range: tomorrow });
  const listed = (await views(phone)).find((view) => view.id === id);
  assert.deepEqual(listed?.settings, ahead);
  for (const link of ["linked", "copy"]) refusedRange(await add(id, { link }));
  assert.deepEqual(await pins(phone), []);
  refusedRange(await save(id, ahead, { name: "Stored early", revision: 1 }));

  clock = START + 7 * DAY;
  for (const link of ["linked", "copy"]) pinned(await add(id, { link }));
  assert.equal((await pins(phone)).length, 2);

  clock = START + 6 * DAY;
  const fixed = await save(id, settings(), { revision: 1 });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
});

it("lists pins stored with days to come, with no numbers or target until they arrive", async () => {
  const { id } = await legacyView("Pinned early");
  const source = { pm_compliance_view_id: id };
  await stored("home_pin", source);
  await stored("home_pin", {
    ...source,
    copied_name: "Copied early",
    copied_settings: JSON.stringify(settings({}, { range: tomorrow })),
  });
  const listed = await pins(laptop);
  assert.deepEqual(
    listed.map((pin) => [pin.link, pin.state]),
    [
      ["linked", "available"],
      ["copy", "available"],
    ],
  );
  await setTarget(90);
  try {
    for (const pin of listed) {
      assert.ok(pin.kind === "pm_compliance" && pin.state === "available");
      const { range, filters } = pin.settings;
      assert.deepEqual(range, tomorrow);
      const read = await call(
        laptop,
        "GET",
        `/api/sites/${site}/pm-compliance?${pmComplianceSummaryQuery(range, filters)}`,
      );
      assert.equal(read.status, 400);
      assert.deepEqual(read.body, { ...afterToday, field: "to" });
      const unread = { state: "unread", id: pin.id, name: pin.name };
      const shown = pmPinCard(pin, () => null);
      assert.deepEqual(shown, unread);
      refusedRange(await add(id, { link: pin.link }));
      assert.deepEqual(
        pinned(await add(id, { id: pin.id, link: pin.link })),
        pin,
      );
    }
    clock = START + 7 * DAY;
    for (const pin of await pins(laptop))
      assert.deepEqual((await card(pin)).judgement, {
        target: 90,
        state: "below_target",
      });
  } finally {
    await setTarget(null);
  }
  assert.equal((await call(phone, "DELETE", viewPath(id))).status, 204);
  assert.deepEqual(
    (await pins(laptop)).map((pin) => pin.state),
    ["source_removed", "available"],
  );
});

it("follows a source edit when linked, keeps a copy, and outlives the source only as a copy", async () => {
  const view = await saved(settings(), "Everything");
  const linked = pinned(await add(view.id));
  const copied = pinned(await add(view.id, { link: "copy" }));
  const next = settings({ crew: dayCrew });
  assert.equal(
    (await save(view.id, next, { name: "Day crew only", revision: 1 })).status,
    200,
  );
  const stale = await save(view.id, settings(), { revision: 1, token: laptop });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, { error: "pm_compliance_view_changed" });

  const seen = async () =>
    (await pins(laptop)).map((pin) =>
      pin.state === "available" ? [pin.name, pin.settings] : pin.state,
    );
  assert.deepEqual(await seen(), [
    ["Day crew only", next],
    ["Everything", settings()],
  ]);
  assert.equal((await call(phone, "DELETE", viewPath(view.id))).status, 204);
  assert.deepEqual(await seen(), [
    "source_removed",
    ["Everything", settings()],
  ]);
  const shared = { kind: "pm_compliance", view_id: view.id };
  const answer = await call(laptop, "GET", pinPath());
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body, {
    pins: [
      { ...shared, id: linked.id, link: "linked", state: "source_removed" },
      {
        ...shared,
        id: copied.id,
        link: "copy",
        state: "available",
        name: "Everything",
        settings: settings(),
      },
    ],
  });
});

it("shows no result for a filter on something gone, and never the whole site", async () => {
  await add((await saved(settings({ crew: randomUUID() }))).id);
  const part = await card((await pins(laptop))[0]);
  assert.deepEqual([part.answer.site.due, part.answer.site.rate], [0, null]);
  assert.equal(part.judgement, null);
  const bad = await call(
    laptop,
    "GET",
    `/api/sites/${site}/pm-compliance?days=7&crew=day`,
  );
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body, {
    error: "bad_request",
    field: "crew",
    problem: "not_allowed",
  });
});

it("checks the person's roles on every call, and gives views and pins back with access", async () => {
  const view = await saved(settings());
  const { id } = pinned(await add(view.id));
  const early = await legacyView("Early, before access went");
  const ahead = settings({}, { range: tomorrow });
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  try {
    for (const res of [
      await call(phone, "GET", viewPath()),
      await save(view.id, settings({ crew: dayCrew }), { revision: 1 }),
      await save(randomUUID(), ahead),
      await save(view.id, ahead, { revision: 1 }),
      await call(phone, "DELETE", viewPath(view.id)),
      await call(phone, "GET", pinPath()),
      await add(view.id),
      await add(early.id),
      await add(early.id, { link: "copy" }),
      await call(phone, "GET", `/api/sites/${site}/pm-compliance?days=7`),
    ]) {
      assert.equal(res.status, 404);
      assert.deepEqual(res.body, { error: "not_found" });
    }
  } finally {
    await setRoles(["Viewer"]);
  }
  assert.deepEqual(
    (await pins(phone)).map((pin) => pin.id),
    [id],
  );
});

it("keeps a view and its pin private to their person and site", async () => {
  const view = await saved(settings(), "Only mine");
  const { id } = pinned(await add(view.id));
  assert.deepEqual(await views(colleague), []);
  assert.deepEqual(await views(phone, otherSite), []);
  for (const [token, at] of [
    [colleague, site],
    [phone, otherSite],
  ] as const) {
    assert.equal(
      (await save(view.id, settings(), { revision: 1, token, at })).status,
      404,
    );
    const ahead = settings({}, { range: tomorrow });
    assert.equal(
      (await save(view.id, ahead, { revision: 1, token, at })).status,
      404,
    );
    assert.equal(
      (await call(token, "DELETE", viewPath(view.id, at))).status,
      404,
    );
    assert.equal((await add(view.id, { token, at })).status, 404);
    assert.equal((await call(token, "DELETE", pinPath(id, at))).status, 404);
  }
  const twin = await save(randomUUID(), settings(), { name: "ONLY MINE" });
  assert.deepEqual(twin.body, { error: "pm_compliance_view_name_taken" });
  const trail = await call(admin, "GET", `/api/sites/${site}/audit`);
  assert.equal(trail.status, 200);
  assert.doesNotMatch(
    JSON.stringify(trail.body),
    /Only mine|pm_compliance_view/,
  );
});

it("lists Backlog and PM compliance pins together, each with its own target and source", async () => {
  const backlogViews = `/api/sites/${site}/backlog-views`;
  const viewId = randomUUID();
  const backlogSettings = backlogViewSettings(openingBacklogView);
  const kept = await call(phone, "PUT", `${backlogViews}/${viewId}`, {
    name: "All work",
    revision: 0,
    settings: backlogSettings,
  });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  const backlogPin = pinned(
    await call(phone, "PUT", pinPath(randomUUID()), {
      kind: "backlog",
      view_id: viewId,
    }),
  );
  const view = await saved(settings(), "All PMs");
  const pmPin = pinned(await add(view.id));
  assert.deepEqual(await pins(laptop), [backlogPin, pmPin]);
  assert.ok(backlogPin.kind === "backlog" && backlogPin.state === "available");
  assert.deepEqual(backlogPin.settings, backlogSettings);

  const setTargets = (target: number | null, limit: number | null) =>
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "site", site, {
        pm_compliance_target: target,
        backlog_count_limit: limit,
      }),
    );
  await setTargets(90, 1000);
  try {
    const read = await call(laptop, "GET", `/api/sites/${site}/backlog`);
    assert.equal(read.status, 200);
    const shown = backlogPinCard(backlogPin, parseBacklog(read.body));
    assert.ok(shown.state === "shown");
    assert.deepEqual(
      shown.targets.map((line) => [line.measure, line.state]),
      [
        ["count", "On target"],
        ["hours", "No target set"],
      ],
    );
    assert.deepEqual((await card(pmPin)).judgement, {
      target: 90,
      state: "below_target",
    });
  } finally {
    await setTargets(null, null);
  }

  const gone = await call(phone, "DELETE", `${backlogViews}/${viewId}`);
  assert.equal(gone.status, 204);
  assert.deepEqual(await pins(laptop), [
    {
      id: backlogPin.id,
      kind: "backlog",
      view_id: viewId,
      link: "linked",
      state: "source_removed",
    },
    pmPin,
  ]);
});

it("tells the two kinds of source apart", async () => {
  const view = await saved(settings());
  const { id } = pinned(await add(view.id));
  const asBacklog = (at: string) =>
    call(phone, "PUT", pinPath(at), { kind: "backlog", view_id: view.id });
  assert.equal((await asBacklog(randomUUID())).status, 404);
  const changed = await asBacklog(id);
  assert.equal(changed.status, 409);
  assert.deepEqual(changed.body, { error: "home_pin_changed" });
});

it("has the database hold a pin to one source of its owner's", async () => {
  const view = await saved(settings());
  const row = { site_id: site, person_id: owner };
  const insert = (table: string, values: Record<string, unknown>, by = owner) =>
    withActor(h.appPool, by, (tx) => createRecord(tx, table, values));
  await assert.rejects(insert("home_pin", row), /home_pin_source_not_owned/);
  await assert.rejects(
    insert("home_pin", {
      ...row,
      site_id: otherSite,
      pm_compliance_view_id: view.id,
    }),
    /home_pin_source_not_owned/,
  );
  const named = { ...row, name: "Direct", settings: "{}" };
  await assert.rejects(
    insert("pm_compliance_view", named, h.admin),
    /pm_compliance_view_not_owner/,
  );
  const backlog = await insert("backlog_view", named);
  const pin = { ...row, pm_compliance_view_id: view.id };
  await assert.rejects(
    insert("home_pin", { ...pin, backlog_view_id: backlog.id }),
    /home_pin_one_source/,
  );
  const made = await insert("home_pin", pin);
  const other = await saved(settings());
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "home_pin", made.id, {
        pm_compliance_view_id: other.id,
      }),
    ),
    /home_pin_kept/,
  );
});
