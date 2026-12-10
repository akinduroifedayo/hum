import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { dayIn, type Role } from "@hum/session";
import {
  noonZone,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Work order cost, the time sheet CSV and labour in the audit trail (#416;
// Labour and other cost rules 6, 7, 9 and 10), per role, before and after
// the Admin opens labour cost. Sample: Lakeside Plant; Ana Admin, Mo
// Manager, Sam Kim supervises, Priya Nair plans, Vic Viewer reads, Dana
// Reyes works "Realign conveyor drive" with Kai Brandt of Northside
// Mechanical, a guest.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

let h: SyncHarness;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();

const staff: Record<string, [string, Role]> = {
  Admin: ["Ana Admin", "Admin"],
  Manager: ["Mo Manager", "Manager"],
  Supervisor: ["Sam Kim", "Supervisor"],
  Planner: ["Priya Nair", "Planner"],
  Viewer: ["Vic Viewer", "Viewer"],
  Technician: ["Dana Reyes", "Technician"],
};
/** Readers who may not see labour money until the site opens it. */
const closedTo = ["Technician", "Supervisor", "Viewer"];

async function request(
  who: string,
  method: string,
  path: string,
  body?: unknown,
) {
  return h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(tokens.get(who) ?? ""),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function call(who: string, method: string, path: string, body?: unknown) {
  const res = await request(who, method, path, body);
  return { status: res.status, body: (await res.json()) as Answer };
}

const id = (who: string) => ids.get(who) as string;
const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();
// A zone at midday, so "today" holds for the whole run (#608).
const zone = noonZone();
const today = () => dayIn(zone, new Date());
const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

let site: string;
let wo: string;

before(async () => {
  h = await startSyncHarness();
  for (const [who, [name]] of Object.entries(staff)) {
    ids.set(who, await h.person(name));
    tokens.set(who, (await h.signIn(id(who))).token);
  }
  const made = await h.createSite("Lakeside Plant", [], undefined, zone);
  site = made.id;
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, [, role]] of Object.entries(staff))
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  const created = await call(
    "Planner",
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      asset_id: asset.id,
      location_id: null,
      title: "Realign conveyor drive",
      work_type: "corrective",
      urgency: "normal",
    },
  );
  assert.equal(created.status, 201);
  wo = created.body.work_order.id;

  const invited = await call("Planner", "POST", `/api/sites/${site}/guests`, {
    name: "Kai Brandt",
    email: "kai.brandt@northside.example",
    ends_on: "2099-12-31",
  });
  assert.equal(invited.status, 201, JSON.stringify(invited.body));
  const used = await call("", "POST", `/api/links/${invited.body.link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.equal(used.status, 200);
  ids.set("Guest", invited.body.guest.id);
  tokens.set("Guest", used.body.token);
  const planned = await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
    lead_id: id("Technician"),
    assignee_ids: [id("Guest")],
  });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));

  // Rates from today: Dana 60, the guest default 75 (both Admin only).
  for (const [target, rate] of [
    [{ kind: "person", person_id: id("Technician") }, "60"],
    [{ kind: "guest_default" }, "75"],
  ] as const) {
    const set = await call("Admin", "POST", `/api/sites/${site}/labour-rates`, {
      target,
      rate,
      from: today(),
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));
  }
  // Two minutes each: Dana's as Overtime (3.00), the guest's Normal (2.50).
  for (const [who, category] of [
    ["Technician", "overtime"],
    ["Guest", undefined],
  ] as const) {
    const added = await call(who, "POST", `/api/work-orders/${wo}/time`, {
      kind: "manual",
      started_at: minutesAgo(3),
      ended_at: minutesAgo(1),
      ...(category ? { category } : {}),
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
  }
});

after(() => h.close());

const cost = (who: string) => call(who, "GET", `/api/work-orders/${wo}/cost`);

async function timeSheet(who: string, query: Record<string, string> = {}) {
  const res = await request(
    who,
    "GET",
    `/api/sites/${site}/time-sheet?${new URLSearchParams({
      from: shift(today(), -1),
      to: shift(today(), 1),
      ...query,
    })}`,
  );
  return {
    status: res.status,
    type: res.headers.get("content-type"),
    text: await res.text(),
  };
}

/** A CSV answer's rows, each cell unquoted. */
const rowsOf = (csv: string) =>
  csv
    .replace(/^﻿/, "")
    .trimEnd()
    .split("\r\n")
    .map((line) =>
      line
        .slice(1, -1)
        .split('","')
        .map((cell) => cell.replace(/""/g, '"')),
    );

async function trail(who: string, query: Record<string, string> = {}) {
  const seen = await call(
    who,
    "GET",
    `/api/sites/${site}/audit?${new URLSearchParams(query)}`,
  );
  assert.equal(seen.status, 200, `${who} ${JSON.stringify(seen.body)}`);
  return seen.body.entries as Answer[];
}

/** The site's Activity, which every reader of the site may open. */
const siteActivity = () => ({ table: "site", record: site });

const fieldOf = (entry: Answer | undefined, name: string) =>
  entry?.fields.find((f: Answer) => f.name === name);

async function openLabour() {
  const setting = (await call("Admin", "GET", `/api/sites/${site}/labour`)).body
    .setting;
  const opened = await call("Admin", "PUT", `/api/sites/${site}/labour`, {
    version: setting.version,
    labour_cost_open: true,
    categories: setting.categories.map((c: Answer) => ({
      key: c.key,
      name: c.name,
      multiplier: c.multiplier,
      retired: c.retired_at !== null,
    })),
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
}

describe("labour cost sheets (#416)", () => {
  it("sums a work order's cost by kind, with labour only for Managers and Admins while closed (rules 6 and 7)", async () => {
    for (const who of ["Manager", "Admin"]) {
      const seen = await cost(who);
      assert.equal(seen.status, 200, who);
      assert.deepEqual(
        seen.body,
        {
          currency: "EUR",
          labour: { ms: seen.body.labour.ms, lines: 2, amount: "5.50" },
          // Nothing records parts or services yet: zero, never estimated.
          parts: { amount: "0.00", lines: 0 },
          services: { amount: "0.00", lines: 0 },
          other: { amount: "0.00", lines: 0 },
          total: "5.50",
          excludes_labour: false,
        },
        who,
      );
      assert.ok(seen.body.labour.ms >= 240_000, who);
    }
    for (const who of [...closedTo, "Guest"]) {
      const seen = await cost(who);
      assert.equal(seen.status, 200, who);
      assert.equal("amount" in seen.body.labour, false, who);
      assert.ok(seen.body.labour.ms > 0, who);
      // The total leaves labour out, so subtracting can't reveal it.
      assert.equal(seen.body.total, "0.00", who);
      assert.equal(seen.body.excludes_labour, true, who);
    }
    // A guest's summary counts only their own time (#176).
    assert.equal((await cost("Guest")).body.labour.lines, 1);
    // A work order the reader can't see answers like one that doesn't exist.
    const missing = await call(
      "Admin",
      "GET",
      `/api/work-orders/${randomUUID()}/cost`,
    );
    assert.equal(missing.status, 404);
  });

  it("exports the time sheet to Managers and Admins only, with No rate for Admins (rule 9)", async () => {
    const admin = await timeSheet("Admin");
    assert.equal(admin.status, 200, admin.text);
    assert.equal(admin.type, "text/csv; charset=utf-8");
    const [header, ...rows] = rowsOf(admin.text);
    assert.deepEqual(header, [
      "Person",
      "Work order",
      "Work order title",
      `Started (${zone})`,
      `Ended (${zone})`,
      "Category",
      "Hours",
      "Rate (EUR an hour)",
      "Multiplier",
      "Cost (EUR)",
      "No rate",
    ]);
    assert.deepEqual(
      rows.map((r) => [r[0], r[2], r[5], r[6], r[7], r[8], r[9], r[10]]),
      [
        [
          "Dana Reyes",
          "Realign conveyor drive",
          "Overtime",
          "0.03",
          "60.00",
          "1.50",
          "3.00",
          "No",
        ],
        [
          "Kai Brandt",
          "Realign conveyor drive",
          "Normal",
          "0.03",
          "75.00",
          "1.00",
          "2.50",
          "No",
        ],
      ],
    );
    assert.match(rows[0]?.[1] ?? "", /^WO-\d+$/);

    const manager = rowsOf((await timeSheet("Manager")).text);
    assert.equal(manager[0]?.includes("No rate"), false);
    assert.equal(manager.length, 3);
    // One person, and a period with no time.
    const dana = rowsOf(
      (await timeSheet("Manager", { person: id("Technician") })).text,
    );
    assert.deepEqual(
      dana.slice(1).map((r) => r[0]),
      ["Dana Reyes"],
    );
    const empty = rowsOf(
      (await timeSheet("Manager", { from: "2026-01-01", to: "2026-01-31" }))
        .text,
    );
    assert.equal(empty.length, 1);

    const badQueries: Record<string, string>[] = [
      { from: "2026-02-01", to: "2026-01-01" },
      { from: "yesterday" },
      { person: "dana" },
      { from: "2024-01-01", to: "2026-01-01" },
    ];
    for (const query of badQueries) {
      const bad = await timeSheet("Admin", query);
      assert.equal(bad.status, 400, JSON.stringify(query));
    }
    for (const who of [...closedTo, "Planner"]) {
      const refused = await timeSheet(who);
      assert.equal(refused.status, 403, who);
    }
    assert.ok([403, 404].includes((await timeSheet("Guest")).status));
  });

  it("lists each person's roles at the site in the spec's order, none for a guest", async () => {
    const setSamRoles = (roles: Role[]) =>
      withActor(h.pool, h.admin, (tx) =>
        tx.client.query(
          "UPDATE site_member SET roles = $3 WHERE site_id = $1 AND person_id = $2",
          [site, id("Supervisor"), roles],
        ),
      );
    await setSamRoles(["Supervisor", "Planner"]);
    const labour = await call("Admin", "GET", `/api/sites/${site}/labour`);
    await setSamRoles(["Supervisor"]);
    assert.equal(labour.status, 200);
    const rolesOf = (who: string) =>
      labour.body.people.find((p: Answer) => p.person_id === id(who))?.roles;
    assert.deepEqual(rolesOf("Technician"), ["Technician"]);
    assert.deepEqual(rolesOf("Supervisor"), ["Planner", "Supervisor"]);
    assert.deepEqual(rolesOf("Guest"), []);
  });

  it("records rates in the trail and hides their values from those who may not see rates (rule 7)", async () => {
    const rateEntries = async (who: string) =>
      (await trail(who, siteActivity())).filter((e) =>
        ["Labour rate set", "Default guest rate set"].includes(e.action),
      );
    for (const who of ["Manager", "Admin"]) {
      const entries = await rateEntries(who);
      assert.equal(entries.length, 2, who);
      const dana = entries.find((e) => e.action === "Labour rate set");
      assert.equal(fieldOf(dana, "Hourly rate")?.after, "60.00 EUR an hour");
      assert.equal(fieldOf(dana, "Person")?.after, "Dana Reyes");
      assert.ok(fieldOf(dana, "From")?.after);
      assert.equal(dana?.actorName, "Ana Admin");
    }
    for (const who of closedTo) {
      const entries = await rateEntries(who);
      assert.equal(entries.length, 2, who);
      for (const entry of entries) {
        assert.equal(fieldOf(entry, "Hourly rate")?.after, "Hidden", who);
        // No field carries the amount in any form.
        for (const field of entry.fields)
          assert.doesNotMatch(String(field.after), /60|75|EUR/, who);
      }
    }
    // The site trail (Managers and Admins) words them the same way.
    const managerTrail = (await trail("Manager", { kind: "Settings" })).find(
      (e) => e.action === "Labour rate set",
    );
    assert.equal(
      fieldOf(managerTrail, "Hourly rate")?.after,
      "60.00 EUR an hour",
    );
    // The audit CSV goes through the same words.
    const exported = await request(
      "Manager",
      "POST",
      `/api/sites/${site}/audit/exports`,
      {},
    );
    assert.equal(exported.status, 200);
    assert.match(await exported.text(), /60\.00 EUR an hour/);
  });

  it("opens labour cost to every reader but a guest, in the trail, keeping rates and the time sheet with Managers and Admins (rules 7 and 9)", async () => {
    await openLabour();
    const opened = (await trail("Viewer", siteActivity())).find(
      (e) => e.action === "Labour cost opened to everyone who reads the site",
    );
    assert.ok(opened);
    assert.deepEqual(
      fieldOf(opened, "Labour cost open to everyone who reads the site"),
      {
        name: "Labour cost open to everyone who reads the site",
        before: "No",
        after: "Yes",
      },
    );
    for (const who of closedTo) {
      const seen = (await cost(who)).body;
      assert.equal(seen.labour.amount, "5.50", who);
      assert.equal(seen.total, "5.50", who);
      assert.equal(seen.excludes_labour, false, who);
      assert.equal((await timeSheet(who)).status, 403, who);
      for (const entry of (await trail(who, siteActivity())).filter(
        (e) => e.action === "Labour rate set",
      ))
        assert.equal(fieldOf(entry, "Hourly rate")?.after, "Hidden", who);
    }
    const guest = (await cost("Guest")).body;
    assert.equal("amount" in guest.labour, false);
    assert.equal(guest.total, "0.00");
    assert.equal(guest.excludes_labour, true);
  });

  it("records a category correction on the work order's Activity with the category it was (rule 8)", async () => {
    const labour = (
      await call("Supervisor", "GET", `/api/work-orders/${wo}/labour`)
    ).body;
    const dana = labour.lines.find(
      (l: Answer) => l.person_id === id("Technician"),
    );
    const fixed = await call(
      "Supervisor",
      "POST",
      `/api/work-order-time/${dana.time_id}/category`,
      {
        category: "travel",
        reason: "Drive to the Northside warehouse",
        replaces: dana.cost_id,
      },
    );
    assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
    for (const who of ["Technician", "Viewer", "Admin"]) {
      const entry = (
        await trail(who, { record: wo, table: "work_order" })
      ).find((e) => e.action === "Time category corrected");
      assert.ok(entry, who);
      assert.equal(entry.actorName, "Sam Kim", who);
      assert.deepEqual(
        entry.fields.map((f: Answer) => [f.name, f.before, f.after]),
        [
          ["Whose time", null, "Dana Reyes"],
          ["Time category", "Overtime", "Travel"],
          ["Reason", null, "Drive to the Northside warehouse"],
        ],
        who,
      );
    }
    // Parts cost books stay untouched (rule 10): labour writes nothing else.
    assert.equal((await cost("Admin")).body.parts.amount, "0.00");
  });

  // Last: it ends a worker's access. DESIGN.md "Export time sheets: People
  // picker (#416)", The Period answer.
  it("answers the export's People picker for a Period: who, their entry counts as the CSV holds them, the site total and whether any time exists (rule 9)", async () => {
    const lee = await h.person("Lee Ortiz");
    ids.set("Lee", lee);
    tokens.set("Lee", (await h.signIn(lee)).token);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: lee,
        roles: ["Technician"],
      }),
    );
    const planned = await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      assignee_ids: [id("Guest"), lee],
    });
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
    for (const minutes of [9, 6]) {
      const added = await call("Lee", "POST", `/api/work-orders/${wo}/time`, {
        kind: "manual",
        started_at: minutesAgo(minutes),
        ended_at: minutesAgo(minutes - 2),
      });
      assert.equal(added.status, 201, JSON.stringify(added.body));
    }
    const ended = await call(
      "Admin",
      "POST",
      `/api/people/${lee}/end-access`,
      {},
    );
    assert.equal(ended.status, 200, JSON.stringify(ended.body));

    const answer = async (who: string, query: Record<string, string> = {}) =>
      call(
        who,
        "GET",
        `/api/sites/${site}/time-sheet/people?${new URLSearchParams({
          from: shift(today(), -1),
          to: shift(today(), 1),
          ...query,
        })}`,
      );
    const csvRows = async (who: string, query: Record<string, string> = {}) =>
      rowsOf((await timeSheet(who, query)).text).length - 1;

    const idOf = new Map([
      ...Object.entries(staff).map(([who, [name]]) => [name, id(who)] as const),
      ["Kai Brandt", id("Guest")],
      ["Lee Ortiz", lee],
      ["Ada Admin", h.admin],
    ]);
    for (const who of ["Manager", "Admin"]) {
      const seen = await answer(who);
      assert.equal(seen.status, 200, JSON.stringify(seen.body));
      const people = seen.body.people as Answer[];
      // A–Z by name: current access (Ada through her company role) plus
      // Lee, whose access ended but who logged time in the period. Counts
      // only, never money (rule 7).
      assert.deepEqual(
        people.map((p) => [
          p.name,
          p.guest,
          p.roles,
          p.access_ended,
          p.entries,
        ]),
        [
          ["Ada Admin", false, ["Admin"], false, 0],
          ["Ana Admin", false, ["Admin"], false, 0],
          ["Dana Reyes", false, ["Technician"], false, 1],
          ["Kai Brandt", true, [], false, 1],
          ["Lee Ortiz", false, [], true, 2],
          ["Mo Manager", false, ["Manager"], false, 0],
          ["Priya Nair", false, ["Planner"], false, 0],
          ["Sam Kim", false, ["Supervisor"], false, 0],
          ["Vic Viewer", false, ["Viewer"], false, 0],
        ],
        who,
      );
      assert.equal(seen.body.total, 4, who);
      assert.equal(seen.body.any_entries, true, who);
      for (const p of people) {
        assert.equal(p.person_id, idOf.get(p.name) ?? "", `${who} ${p.name}`);
        for (const key of ["rate", "cost", "amount"])
          assert.equal(key in p, false, `${who} ${key}`);
        // N matches the rows the CSV writes; a corrected entry counts once.
        assert.equal(
          p.entries,
          await csvRows(who, { person: p.person_id }),
          `${who} ${p.name}`,
        );
      }
      assert.equal(seen.body.total, await csvRows(who), who);
      assert.equal(
        seen.body.total,
        people.reduce((sum, p) => sum + p.entries, 0),
        who,
      );
    }
    // Search matches email for an Admin only, so only an Admin gets them.
    const admin = (await answer("Admin")).body.people as Answer[];
    const manager = (await answer("Manager")).body.people as Answer[];
    assert.equal(
      admin.find((p) => p.name === "Kai Brandt")?.email,
      "kai.brandt@northside.example",
    );
    assert.equal(
      admin.find((p) => p.name === "Dana Reyes")?.email,
      "dana.reyes@example.test",
    );
    assert.equal(
      manager.some((p) => "email" in p),
      false,
    );

    // A period with no time: current access only, every count 0, and the
    // site still has time entries.
    const quiet = await answer("Manager", {
      from: "2026-01-01",
      to: "2026-01-31",
    });
    assert.equal(quiet.status, 200);
    assert.equal(
      (quiet.body.people as Answer[]).some((p) => p.name === "Lee Ortiz"),
      false,
    );
    assert.equal(
      (quiet.body.people as Answer[]).every((p) => p.entries === 0),
      true,
    );
    assert.equal(quiet.body.total, 0);
    assert.equal(quiet.body.any_entries, true);

    // A site with no time at all says so.
    const empty = await h.createSite("Quiet Yard", [], undefined, zone);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: empty.id,
        person_id: id("Manager"),
        roles: ["Manager"],
      }),
    );
    const none = await call(
      "Manager",
      "GET",
      `/api/sites/${empty.id}/time-sheet/people?from=${today()}&to=${today()}`,
    );
    assert.equal(none.status, 200, JSON.stringify(none.body));
    assert.deepEqual(none.body, {
      people: [
        {
          person_id: h.admin,
          name: "Ada Admin",
          guest: false,
          roles: ["Admin"],
          access_ended: false,
          entries: 0,
        },
        {
          person_id: id("Manager"),
          name: "Mo Manager",
          guest: false,
          roles: ["Manager"],
          access_ended: false,
          entries: 0,
        },
      ],
      total: 0,
      any_entries: false,
    });

    // Rule 9's gate, as the export's.
    const badPeriods: Record<string, string>[] = [
      { from: "2026-02-01", to: "2026-01-01" },
      { from: "yesterday" },
      { from: "2024-01-01", to: "2026-01-01" },
    ];
    for (const query of badPeriods)
      assert.equal(
        (await answer("Admin", query)).status,
        400,
        JSON.stringify(query),
      );
    for (const who of [...closedTo, "Planner"])
      assert.equal((await answer(who)).status, 403, who);
    assert.ok([403, 404].includes((await answer("Guest")).status));
    // The single count it replaces is gone.
    const old = await request(
      "Admin",
      "GET",
      `/api/sites/${site}/time-sheet/count?from=${today()}&to=${today()}`,
    );
    assert.equal(old.status, 404);
  });

  it("lists people whose current access to the site comes from a company role, as the export's gate counts them", async () => {
    const cora = await h.person("Cora Company", "Manager");
    tokens.set("Cora", (await h.signIn(cora)).token);
    const yard = await h.createSite("North Yard", [], undefined, zone);
    const period = `from=${today()}&to=${today()}`;
    // A company Manager may export here with no site role...
    const csv = await request(
      "Cora",
      "GET",
      `/api/sites/${yard.id}/time-sheet?${period}`,
    );
    assert.equal(csv.status, 200);
    // ...so the picker lists them, and the company Admin, with their role.
    const seen = await call(
      "Cora",
      "GET",
      `/api/sites/${yard.id}/time-sheet/people?${period}`,
    );
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    assert.deepEqual(seen.body, {
      people: [
        {
          person_id: h.admin,
          name: "Ada Admin",
          guest: false,
          roles: ["Admin"],
          access_ended: false,
          entries: 0,
        },
        {
          person_id: cora,
          name: "Cora Company",
          guest: false,
          roles: ["Manager"],
          access_ended: false,
          entries: 0,
        },
      ],
      total: 0,
      any_entries: false,
    });
  });
});
