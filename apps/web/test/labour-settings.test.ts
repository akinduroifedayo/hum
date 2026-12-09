import assert from "node:assert/strict";
import test from "node:test";
import {
  dayIn,
  defaultLabourSetting,
  parseLabourRateInput,
  parseLabourSettingInput,
  parseOtherCostCategoriesInput,
  type Session,
} from "@hum/session";
import {
  createLabourApi,
  type LabourPerson,
  type LabourRate,
  type SiteLabour,
} from "../src/labour-api.ts";
import {
  calendarWeekEnding,
  draftChanged,
  exportAction,
  labourInput,
  labourPermissions,
  personRates,
  rateDates,
  rosterRole,
  validPeriod,
} from "../src/labour-model.ts";

const person = "00000000-0000-4000-8000-000000000123";
const signal = new AbortController().signal;
const snapshot: SiteLabour = {
  currency: "USD",
  time_zone: "America/Chicago",
  setting: { ...defaultLabourSetting, version: 7 },
  people: [
    {
      person_id: person,
      name: "Sample Mechanic",
      guest: false,
      roles: ["Technician"],
      rate: "40.00",
      source: "person",
    },
  ],
  rates: [
    { kind: "person", person_id: person, rate: "40.00", from: "2026-12-01" },
  ],
  may_edit: true,
};

test("settings, rates and other-cost categories use the site routes and server input shapes", async () => {
  const category = {
    key: "overtime",
    name: "Overtime",
    multiplier: "1.75",
    retired: true,
  };
  const input = labourInput(snapshot.setting, { category });
  const rate = {
    target: { kind: "person", person_id: person } as const,
    rate: null,
    from: "2026-12-09",
  };
  const other = {
    version: 4,
    categories: [{ key: "travel", name: "Travel", retired: false }],
  };
  const calls: { path: string; method: string | undefined; body: unknown }[] =
    [];
  const api = createLabourApi(async (url, init) => {
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.signal, signal);
    const method = init?.method;
    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const path = String(url);
    calls.push({ path, method, body });
    if (path.endsWith("/other-cost-categories")) {
      if (method === "PUT") {
        assert.deepEqual(parseOtherCostCategoriesInput(body), other);
      }
      return Response.json({
        version: 5,
        categories: [
          { key: "travel", name: "Travel", retired_at: null, retired_by: null },
        ],
      });
    }
    if (method === "PUT") {
      assert.deepEqual(parseLabourSettingInput(body), input);
      assert.equal(input.version, 7);
      assert.equal(input.categories.length, snapshot.setting.categories.length);
      assert.deepEqual(
        input.categories.find((row) => row.key === category.key),
        category,
      );
    }
    if (method === "POST") assert.deepEqual(parseLabourRateInput(body), rate);
    return Response.json({
      ...snapshot,
      setting: { ...snapshot.setting, version: 8 },
    });
  });

  assert.equal((await api.read("site-a", signal)).ok, true);
  const saved = await api.save("site-a", input, signal);
  assert.ok(saved.ok);
  assert.equal(saved.value.setting.version, 8);
  assert.equal(snapshot.setting.version, 7);
  assert.equal((await api.rate("site-a", rate, signal)).ok, true);
  assert.equal((await api.readOther("site-a", signal)).ok, true);
  assert.equal((await api.saveOther("site-a", other, signal)).ok, true);
  assert.deepEqual(
    calls.map(({ path, method }) => [path, method]),
    [
      ["/api/sites/site-a/labour", "GET"],
      ["/api/sites/site-a/labour", "PUT"],
      ["/api/sites/site-a/labour-rates", "POST"],
      ["/api/sites/site-a/other-cost-categories", "GET"],
      ["/api/sites/site-a/other-cost-categories", "PUT"],
    ],
  );
});

test("a settings conflict returns its refusal, and a response without a version is rejected", async () => {
  const api = createLabourApi(async (_url, init) =>
    init?.method === "PUT"
      ? Response.json({ error: "labour_changed" }, { status: 409 })
      : Response.json({
          ...snapshot,
          setting: { ...snapshot.setting, version: undefined },
        }),
  );
  assert.deepEqual(
    await api.save(
      "site-a",
      labourInput(snapshot.setting, { open: true }),
      signal,
    ),
    {
      ok: false,
      error: { error: "labour_changed" },
    },
  );
  assert.deepEqual(await api.read("site-a", signal), {
    ok: false,
    error: { error: "server_error", status: 200 },
  });
});

test("time sheets keep the server CSV bytes and add the person query only when selected", async () => {
  const csv =
    "\uFEFFPerson,Category,Hours,Rate,Multiplier,Cost\r\nSample Mechanic,Overtime,1.00,40.00,1.5,60.00\r\n";
  const scope = { from: "2026-12-01", to: "2026-12-08", person };
  const calls: string[] = [];
  const api = createLabourApi(async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.method, "GET");
    assert.equal(init?.signal, signal);
    return new Response(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8" },
    });
  });
  const result = await api.timeSheet("site-a", scope, signal);
  assert.ok(result.ok);
  assert.equal(result.value.name, "hum-time-sheet-2026-12-01-2026-12-08.csv");
  assert.equal(result.value.empty, false);
  assert.deepEqual(
    new Uint8Array(await result.value.blob.arrayBuffer()),
    new TextEncoder().encode(csv),
  );
  await api.timeSheet("site-a", { ...scope, person: null }, signal);
  assert.deepEqual(calls, [
    `/api/sites/site-a/time-sheet?from=2026-12-01&to=2026-12-08&person=${person}`,
    "/api/sites/site-a/time-sheet?from=2026-12-01&to=2026-12-08",
  ]);
});

test("time sheet failures never hand off a download, and header-only CSV keeps the scope open", async () => {
  const scope = { from: "2026-12-01", to: "2026-12-08", person: null };
  for (const [status, error] of [
    [401, "signed_out"],
    [403, "role_refused"],
    [400, "bad_request"],
  ] as const) {
    const api = createLabourApi(async () =>
      Response.json({ error }, { status }),
    );
    assert.deepEqual(await api.timeSheet("site-a", scope, signal), {
      ok: false,
      error: { error },
    });
  }
  const html = createLabourApi(
    async () =>
      new Response("<html>Sign in</html>", {
        headers: { "Content-Type": "text/html" },
      }),
  );
  assert.equal((await html.timeSheet("site-a", scope, signal)).ok, false);
  const offline = createLabourApi(async () => {
    throw new TypeError();
  });
  assert.deepEqual(await offline.timeSheet("site-a", scope, signal), {
    ok: false,
    error: { error: "no_connection" },
  });
  const empty = createLabourApi(
    async () =>
      new Response("\uFEFFPerson,Category\r\n", {
        headers: { "Content-Type": "text/csv" },
      }),
  );
  const result = await empty.timeSheet("site-a", scope, signal);
  assert.ok(result.ok);
  assert.equal(result.value.empty, true);
});

test("the roster reads each person's site roles, and an older server's people without any", async () => {
  const sam = {
    ...snapshot.people[0],
    person_id: "00000000-0000-4000-8000-000000000124",
    name: "Sample Supervisor",
    roles: ["Supervisor", "Planner", "Wizard"],
  };
  const guest = {
    ...snapshot.people[0],
    person_id: "00000000-0000-4000-8000-000000000125",
    name: "Sample Guest",
    guest: true,
    roles: [],
  };
  const { roles: _, ...older } = snapshot.people[0] ?? {};
  const api = createLabourApi(async () =>
    Response.json({ ...snapshot, people: [sam, guest, older] }),
  );
  const result = await api.read("site-a", signal);
  assert.ok(result.ok);
  const [supervisor, contractor, noRoles] = result.value.people;
  assert.deepEqual(supervisor?.roles, ["Supervisor", "Planner"]);
  assert.deepEqual(noRoles?.roles, []);
  assert.equal(supervisor && rosterRole(supervisor), "Planner, Supervisor");
  assert.equal(contractor && rosterRole(contractor), "Guest");
  assert.equal(noRoles && rosterRole(noRoles), "");
});

test("the export button counts the scope's entries, and still exports when the count is unknown", async () => {
  const scope = { from: "2026-12-01", to: "2026-12-08", person };
  const calls: string[] = [];
  const counts = [{ entries: 3 }, { entries: -1 }];
  const api = createLabourApi(async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.method, "GET");
    assert.equal(init?.signal, signal);
    return Response.json(counts.shift());
  });
  assert.deepEqual(await api.timeSheetCount("site-a", scope, signal), {
    ok: true,
    value: 3,
  });
  assert.equal(
    (await api.timeSheetCount("site-a", { ...scope, person: null }, signal)).ok,
    false,
  );
  assert.deepEqual(calls, [
    `/api/sites/site-a/time-sheet/count?from=2026-12-01&to=2026-12-08&person=${person}`,
    "/api/sites/site-a/time-sheet/count?from=2026-12-01&to=2026-12-08",
  ]);
  assert.deepEqual(exportAction(3), {
    label: "Export 3 entries",
    empty: false,
  });
  assert.deepEqual(exportAction(1), { label: "Export 1 entry", empty: false });
  assert.deepEqual(exportAction("counting"), {
    label: "Export — entries",
    empty: false,
  });
  assert.deepEqual(exportAction(0), { label: "Export 0 entries", empty: true });
  assert.deepEqual(exportAction(null), { label: "Export", empty: false });
});

test("rate dates use the site's day, the closest future date and the latest row on that date", () => {
  const today = dayIn(snapshot.time_zone, new Date("2026-12-09T02:00:00Z"));
  assert.equal(today, "2026-12-08");
  assert.equal(calendarWeekEnding(today), "2026-12-02");
  assert.equal(validPeriod({ from: "2026-02-30", to: today }), false);
  assert.equal(validPeriod({ from: "2025-12-06", to: today }), false);
  assert.equal(validPeriod({ from: today, to: "2026-12-07" }), false);
  assert.equal(validPeriod({ from: today, to: today }), true);

  const target = { kind: "person", person_id: person } as const;
  const rows: LabourRate[] = [
    { ...target, rate: "50.00", from: "2026-12-11" },
    { ...target, rate: null, from: "2026-12-09" },
    { ...target, rate: "42.00", from: "2026-12-09" },
    { ...target, rate: "40.00", from: today },
  ];
  assert.deepEqual(rateDates(rows, target, today), {
    current: rows[3],
    next: rows[1],
  });
  assert.deepEqual(rateDates(rows, target, "2026-12-09"), {
    current: rows[1],
    next: rows[0],
  });
});

test("a scheduled guest default reaches guests without their own rate", () => {
  const guest: LabourPerson = {
    person_id: person,
    name: "Sample Guest",
    guest: true,
    roles: [],
    rate: "0",
    source: "none",
  };
  const own = {
    kind: "person",
    person_id: person,
    rate: "30.00",
    from: "2026-12-12",
  } as const;
  const fallback = {
    kind: "guest_default",
    person_id: null,
    rate: "20.00",
    from: "2026-12-10",
  } as const;
  assert.deepEqual(personRates([own, fallback], guest, "2026-12-09"), {
    current: undefined,
    next: fallback,
    usesDefault: true,
  });
  assert.deepEqual(personRates([own, fallback], guest, "2026-12-12"), {
    current: own,
    next: undefined,
    usesDefault: false,
  });
});

test("local site roles and the server permission both gate editing and No rate, and opening costs never grants export", () => {
  const site = {
    id: "site-a",
    code: "A",
    name: "Sample Plant",
    time_zone: "America/Chicago",
    currency: "USD",
  };
  const session: Session = {
    person: { name: "Sample Manager", initials: "SM" },
    sites: [
      site,
      { ...site, id: "site-b", code: "B" },
      { ...site, id: "site-c", code: "C" },
    ],
    rolesAt: { A: ["Manager"], B: ["Admin"], C: ["Viewer"] },
    currentSiteCode: "A",
    companyRole: null,
  };
  const open = {
    ...snapshot,
    setting: { ...snapshot.setting, labour_cost_open: true },
  };
  assert.deepEqual(labourPermissions(session, open, true), {
    read: true,
    admin: false,
    edit: false,
    export: true,
  });
  assert.deepEqual(
    labourPermissions({ ...session, currentSiteCode: "C" }, open, true),
    { read: false, admin: false, edit: false, export: false },
  );
  const admin = { ...session, currentSiteCode: "B" };
  assert.deepEqual(labourPermissions(admin, open, false), {
    read: true,
    admin: true,
    edit: false,
    export: false,
  });
  assert.deepEqual(
    labourPermissions(admin, { ...open, may_edit: false }, true),
    { read: true, admin: false, edit: false, export: true },
  );
  assert.deepEqual(labourPermissions(admin, null, true), {
    read: true,
    admin: false,
    edit: false,
    export: false,
  });
});

test("a labour edit is unsaved only once it differs from what opened (#669)", () => {
  const rate = {
    kind: "rate",
    target: { kind: "person", person_id: person },
    name: "Sample Person",
    rate: "30.00",
    from: "2026-12-09",
    clear: false,
  };
  assert.equal(draftChanged(rate, { ...rate }), false);
  assert.equal(draftChanged(rate, { ...rate, rate: "31.00" }), true);
  assert.equal(draftChanged(rate, { ...rate, clear: true }), true);
  const category = {
    kind: "time",
    category: { key: null, name: "", multiplier: "1", retired: false },
  };
  assert.equal(
    draftChanged(category, {
      ...category,
      category: { ...category.category, name: "" },
    }),
    false,
  );
  assert.equal(
    draftChanged(category, {
      ...category,
      category: { ...category.category, name: "Weekend" },
    }),
    true,
  );
  const scope = { from: "2026-12-01", to: "2026-12-07", people: "everyone" };
  assert.equal(draftChanged(scope, { ...scope }), false);
  assert.equal(draftChanged(scope, { ...scope, people: [person] }), true);
  assert.equal(
    draftChanged(
      { ...scope, people: [person] },
      { ...scope, people: [person] },
    ),
    false,
  );
});
