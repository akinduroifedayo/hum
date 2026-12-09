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

// Labour cost (#416; Labour and other cost rules 1 to 4, 7 and 8).
// Sample: Lakeside Plant; Ana Admin sets rates, Mo Manager reads them,
// Sam Kim supervises, Priya Nair plans, Dana Reyes and Marco Velez work
// WO "Realign conveyor drive", Kai Brandt of Northside Mechanical is a guest.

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
  Dana: ["Dana Reyes", "Technician"],
  Marco: ["Marco Velez", "Technician"],
};

async function call(who: string, method: string, path: string, body?: unknown) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(tokens.get(who) ?? ""),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}

const id = (who: string) => ids.get(who) as string;
const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();
// A zone at midday, so "today" holds for the whole run (#608).
const zone = noonZone();
const today = () => dayIn(zone, new Date());

let site: string;
let wo: string;

before(async () => {
  h = await startSyncHarness();
  for (const [who, [name]] of Object.entries(staff)) {
    ids.set(who, await h.person(name));
    tokens.set(who, (await h.signIn(id(who))).token);
  }
  ids.set("Ahmed", await h.person("Ahmed Siddiqui"));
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

  // Kai Brandt, a contractor guest, joins the work.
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
  ids.set("Kai", invited.body.guest.id);
  tokens.set("Kai", used.body.token);
  const planned = await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
    lead_id: id("Dana"),
    assignee_ids: [id("Marco"), id("Kai")],
  });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
});

after(() => h.close());

/** Two minutes of time added by hand, as `who`. */
async function addTime(who: string, category?: string) {
  return call(who, "POST", `/api/work-orders/${wo}/time`, {
    kind: "manual",
    started_at: minutesAgo(3),
    ended_at: minutesAgo(1),
    ...(category ? { category } : {}),
  });
}

const labour = (who: string) =>
  call(who, "GET", `/api/work-orders/${wo}/labour`);
const lineOf = (body: Answer, who: string) =>
  body.lines.filter((l: Answer) => l.person_id === id(who)).at(-1);

describe("labour cost (#416)", () => {
  it("costs time recorded before any rate at zero, flagged No rate for Admins only (rule 1)", async () => {
    const added = await addTime("Marco");
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const seen = await labour("Admin");
    assert.equal(seen.status, 200);
    const line = lineOf(seen.body, "Marco");
    assert.equal(line.cost, "0.00");
    assert.equal(line.no_rate, true);
    assert.equal(line.category.key, "normal");
    const manager = lineOf((await labour("Manager")).body, "Marco");
    assert.equal(manager.cost, "0.00");
    assert.equal(manager.no_rate, undefined);
  });

  it("lets only an Admin set rates, from today or later, for people at the site (rules 1 and 4)", async () => {
    const path = `/api/sites/${site}/labour-rates`;
    const rate = (target: Answer, value: string | null, from = today()) => ({
      target,
      rate: value,
      from,
    });
    for (const who of ["Manager", "Supervisor", "Planner", "Dana"]) {
      const refused = await call(
        who,
        "POST",
        path,
        rate({ kind: "site_default" }, "40"),
      );
      assert.equal(refused.status, 403, who);
    }
    const backdated = await call(
      "Admin",
      "POST",
      path,
      rate({ kind: "site_default" }, "40", "2020-01-01"),
    );
    assert.equal(backdated.status, 400);
    assert.equal(backdated.body.error, "labour_rate_backdated");
    const stranger = await call(
      "Admin",
      "POST",
      path,
      rate({ kind: "person", person_id: id("Ahmed") }, "50"),
    );
    assert.equal(stranger.status, 400);
    assert.equal(stranger.body.error, "labour_rate_person_invalid");

    assert.equal(
      (await call("Admin", "POST", path, rate({ kind: "site_default" }, "40")))
        .status,
      200,
    );
    assert.equal(
      (await call("Admin", "POST", path, rate({ kind: "guest_default" }, "75")))
        .status,
      200,
    );
    const set = await call(
      "Admin",
      "POST",
      path,
      rate({ kind: "person", person_id: id("Dana") }, "60"),
    );
    assert.equal(set.status, 200, JSON.stringify(set.body));
    const people = new Map<string, Answer>(
      set.body.people.map((p: Answer) => [p.name, p]),
    );
    assert.deepEqual(
      {
        rate: people.get("Dana Reyes")?.rate,
        source: people.get("Dana Reyes")?.source,
      },
      { rate: "60.00", source: "person" },
    );
    assert.equal(people.get("Marco Velez")?.source, "site_default");
    assert.equal(people.get("Kai Brandt")?.source, "guest_default");
    assert.equal(set.body.rates[0].set_by_name, "Ana Admin");

    // A Manager reads the rates; no one else does.
    assert.equal(
      (await call("Manager", "GET", `/api/sites/${site}/labour`)).status,
      200,
    );
    for (const who of ["Supervisor", "Planner", "Viewer", "Dana", "Kai"]) {
      const refused = await call(who, "GET", `/api/sites/${site}/labour`);
      assert.ok([403, 404].includes(refused.status), who);
    }
  });

  it("keeps every category, keeps Normal live and lets only an Admin edit the list (rule 2)", async () => {
    const path = `/api/sites/${site}/labour`;
    const first = await call(
      "Dana",
      "GET",
      `/api/sites/${site}/time-categories`,
    );
    assert.equal(first.status, 200);
    assert.deepEqual(
      first.body.categories.map((c: Answer) => [c.key, c.name, c.multiplier]),
      [
        ["normal", "Normal", "1"],
        ["overtime", "Overtime", "1.5"],
        ["travel", "Travel", "1"],
      ],
    );
    const list = first.body.categories.map((c: Answer) => ({
      key: c.key,
      name: c.name,
      multiplier: c.multiplier,
      retired: false,
    }));
    const body = (categories: Answer[], version = 0) => ({
      version,
      labour_cost_open: false,
      categories,
    });
    assert.equal((await call("Manager", "PUT", path, body(list))).status, 403);
    const dropped = await call("Admin", "PUT", path, body(list.slice(0, 2)));
    assert.equal(dropped.status, 409);
    assert.equal(dropped.body.error, "time_category_kept");
    const normalRetired = await call(
      "Admin",
      "PUT",
      path,
      body(list.map((c: Answer) => ({ ...c, retired: c.key === "normal" }))),
    );
    assert.equal(normalRetired.body.error, "time_category_normal_kept");

    const saved = await call(
      "Admin",
      "PUT",
      path,
      body([
        ...list.map((c: Answer) => ({ ...c, retired: c.key === "travel" })),
        {
          key: null,
          name: "Weekend call-out",
          multiplier: "2",
          retired: false,
        },
      ]),
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.setting.version, 1);
    const weekend = saved.body.setting.categories.at(-1);
    assert.equal(weekend.name, "Weekend call-out");
    const stale = await call("Admin", "PUT", path, body(list));
    assert.equal(stale.body.error, "labour_changed");

    // A retired or unknown category takes no new time.
    for (const category of ["travel", "night-shift"]) {
      const refused = await addTime("Dana", category);
      assert.equal(refused.status, 409, category);
      assert.equal(refused.body.error, "work_order_time_category_invalid");
    }
    // Bring Travel back for the correction below.
    const restored = await call(
      "Admin",
      "PUT",
      path,
      body(
        saved.body.setting.categories.map((c: Answer) => ({
          key: c.key,
          name: c.name,
          multiplier: c.multiplier,
          retired: false,
        })),
        1,
      ),
    );
    assert.equal(restored.status, 200);
  });

  it("fixes the rate and multiplier when time is recorded (rule 3)", async () => {
    const added = await addTime("Dana", "overtime");
    assert.equal(added.status, 201, JSON.stringify(added.body));
    // Two minutes at 60.00 an hour, times 1.5.
    let line = lineOf((await labour("Admin")).body, "Dana");
    assert.deepEqual(
      [
        line.rate,
        line.category.key,
        line.category.multiplier,
        line.cost,
        line.no_rate,
      ],
      ["60.00", "overtime", "1.50", "3.00", false],
    );
    // A later rate and multiplier change leaves it as recorded.
    await call("Admin", "POST", `/api/sites/${site}/labour-rates`, {
      target: { kind: "person", person_id: id("Dana") },
      rate: "90",
      from: today(),
    });
    const setting = (await call("Admin", "GET", `/api/sites/${site}/labour`))
      .body.setting;
    await call("Admin", "PUT", `/api/sites/${site}/labour`, {
      version: setting.version,
      labour_cost_open: false,
      categories: setting.categories.map((c: Answer) => ({
        key: c.key,
        name: c.name,
        multiplier: c.key === "overtime" ? "2" : c.multiplier,
        retired: false,
      })),
    });
    line = lineOf((await labour("Admin")).body, "Dana");
    assert.deepEqual(
      [line.rate, line.category.multiplier, line.cost],
      ["60.00", "1.50", "3.00"],
    );
  });

  it("shows labour money only to Managers and Admins, or every reader once the site opens it, never a guest (rule 7)", async () => {
    const guestTime = await addTime("Kai");
    assert.equal(guestTime.status, 201, JSON.stringify(guestTime.body));
    const kept = ["Supervisor", "Planner", "Viewer", "Dana", "Kai"];
    for (const who of kept) {
      const seen = await labour(who);
      assert.equal(seen.status, 200, who);
      assert.equal(seen.body.total_cost, undefined, who);
      assert.equal(seen.body.excludes_labour, true, who);
      assert.ok(seen.body.lines.length > 0, who);
      for (const line of seen.body.lines) {
        assert.equal(line.cost, undefined, who);
        assert.equal(line.rate, undefined, who);
        assert.equal(line.no_rate, undefined, who);
        assert.ok(line.ms > 0, who);
      }
    }
    // A guest sees only their own time, at the default guest rate when costed.
    const kai = (await labour("Kai")).body;
    assert.ok(kai.lines.every((l: Answer) => l.person_id === id("Kai")));
    const admin = (await labour("Admin")).body;
    assert.equal(lineOf(admin, "Kai").rate, "75.00");
    assert.equal(admin.excludes_labour, false);
    // Marco 0.00 (no rate), Dana 3.00, Kai 2 minutes at 75.00 = 2.50.
    assert.equal(admin.total_cost, "5.50");

    const setting = (await call("Admin", "GET", `/api/sites/${site}/labour`))
      .body.setting;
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
    for (const who of ["Supervisor", "Planner", "Viewer", "Dana"]) {
      const seen = (await labour(who)).body;
      assert.equal(seen.total_cost, admin.total_cost, who);
      assert.equal(lineOf(seen, "Dana").cost, "3.00", who);
      // Rates stay with Managers and Admins.
      assert.equal(lineOf(seen, "Dana").rate, undefined, who);
    }
    const guest = (await labour("Kai")).body;
    assert.equal(guest.total_cost, undefined);
    assert.equal(lineOf(guest, "Kai").cost, undefined);
  });

  it("lets a Supervisor correct a category as a new entry with a reason, keeping the original (rule 8)", async () => {
    const before = lineOf((await labour("Admin")).body, "Dana");
    const path = `/api/work-order-time/${before.time_id}/category`;
    const correction = {
      category: "travel",
      reason: "Drive to the Northside warehouse, not overtime",
      replaces: before.cost_id,
    };
    for (const who of ["Admin", "Manager", "Planner", "Dana"]) {
      const refused = await call(who, "POST", path, correction);
      assert.equal(refused.status, 403, who);
    }
    const blank = await call("Supervisor", "POST", path, {
      ...correction,
      reason: "  ",
    });
    assert.equal(blank.status, 400);
    const same = await call("Supervisor", "POST", path, {
      ...correction,
      category: "overtime",
    });
    assert.equal(same.body.error, "time_category_unchanged");

    const fixed = await call("Supervisor", "POST", path, correction);
    assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
    const line = lineOf((await labour("Admin")).body, "Dana");
    // The rate stays as recorded; Travel's multiplier is 1.
    assert.deepEqual(
      [line.category.key, line.rate, line.cost],
      ["travel", "60.00", "2.00"],
    );
    assert.equal(line.corrections.length, 1);
    assert.deepEqual(
      {
        from: line.corrections[0].from_category,
        to: line.corrections[0].to_category,
        by: line.corrections[0].by_name,
        reason: line.corrections[0].reason,
      },
      {
        from: "Overtime",
        to: "Travel",
        by: "Sam Kim",
        reason: correction.reason,
      },
    );
    const rows = await h.pool.query(
      "SELECT kind, category_key FROM work_order_time_cost WHERE time_id = $1 ORDER BY created_at",
      [before.time_id],
    );
    assert.deepEqual(
      rows.rows.map((r) => [r.kind, r.category_key]),
      [
        ["recorded", "overtime"],
        ["corrected", "travel"],
      ],
    );
    // A correction from what the Supervisor saw before is refused: the first stands.
    const stale = await call("Supervisor", "POST", path, {
      ...correction,
      category: "normal",
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, "time_category_changed");
  });
});
