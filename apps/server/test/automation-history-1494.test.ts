import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { updateRecord } from "@hum/db";
import {
  type AuditEntryView,
  type AuditPage,
  parseAgentWithKey,
  parseGuestInvited,
} from "@hum/session";
import { asSystem } from "../src/close-out.ts";
import { automationPlant } from "./automation-plant.ts";
import {
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** What automation rules did, and what was done to them, as Activity and the audit trail tell it (#1494). */

let h: SyncHarness;
let at: Awaited<ReturnType<typeof automationPlant>>;
let manager: string;

before(async () => {
  h = await startSyncHarness();
  at = await automationPlant(h);
  manager = (await at.member("Mona Manager", "Manager")).person;
});
after(() => h?.close());

const trail = async (who: string, query = ""): Promise<AuditPage> =>
  at.read(who, `/api/sites/${at.site}/audit${query && `?${query}`}`);
const activity = async (who: string, table: string, record: string) =>
  (await trail(who, `table=${table}&record=${record}`)).entries;
const byRule = (entries: readonly AuditEntryView[]) =>
  entries.filter((e) => e.source === "Automation rule");
/** A rule's own entries, oldest first. */
const historyOf = async (rule: string) =>
  (await trail(manager, `record=${rule}`)).entries.reverse();
const fieldsOf = (entry: AuditEntryView | undefined) =>
  (entry?.fields ?? []).map((f) => [f.name, f.before, f.after]);

test("a run that did something is one entry on its record, by the rule and nobody else", async () => {
  const rule = await at.addOn(at.planner, at.site, at.rule());
  const order = await at.raise();
  await at.run([order]);

  const entries = await activity(manager, "work_order", order);
  const [entry, ...more] = byRule(entries);
  assert.ok(entry);
  assert.deepEqual(more, []);
  const { action, actorName, actorId, actorRole, sourceBy, table } = entry;
  assert.deepEqual(
    { action, actorName, actorId, actorRole, sourceBy, table },
    {
      action: "Notice raised by rule “Line 3 breakdowns”",
      actorName: "Line 3 breakdowns",
      actorId: "system:automation",
      actorRole: null,
      sourceBy: { name: "Priya Sample", role: "Planner", company: false },
      table: "work_order",
    },
  );
  assert.deepEqual(
    [entry.recordId, entry.kind, entry.activityKind, entry.fields],
    [order, "Work orders", "Work", []],
  );
  assert.equal(entry.created, false);
  const own = entries.filter((e) => e.source === "Person");
  assert.deepEqual(
    own.map((e) => [e.actorId, e.created]),
    [[at.planner, true]],
    "the change that started it keeps its own entry",
  );
  assert.deepEqual(byRule((await trail(manager, `record=${order}`)).entries), [
    entry,
  ]);
  await at.pause(at.planner, at.site, rule);
});

test("a run that did nothing shows nothing", async () => {
  const id = await at.addOn(at.planner, at.site, at.rule({ name: "Idle" }));
  const order = await at.raise();
  await at.deliver(
    (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE record_id = $1",
        [order],
      )
    ).rows.map((r) => r.id),
    async () => null,
  );
  const { rows } = await h.pool.query(
    "SELECT did FROM automation_rule_run WHERE rule_id = $1",
    [id],
  );
  assert.deepEqual(rows, [{ did: [] }]);
  assert.deepEqual(byRule(await activity(manager, "work_order", order)), []);
  await at.pause(at.planner, at.site, id);
});

test("each record's Activity and Kind hold what a rule did there", async () => {
  const pm = await at.make("pm", {
    site_id: at.site,
    asset_id: at.pump,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: "2026-12-01",
  });
  for (const [table, record, event, change, kind] of [
    ["asset", at.pump, "asset_changed", { name: "Feed pump 2" }, "Assets"],
    ["location", at.line, "location_changed", { name: "Line 3B" }, "Locations"],
    ["pm", pm, "pm_changed", { title: "Grease them" }, "Work orders"],
  ] as const) {
    const name = `On ${table}`;
    const rule = await at.addOn(
      at.planner,
      at.site,
      at.rule({ name, event, conditions: [] }),
    );
    await at.edit(table, record, change);
    await at.run([record], event);
    const found = byRule(await activity(manager, table, record));
    assert.deepEqual(
      found.map((e) => [e.action, e.kind, e.table, e.recordId]),
      [[`Notice raised by rule “${name}”`, kind, table, record]],
    );
    await at.pause(at.planner, at.site, rule);
  }
});

test("an entry keeps the names and the role there were then", async () => {
  const author = await at.member("Lena Sample", "Planner");
  const rule = await at.addOn(
    author.person,
    at.site,
    at.rule({ name: "As it was" }),
  );
  const order = await at.raise();
  await at.run([order]);
  const seen = async (who = manager) =>
    byRule(await activity(who, "work_order", order)).map(
      ({ action, actorName, sourceBy }) => ({ action, actorName, sourceBy }),
    );
  const before = await seen();
  assert.deepEqual(before, [
    {
      action: "Notice raised by rule “As it was”",
      actorName: "As it was",
      sourceBy: { name: "Lena Sample", role: "Planner", company: false },
    },
  ]);
  await at.change(manager, at.site, rule, { name: "Renamed since" });
  assert.deepEqual(await seen(), before);
  await at.edit("person", author.person, { name: "Lena Married" });
  assert.deepEqual(await seen(), before);
  await at.edit("site_member", author.membership, { roles: ["Technician"] });
  assert.deepEqual(await seen(), before);
  await at.edit("person", author.person, {
    access_ended_at: new Date(),
    access_ended_by: h.admin,
  });
  assert.deepEqual(await seen(), before);
  await at.remove("automation_rule", rule);
  assert.deepEqual(await seen(), before);
});

test("only someone who may build rules gets a rule's id, and only while it is on the list", async () => {
  const viewer = (await at.member("Vera Viewer", "Viewer")).person;
  const requester = (await at.member("Rene Requester", "Requester")).person;
  const invited = await at.call(
    at.planner,
    "POST",
    `/api/sites/${at.site}/guests`,
    {
      name: "Sample Contractor",
      email: "sample.contractor@example.test",
      ends_on: "2099-12-31",
    },
  );
  const guest = parseGuestInvited(invited.json()).guest.id;
  await at.as(h.admin, (tx) =>
    tx.client.query(
      `UPDATE login SET link_hash = NULL, link_kind = NULL, link_expires_at = NULL,
         password_hash = (SELECT password_hash FROM login WHERE person_id = $2)
       WHERE person_id = $1`,
      [guest, at.tech],
    ),
  );
  const guestIn = await h.auth.signIn({
    email: "sample.contractor@example.test",
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(guestIn.ok);

  const rule = await at.addOn(at.planner, at.site, at.rule({ name: "Linked" }));
  const order = await at.raise();
  await at.run([order]);
  const path = `/api/sites/${at.site}/audit?table=work_order&record=${order}`;
  const as = async (who: Parameters<typeof at.call>[0]) => {
    const { status, text, json } = await at.call(who, "GET", path);
    const entry =
      status === 200 ? byRule((json() as AuditPage).entries)[0] : undefined;
    return { status, holds: text.includes(rule), id: entry?.ruleId, entry };
  };
  for (const who of [at.planner, manager, h.admin])
    assert.equal((await as(who)).id, rule);
  for (const who of [viewer, at.tech]) {
    const { status, holds, id, entry } = await as(who);
    assert.deepEqual([status, holds, id], [200, false, undefined]);
    assert.equal(entry?.action, "Notice raised by rule “Linked”");
  }
  await at.edit("work_order", order, { assignee_ids: JSON.stringify([guest]) });
  for (const who of [requester, h.bearer(guestIn.token)]) {
    const { status, holds } = await as(who);
    assert.deepEqual([status, holds], [404, false]);
  }
  await at.remove("automation_rule", rule);
  for (const who of [at.planner, manager]) {
    const { holds, id, entry } = await as(who);
    assert.deepEqual([holds, id], [false, undefined]);
    assert.equal(entry?.action, "Notice raised by rule “Linked”");
  }
});

test("the source filter, search, the export and list_audit_entries hold a rule's entries", async () => {
  const rule = await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Everywhere" }),
  );
  const order = await at.raise("Gearbox weeps oil");
  await at.run([order]);
  const title = "Notice raised by rule “Everywhere”";
  const source = encodeURIComponent("Automation rule");
  const found = await trail(manager, `source=${source}&q=weeps`);
  assert.deepEqual(
    found.entries.map((e) => e.action),
    [title],
  );
  assert.equal(found.total, 1);
  assert.equal(found.activityCounts["Automation rule"], 1);
  assert.deepEqual(
    (await trail(manager, `kind=Settings&source=${source}`)).entries,
    [],
  );
  const exported = await at.call(
    manager,
    "POST",
    `/api/sites/${at.site}/audit/exports`,
    { record: order },
  );
  assert.equal(exported.status, 200, exported.text);
  const line = exported.text.split("\r\n").find((l) => l.includes(title));
  assert.ok(line);
  assert.ok(
    line.includes(
      '"Automation rule","Everywhere","Rule by Priya Sample","Planner"',
    ),
    line,
  );
  assert.ok(!exported.text.includes(rule));

  const made = await at.call(h.admin, "POST", "/api/agents", {
    kind: "agent",
    name: "Sample reader",
    acts_for_id: null,
    sites: [{ site_id: at.site, roles: ["Manager"] }],
    company_role: null,
  });
  const { key } = parseAgentWithKey(made.json());
  const answer = await at.call(
    {
      ...h.bearer(key.key),
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": "list_audit_entries",
      "X-Hum-Audit-Sources": "Person,Automation rule",
    },
    "POST",
    "/api/mcp",
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "list_audit_entries",
        arguments: { site_id: at.site, record: order },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
  );
  assert.equal(answer.status, 200, answer.text);
  assert.ok(answer.text.includes(title), answer.text);
  await at.pause(at.planner, at.site, rule);
});

test("a rule's history names everything done to it", async () => {
  const id = await at.add(at.planner, at.site, at.rule({ name: "Told" }));
  await at.switchOn(at.planner, at.site, id);
  await at.pause(manager, at.site, id);
  await at.switchOn(at.planner, at.site, id);
  const byHum = (hum_reason: string) =>
    at.as(at.planner, (tx) =>
      asSystem(tx, "pause", ["system:automation", "", "", "hum"], (hum) =>
        updateRecord(hum, "automation_rule", id, {
          state: "paused_by_hum",
          state_by: null,
          hum_reason,
          state_at: new Date(),
        }),
      ),
    );
  await byHum("too_many_runs");
  await at.switchOn(at.planner, at.site, id);
  await byHum("author_gone");
  await at.switchOn(manager, at.site, id);
  await at.edit("person", at.planner, { name: "Priya Married" });
  await at.edit("person", manager, { name: "Mona Married" });
  await at.change(at.planner, at.site, id, { name: "Told again" });
  await at.remove("automation_rule", id, manager);

  const history = await historyOf(id);
  assert.deepEqual(
    history.map((e) => [e.action, e.source, e.actorName]),
    [
      ["Automation rule “Told” added", "Person", "Priya Sample"],
      ["Automation rule “Told” switched on", "Person", "Priya Sample"],
      ["Automation rule “Told” paused", "Person", "Mona Manager"],
      ["Automation rule “Told” resumed", "Person", "Priya Sample"],
      ["Automation rule “Told” paused by Hum", "Hum", "Hum"],
      ["Automation rule “Told” resumed", "Person", "Priya Sample"],
      ["Automation rule “Told” paused by Hum", "Hum", "Hum"],
      ["Automation rule “Told” resumed", "Person", "Mona Manager"],
      ["Automation rule “Told again” changed", "Person", "Priya Married"],
      ["Automation rule “Told again” removed", "Person", "Mona Married"],
    ],
  );
  assert.ok(
    history.every(
      (e) => e.kind === "Settings" && e.table === "site" && !e.created,
    ),
  );
  const why = (reason: string) => [["Why", null, reason]];
  assert.deepEqual(history.map(fieldsOf).slice(1, 9), [
    [],
    [],
    [],
    why("It ran more than 100 times in an hour."),
    [],
    why("Its author can’t build rules here any more."),
    [["Author", "Priya Sample", "Mona Manager"]],
    [["Rule name", "Told", "Told again"]],
  ]);
});

test("what a rule matches and does reads as words, for things since removed too", async () => {
  const [sub, shift, crew] = [
    await at.make("work_sub_type", {
      organisation_id: (
        await h.pool.query("SELECT organisation_id AS id FROM site LIMIT 1")
      ).rows[0].id,
      work_type: "breakdown",
      name: "Leak",
    }),
    await at.make("site_shift", {
      site_id: at.site,
      name: "Nights",
      start_time: "22:00",
      end_time: "06:00",
      days_of_week: [1, 2, 3],
      effective_on: "2026-01-01",
    }),
    await at.make("site_crew", {
      site_id: at.site,
      name: "Crew B",
      member_ids: JSON.stringify([at.tech]),
    }),
  ];
  const helper = await at.member("Olu Sample", "Supervisor");
  const spare = await at.make("asset", {
    site_id: at.site,
    name: "Spare fan",
    location_id: at.line,
  });
  const id = await at.add(
    at.planner,
    at.site,
    at.rule({ name: "In words", conditions: [] }),
  );
  await at.change(at.planner, at.site, id, {
    event: "work_order_status_moved",
    conditions: [
      { kind: "work_type", value: "breakdown" },
      { kind: "sub_type", value: sub },
      { kind: "priority", value: 2 },
      { kind: "asset", value: spare },
      { kind: "location", value: at.line },
      { kind: "crew", value: crew },
      { kind: "shift", value: shift },
      { kind: "raised_by", value: helper.person },
      { kind: "title_words", value: "hot bearing" },
    ],
    actions: [
      {
        kind: "notify",
        people: [helper.person],
        roles: ["Manager"],
        crews: [crew],
      },
    ],
  });
  const line = await h.pool.query(
    "SELECT code, name FROM location WHERE id = $1",
    [at.line],
  );
  const { code, name } = line.rows[0];
  const fan = await h.pool.query("SELECT code FROM asset WHERE id = $1", [
    spare,
  ]);
  await at.edit("site_crew", crew, { archived_at: new Date() });
  await at.edit("site_shift", shift, { archived_at: new Date() });
  await at.remove("asset", spare);
  await at.edit("person", helper.person, {
    access_ended_at: new Date(),
    access_ended_by: h.admin,
  });
  const [added, changed] = await historyOf(id);
  assert.deepEqual(fieldsOf(added).sort(), [
    ["Event", null, "Work order created"],
    ["If all of these match", null, "Every time this happens at this site"],
    ["Place in the list", null, added?.fields.at(-1)?.after ?? null],
    ["Rule name", null, "In words"],
    ["Then", null, "Tell Terry Sample"],
  ]);
  assert.deepEqual(fieldsOf(changed).sort(), [
    ["Event", "Work order created", "Work order status moved"],
    [
      "If all of these match",
      "Every time this happens at this site",
      [
        "Work type: Breakdown",
        "Work sub-type: Leak",
        "Priority: 2",
        `Asset: ${fan.rows[0].code} Spare fan`,
        `Location: ${code} ${name}`,
        "Crew: Crew B",
        "Shift: Nights",
        "Raised by: Olu Sample",
        "Words in the title: hot bearing",
      ].join(" · "),
    ],
    ["Then", "Tell Terry Sample", "Tell Crew B, every Manager, Olu Sample"],
  ]);
});

test("a new order is one plain line for each rule that moved", async () => {
  const elsewhere = await h.createSite(
    "Example Quarry",
    [at.planner, manager],
    ["Manager"],
  );
  const ids: string[] = [];
  for (const name of ["One", "Two", "Three"])
    ids.push(
      await at.add(
        at.planner,
        elsewhere.id,
        at.rule({
          name,
          actions: [
            { kind: "notify", people: [], roles: ["Manager"], crews: [] },
          ],
        }),
      ),
    );
  const [one = "", two = "", three = ""] = ids;
  await at.reorder(manager, elsewhere.id, [two, one, three]);
  const page: AuditPage = await at.read(
    manager,
    `/api/sites/${elsewhere.id}/audit?kind=Settings`,
  );
  const moved = page.entries.filter((e) => e.action.includes("moved"));
  assert.deepEqual(moved.map((e) => [e.action, fieldsOf(e)]).sort(), [
    [
      "Automation rule “One” moved in the list",
      [["Place in the list", "1", "2"]],
    ],
    [
      "Automation rule “Two” moved in the list",
      [["Place in the list", "2", "1"]],
    ],
  ]);
});
