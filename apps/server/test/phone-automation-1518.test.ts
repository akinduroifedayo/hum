import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { serve } from "@hono/node-server";
import { updateRecord, withActor } from "@hum/db";
import {
  type AutomationRule,
  currentSite,
  parseSessionView,
  sessionFromView,
} from "@hum/session";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** The phone's automation screen, drawn from its source, against the real server over HTTP (#1518). */

/** Loaded by name, so this package's typecheck doesn't take in the phone's own source. */
const phonePart = (file: string) => import(file);
const { mayManageAutomation, screenLost, sheetGroups } = await phonePart(
  "../../mobile/src/shell/sheet.ts",
);
const { drawAutomation } = await phonePart(
  "../../mobile/test/automation-1518-draw.ts",
);
const { heard, tap } = await phonePart(
  "../../mobile/test/phone-requests-1358-draw.ts",
);

const NAME = "Line 3 breakdowns";
const LIMIT = "It ran more than 100 times in an hour.";

let h: SyncHarness;
let at: Awaited<ReturnType<typeof automationPlant>>;
let server: ReturnType<typeof serve>;
let origin: string;

before(async () => {
  h = await startSyncHarness();
  at = await automationPlant(h);
  server = serve({ fetch: h.app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise((up) => server.once("listening", up));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server?.close();
  await h?.close();
});

const tokenOf = async (person: string) => (await h.signIn(person)).token;

/** The screen as `token`'s person has it, and each call it made with its status. */
function phone(token: string, admin = false) {
  const calls: [string, unknown, number][] = [];
  const { props, lost, show } = drawAutomation(
    async (url: string, init: RequestInit) => {
      const res = await fetch(url, init);
      const path = url.replace(/^.*\/api\/sites\/[^/]+/, "");
      calls.push([
        `${init.method} ${path}`,
        init.body ? JSON.parse(String(init.body)) : null,
        res.status,
      ]);
      return res;
    },
    {
      server: origin,
      token,
      site: { id: at.site, name: "Example Mill", time_zone: "Europe/Berlin" },
      admin,
      online: true,
    },
    { platform: "ios" },
  );
  /** Draws until these words are on the screen. */
  const until = async (words: string | RegExp) => {
    let read = "";
    for (const end = Date.now() + 10_000; Date.now() < end; ) {
      const drawn = show();
      read = heard(drawn).join(" | ");
      if (typeof words === "string" ? read.includes(words) : words.test(read))
        return { drawn, read };
      await new Promise((done) => setTimeout(done, 10));
    }
    return assert.fail(`no ${words} in ${read}`);
  };
  return { props, lost, calls, until };
}

const versionOf = async (id: string) => {
  const { rows } = await h.pool.query<{ version: number }>(
    "SELECT version FROM automation_rule WHERE id = $1",
    [id],
  );
  return Number(rows[0]?.version);
};
const history = async (id: string) =>
  (
    await h.pool.query<{ action: string; by: string; state: string }>(
      `SELECT action, created_by AS by, after_value->>'state' AS state
       FROM audit_entry WHERE table_name = 'automation_rule' AND record_id = $1
       ORDER BY id`,
      [id],
    )
  ).rows;

/** As a restore ends: its entry, then a new identity for the install. */
const restore = () =>
  withActor(h.pool, "system:restore", async ({ client }) => {
    await client.query(
      `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
         after_value, sync_seq, created_at, created_by)
       SELECT id, 'restore_completion', gen_random_uuid(), 'restore',
         '{"version": "0.0.0"}', nextval('hum_sync_seq'), '2026-12-24T12:00:00Z',
         'system:restore'
       FROM organisation`,
    );
    await client.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  });

test("a Planner reads, pauses and resumes over HTTP, others are refused, and a restored rule has no button", async () => {
  const id = await at.addOn(at.planner, at.site, at.rule());
  await at.run([await at.raise()]);
  const root = "/automation-rules";
  const earlier = (await history(id)).length;
  const planner = phone(await tokenOf(at.planner));

  const list = await planner.until(`[${NAME}, On]`);
  tap(list.drawn, `${NAME}, On`);
  const page = await planner.until("[Pause]");
  assert.match(
    page.read,
    /Author, Priya Sample \| Last ran, \d.* \d{4}, \d\d:\d\d \| Ran this week, 1 time \|/,
  );
  const on = await versionOf(id);
  tap(page.drawn, "Pause");
  const paused = await planner.until(/Paused by Priya Sample, \d\d:\d\d/);
  const off = await versionOf(id);
  tap(paused.drawn, "Resume");
  await planner.until(`${NAME} is on from now.`);
  assert.deepEqual(planner.calls, [
    [`GET ${root}`, null, 200],
    [`POST ${root}/${id}/pause`, { version: on }, 200],
    [`POST ${root}/${id}/switch-on`, { version: off }, 200],
  ]);

  await withActor(h.appPool, "system:automation", (tx) =>
    tx.client.query(
      `UPDATE automation_rule SET state = 'paused_by_hum', state_by = NULL,
         hum_reason = 'too_many_runs', state_at = now() WHERE id = $1`,
      [id],
    ),
  );
  const stopped = await versionOf(id);
  planner.calls.length = 0;
  planner.props.online = false;
  await planner.until("[Pause] dimmed");
  planner.props.online = true;
  const byHum = await planner.until(/Paused by Hum at \d\d:\d\d/);
  assert.ok(byHum.read.includes(LIMIT));
  tap(byHum.drawn, "Resume");
  const asked = await planner.until(`Resume “${NAME}”?`);
  assert.match(asked.read, /Would have matched: 1\./);
  tap(asked.drawn, "Resume");
  await planner.until(`${NAME} is on from now.`);
  const { event, conditions, actions } = at.rule();
  const body = planner.calls[2]?.[1] as { preview_key?: unknown } | undefined;
  assert.equal(typeof body?.preview_key, "string");
  assert.deepEqual(planner.calls, [
    [`GET ${root}`, null, 200],
    [`POST ${root}/preview`, { id, event, conditions, actions }, 200],
    [
      `POST ${root}/${id}/switch-on`,
      { version: stopped, preview_key: body?.preview_key },
      200,
    ],
  ]);
  const made = (await history(id)).slice(earlier);
  assert.deepEqual(made, [
    { action: "update", by: at.planner, state: "paused" },
    { action: "update", by: at.planner, state: "on" },
    { action: "update", by: "system:automation", state: "paused_by_hum" },
    { action: "update", by: at.planner, state: "on" },
  ]);

  const other = await automationPlant(h, "Example Quarry");
  const outsider = await h.person("Olu Sample");
  await other.make("site_member", {
    site_id: other.site,
    person_id: outsider,
    roles: ["Planner"],
  });
  const version = await versionOf(id);
  for (const [person, status, error] of [
    [at.tech, 403, "role_refused"],
    [outsider, 404, "not_found"],
  ] as const) {
    const token = await tokenOf(person);
    const refused = phone(token);
    const { read } = await refused.until("You can’t open automation rules");
    assert.ok(!read.includes(NAME));
    assert.deepEqual(refused.calls, [[`GET ${root}`, null, status]]);
    for (const path of ["/preview", `/${id}/pause`, `/${id}/switch-on`]) {
      const answer = await at.call(
        h.bearer(token),
        "POST",
        `/api/sites/${at.site}${root}${path}`,
        path === "/preview" ? { event, conditions } : { version },
      );
      assert.deepEqual([answer.status, answer.json()], [status, { error }]);
    }
  }
  assert.equal((await history(id)).length, earlier + made.length);

  await restore();
  const admin = (await at.member("Ada Sample", "Admin")).person;
  const label = `${NAME}, Off since the restore on 24 Dec`;
  for (const [person, words] of [
    [admin, "Switch it on from a computer"],
    [at.planner, "An Admin can switch it on, from a computer."],
  ] as const) {
    const restored = phone(await tokenOf(person), person === admin);
    tap((await restored.until(`[${label}]`)).drawn, label);
    const { read } = await restored.until(words);
    assert.doesNotMatch(read, /\[(Pause|Resume)\]/);
    assert.deepEqual(restored.calls, [[`GET ${root}`, null, 200]]);
  }
});

test("the session the server gives decides who is offered the screen, company roles included", async () => {
  for (const [person, may] of [
    [at.planner, true],
    [await h.person("Cam Sample", "Manager"), true],
    [await h.person("Alex Sample", "Admin"), true],
    [at.tech, false],
  ] as const) {
    const res = await fetch(`${origin}/api/session`, {
      headers: h.bearer(await tokenOf(person)),
    });
    const session = sessionFromView(parseSessionView(await res.json()));
    assert.ok(session);
    assert.equal(mayManageAutomation(session), may);
    const manage = sheetGroups(session).find(
      (group: { id: string }) => group.id === "manage",
    );
    assert.equal(manage?.rows.at(-1)?.id, may ? "automation" : undefined);
  }
});

test("an author who lost access, a rule Hum can’t read and a role that changes while the screen is open", async () => {
  const mill = await automationPlant(h, "Example Mill 2");
  const lee = (await mill.member("Lee Sample", "Planner")).person;
  const kim = (await mill.member("Kim Sample", "Planner")).person;
  const theirs = await mill.addOn(
    lee,
    mill.site,
    mill.rule({
      name: "Hot bearing",
      event: "meter_reading_confirmed",
      conditions: [],
    }),
  );
  const bad = await mill.add(kim, mill.site, mill.rule({ name: "Newer rule" }));
  await mill.edit(
    "automation_rule",
    bad,
    {
      actions: JSON.stringify([{ kind: "raise_work_order", title: "Secret" }]),
    },
    kim,
  );
  const last = await mill.addOn(kim, mill.site, mill.rule({ name: "Last" }));
  const badWas = await versionOf(bad);

  const roles = async (person: string, from: string[], to: string[]) => {
    const answer = await mill.call(
      h.admin,
      "PATCH",
      `/api/people/${person}/roles`,
      { scope: "site", site_id: mill.site, from, roles: to },
    );
    assert.equal(answer.status, 200, answer.text);
  };
  const signed = async (id: string) =>
    (
      await h.pool.query(
        `SELECT created_by AS by, actor_role AS role, after_value ->> 'state' AS state,
                after_value ->> 'author_id' AS author
         FROM audit_entry WHERE table_name = 'automation_rule' AND record_id = $1
         ORDER BY id DESC LIMIT 1`,
        [id],
      )
    ).rows[0];

  const app = phone(await tokenOf(kim));
  app.props.site = { ...app.props.site, id: mill.site, name: "Example Mill 2" };
  const list = await app.until("[Hot bearing, On]");
  assert.match(
    list.read,
    /\[Hot bearing, On\] \| Newer rule, Hum can’t read this rule \| \[Last, On\]/,
  );
  assert.doesNotMatch(list.read, /Secret/);
  tap(list.drawn, "Hot bearing, On");
  const open = await app.until("[Pause]");
  assert.match(open.read, /When a meter reading is confirmed, tell/);

  // Its author loses the role while the page still says On.
  await roles(lee, ["Planner"], ["Technician"]);
  tap(open.drawn, "Pause");
  const changed = await app.until("The rules changed. Check them again.");
  assert.match(
    changed.read,
    /Paused by Hum at \d\d:\d\d\. Lee Sample can’t build rules here any more\./,
  );
  assert.doesNotMatch(changed.read, /is paused/);
  tap(changed.drawn, "Resume");
  const asked = await app.until("Resume “Hot bearing”?");
  assert.match(asked.read, /You become its author when it resumes\./);
  assert.equal((await signed(theirs)).state, "paused_by_hum");
  tap(asked.drawn, "Resume");
  const resumed = await app.until("Hot bearing is on from now.");
  assert.match(resumed.read, /Author, Kim Sample/);
  assert.deepEqual(await signed(theirs), {
    by: kim,
    role: "Planner",
    state: "on",
    author: kim,
  });

  // The trail names the role held at the time, not the one the screen opened with.
  await roles(kim, ["Planner"], ["Manager"]);
  tap(resumed.drawn, "Pause");
  const paused = await app.until("Hot bearing is paused.");
  assert.deepEqual(await signed(theirs), {
    by: kim,
    role: "Manager",
    state: "paused",
    author: kim,
  });

  await roles(kim, ["Manager"], ["Technician"]);
  const before = await history(theirs);
  tap(paused.drawn, "Resume");
  const refused = await app.until("You can’t open automation rules");
  assert.doesNotMatch(refused.read, /Hot bearing|Lee Sample|\[Resume\]/);
  assert.deepEqual(app.lost, []);
  assert.deepEqual(await history(theirs), before);
  assert.equal(await versionOf(bad), badWas, "nothing touched it");
  assert.equal((await signed(last)).state, "paused_by_hum");
});

test("a session ended while the screen is open writes nothing and is reported once", async () => {
  const mill = await automationPlant(h, "Example Mill 3");
  const id = await mill.addOn(mill.planner, mill.site, mill.rule());
  const token = await tokenOf(mill.planner);
  const app = phone(token);
  app.props.site = { ...app.props.site, id: mill.site };
  tap((await app.until(`[${NAME}, On]`)).drawn, `${NAME}, On`);
  const page = await app.until("[Pause]");
  const before = await history(id);
  const out = await fetch(`${origin}/api/auth/sign-out`, {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(out.status, 204);
  tap(page.drawn, "Pause");
  const closed = await app.until("You can’t open automation rules");
  assert.doesNotMatch(closed.read, new RegExp(NAME));
  tap(page.drawn, "Pause");
  assert.equal(app.lost.length, 1);
  assert.equal(app.calls.length, 2);
  assert.deepEqual(await history(id), before);
});

type Plant = Awaited<ReturnType<typeof automationPlant>>;
let made = 0;

/** A plant with a rule's author, and a Planner, a company Manager and a company Admin who may open its rules. */
async function plantWithReaders() {
  const n = ++made;
  const mill = await automationPlant(h, `Example Works ${n}`);
  const author = (await mill.member(`Lee Works ${n}`, "Planner")).person;
  const planner = await mill.member(`Pat Works ${n}`, "Planner");
  const readers = [
    {
      role: "Planner",
      person: planner.person,
      demote: ["site_member", planner.membership, { roles: ["Technician"] }],
      refused: ["role_refused", 403],
    },
    ...(await Promise.all(
      (["Manager", "Admin"] as const).map(async (role) => {
        const person = await h.person(`${role} Works ${n}`, role);
        return {
          role: `company ${role}`,
          person,
          demote: ["person", person, { company_role: null }] as const,
          refused: ["not_found", 404] as const,
        };
      }),
    )),
  ] as {
    role: string;
    person: string;
    demote: ["site_member" | "person", string, Record<string, unknown>];
    refused: [string, number];
  }[];
  return { mill, author, readers };
}

/** What `GET /api/session` gives for a token kept on the phone, at this plant. */
async function sessionOf(token: string, mill: Plant) {
  const res = await fetch(`${origin}/api/session`, {
    headers: h.bearer(token),
  });
  const view = parseSessionView(await res.json());
  const code = view.sites.find(({ id }) => id === mill.site)?.code;
  return code ? sessionFromView(view, code) : null;
}

/** The screen as the restored session opens it, from the row the sheet offers. */
async function reopened(person: string, mill: Plant) {
  const token = await tokenOf(person);
  const session = await sessionOf(token, mill);
  assert.ok(session);
  assert.equal(screenLost("automation", session), false);
  const admin = (session.rolesAt[session.currentSiteCode] ?? []).includes(
    "Admin",
  );
  const app = phone(token, admin);
  app.props.site = currentSite(session);
  return { ...app, token, admin };
}

const NEW_TRIGGERS = {
  work_assigned: "a work order is assigned to someone or to a crew",
  work_rescheduled: "a work order’s day or shift changes",
  work_due: "a work order is due today or overdue",
  work_parts_moved: "reserved parts are moved to another work order",
  work_parts_short: "there are not enough parts for a work order",
  work_parts_issued: "parts are issued to a work order",
  work_parts_returned: "parts from a work order are returned to stock",
  work_parts_picked: "parts for a work order are picked",
  work_parts_kit_ready: "a work order’s parts are ready to collect",
} satisfies Partial<Record<AutomationRule["event"], string>>;

test("a Planner and both company roles read, pause and resume rules on the nine work events", async () => {
  const { mill, author, readers } = await plantWithReaders();
  const events = Object.keys(NEW_TRIGGERS) as (keyof typeof NEW_TRIGGERS)[];
  const ids = new Map<string, string>();
  for (const event of events)
    ids.set(
      event,
      await mill.addOn(
        author,
        mill.site,
        mill.rule({
          name: event,
          event,
          conditions: [{ kind: "location", value: mill.line }],
        }),
      ),
    );
  for (const { role, person } of readers) {
    const app = await reopened(person, mill);
    for (const event of events) {
      tap((await app.until(`[${event}, On]`)).drawn, `${event}, On`);
      const page = await app.until("[Pause]");
      assert.ok(
        page.read.includes(
          `When ${NEW_TRIGGERS[event]}, if the location is at or under LOC-0001 · Line 3, tell Terry Sample.`,
        ),
        `${role}: ${page.read}`,
      );
      tap(page.drawn, "Pause");
      const paused = await app.until(`${event} is paused.`);
      tap(paused.drawn, "Resume");
      const on = await app.until(`${event} is on from now.`);
      tap(on.drawn, "Back to Automation rules");
    }
    assert.deepEqual(
      app.calls.map(([call, , status]) => [call.split("/").at(-1), status]),
      [
        ["automation-rules", 200],
        ...events.flatMap(() => [
          ["pause", 200],
          ["switch-on", 200],
        ]),
      ],
      role,
    );
    for (const id of ids.values())
      assert.deepEqual(
        (await history(id)).slice(-2).map(({ by, state }) => [by, state]),
        [
          [person, "paused"],
          [person, "on"],
        ],
        role,
      );
  }
});

test("a role taken away while a pause is on its way stops it, for a Planner and both company roles", async () => {
  const { mill, author, readers } = await plantWithReaders();
  const id = await mill.addOn(author, mill.site, mill.rule());
  for (const { role, person, demote, refused } of readers) {
    const app = await reopened(person, mill);
    tap((await app.until(`[${NAME}, On]`)).drawn, `${NAME}, On`);
    const page = await app.until("[Pause]");
    const before = await history(id);
    await withActor(h.appPool, h.admin, async (tx) => {
      await tx.client.query("SELECT 1 FROM site WHERE id = $1 FOR UPDATE", [
        mill.site,
      ]);
      const { rows } = await tx.client.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid",
      );
      tap(page.drawn, "Pause");
      // Hum has let the request in and it waits for the site.
      for (let i = 0; ; i++) {
        const waiting = await h.pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))",
          [rows[0]?.pid],
        );
        if (waiting.rowCount) break;
        assert.ok(i < 500, `${role}: the pause never reached Hum`);
        await new Promise((done) => setTimeout(done, 10));
      }
      await updateRecord(tx, ...demote);
    });
    const { read } = await app.until("You can’t open automation rules");
    assert.ok(!read.includes(NAME), role);
    assert.deepEqual(app.calls[1]?.[2], refused[1], role);
    const answer = await mill.call(
      h.bearer(app.token),
      "GET",
      `/api/sites/${mill.site}/automation-rules`,
    );
    assert.deepEqual(answer.json(), { error: refused[0] }, role);
    assert.deepEqual(await history(id), before, role);
    // The session as the phone reads it next no longer offers the screen.
    assert.equal(
      screenLost("automation", await sessionOf(app.token, mill)),
      true,
      role,
    );
  }
});

/** Rules that take each kind of action, and what each one's page says it does. */
async function actionRules(mill: Plant, author: string, tag: string) {
  const { site } = mill;
  const { rows } = await h.pool.query("SELECT id FROM organisation");
  const organisation_id = rows[0].id;
  const crew = await mill.make("site_crew", { site_id: site, name: "Crew B" });
  const sub = await mill.make("work_sub_type", {
    organisation_id,
    work_type: "breakdown",
    name: `Leak ${tag}`,
  });
  const checklist = await mill.make("checklist_template", {
    site_id: site,
    name: "Seal check",
    steps: JSON.stringify([
      {
        section: "",
        kind: "pass_fail",
        title: "Seal is dry",
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      },
    ]),
  });
  const part = await mill.make("part", {
    organisation_id,
    site_id: site,
    name: "Shaft seal",
    stock_unit: "each",
  });
  const meter = await mill.make("meter", {
    site_id: site,
    asset_id: mill.pump,
    name: "Bearing heat",
    kind: "counter",
    unit: "°C",
  });
  const breakdown = "a work order is created, if the work type is Breakdown";
  const raise = {
    kind: "raise_work_order",
    title: "Change the seal",
    work_type: "corrective",
    urgency: "high",
  } as const;
  const RAISES =
    "raise the work order “Change the seal” with work type Corrective and urgency High";
  const rules: [
    NonNullable<Parameters<Plant["rule"]>[0]> & { name: string },
    RegExp,
  ][] = [
    [
      {
        name: "Fills",
        actions: [
          { kind: "fill_lead", value: author },
          { kind: "fill_crew", value: crew },
          { kind: "fill_sub_type", value: sub },
          {
            kind: "apply_readiness",
            checks: ["parts_kitted", "permit_or_lockout"],
          },
          { kind: "apply_checklist", value: checklist },
        ],
      },
      new RegExp(
        `When ${breakdown}, fill in Lee Works \\d+ as lead, Crew B and sub-type Leak ${tag}, choose the readiness checks Parts kitted and Permit or lockout and use the checklist Seal check\\.`,
      ),
    ],
    [
      {
        name: "Raises",
        event: "meter_reading_confirmed",
        conditions: [
          {
            kind: "reading",
            value: { meter_id: meter, is: "over", limit: 90, unit: "°C" },
          },
        ],
        actions: [raise],
      },
      new RegExp(
        `When a meter reading is confirmed, if Bearing heat on [^ ]+ is over 90 °C, ${RAISES}\\.`,
      ),
    ],
    [
      {
        name: "Suggests",
        actions: [{ kind: "suggest_purchase", part, quantity: 4 }],
      },
      new RegExp(
        `When ${breakdown}, suggest a purchase request for 4 × PRT-\\d+ · Shaft seal\\.`,
      ),
    ],
    [
      {
        name: "Mixes",
        actions: [
          { kind: "fill_crew", value: crew },
          raise,
          { kind: "suggest_purchase", part, quantity: 4 },
          { kind: "notify", people: [mill.tech], roles: [], crews: [] },
        ],
      },
      new RegExp(
        `When ${breakdown}, fill in Crew B, ${RAISES}, suggest a purchase request for 4 × PRT-\\d+ · Shaft seal and tell Terry Sample\\.`,
      ),
    ],
  ];
  const listed = [];
  for (const [over, says] of rules) {
    const rule = mill.rule(over);
    const id = await mill.addOn(author, site, rule);
    listed.push({ id, rule, says });
  }
  return listed;
}

test("a Planner and both company roles read, pause and resume rules that fill, raise, suggest and mix", async () => {
  const { mill, author, readers } = await plantWithReaders();
  const rules = await actionRules(mill, author, "A");
  for (const { role, person } of readers) {
    const app = await reopened(person, mill);
    for (const { id, rule, says } of rules) {
      const { name, event, conditions, actions } = rule;
      tap((await app.until(`[${name}, On]`)).drawn, `${name}, On`);
      const page = await app.until("[Pause]");
      assert.match(page.read, says, role);
      assert.doesNotMatch(page.read, /Unavailable|no longer available/);
      tap(page.drawn, "Pause");
      const paused = await app.until(`${name} is paused.`);
      tap(paused.drawn, "Resume");
      await app.until(`${name} is on from now.`);

      // Hum pauses it: the preview's key has to stand for what the rule does.
      await withActor(h.appPool, "system:automation", (tx) =>
        tx.client.query(
          `UPDATE automation_rule SET state = 'paused_by_hum', state_by = NULL,
             hum_reason = 'too_many_runs', state_at = now() WHERE id = $1`,
          [id],
        ),
      );
      app.props.online = false;
      await app.until("[Pause] dimmed");
      app.props.online = true;
      const byHum = await app.until(/Paused by Hum at \d\d:\d\d/);
      tap(byHum.drawn, "Resume");
      const asked = await app.until(`Resume “${name}”?`);
      assert.match(asked.read, /Would have matched: 0\./, role);
      tap(asked.drawn, "Resume");
      const on = await app.until(`${name} is on from now.`);
      assert.match(on.read, says, role);
      assert.deepEqual(app.calls.at(-2), [
        "POST /automation-rules/preview",
        { id, event, conditions, actions },
        200,
      ]);
      assert.deepEqual(
        (await history(id)).slice(-4).map(({ by, state }) => [by, state]),
        [
          [person, "paused"],
          [person, "on"],
          ["system:automation", "paused_by_hum"],
          [person, "on"],
        ],
        role,
      );
      tap(on.drawn, "Back to Automation rules");
    }
  }
});

test("a Technician and a stranger are refused rules that raise and suggest, with none of their words", async () => {
  const { mill, author } = await plantWithReaders();
  await actionRules(mill, author, "B");
  for (const [person, status] of [
    [mill.tech, 403],
    [await h.person("Noor Sample"), 404],
  ] as const) {
    const app = phone(await tokenOf(person));
    app.props.site = { ...app.props.site, id: mill.site };
    const { read } = await app.until("You can’t open automation rules");
    assert.doesNotMatch(read, /Fills|Raises|Suggests|Mixes|Shaft seal/);
    assert.deepEqual(app.calls, [["GET /automation-rules", null, status]]);
  }
});

test("a rule changed by someone else and a session signed out write nothing, for a Planner and both company roles", async () => {
  const { mill, author, readers } = await plantWithReaders();
  const id = await mill.addOn(author, mill.site, mill.rule());
  const root = `/api/sites/${mill.site}/automation-rules/${id}`;
  const change = async (path: string) => {
    const version = await versionOf(id);
    const answer = await mill.call(author, "POST", `${root}/${path}`, {
      version,
    });
    assert.equal(answer.status, 200, answer.text);
  };
  for (const { role, person } of readers) {
    const app = await reopened(person, mill);
    tap((await app.until(`[${NAME}, On]`)).drawn, `${NAME}, On`);
    const page = await app.until("[Pause]");
    await change("pause");
    await change("switch-on");
    const before = await history(id);
    tap(page.drawn, "Pause");
    await app.until("The rules changed. Check them again.");
    const again = await app.until(`[${NAME}, On]`);
    assert.deepEqual(
      app.calls.map(([call, , status]) => [call.split(" ")[0], status]),
      [
        ["GET", 200],
        ["POST", 409],
        ["GET", 200],
      ],
      role,
    );
    assert.deepEqual(await history(id), before, role);

    tap(again.drawn, `${NAME}, On`);
    const open = await app.until("[Pause]");
    const out = await fetch(`${origin}/api/auth/sign-out`, {
      method: "POST",
      headers: { ...h.bearer(app.token), "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(out.status, 204);
    tap(open.drawn, "Pause");
    const closed = await app.until("You can’t open automation rules");
    assert.ok(!closed.read.includes(NAME), role);
    assert.equal(app.lost.length, 1, role);
    assert.deepEqual(app.calls[3]?.[2], 401, role);
    assert.equal(app.calls.length, 4, role);
    assert.deepEqual(await history(id), before, role);
  }
});

test("a lost answer isn’t called a pause, and nothing is sent again when the connection returns", async () => {
  const { mill, author, readers } = await plantWithReaders();
  const id = await mill.addOn(author, mill.site, mill.rule());
  for (const { role, person } of readers) {
    const app = await reopened(person, mill);
    tap((await app.until(`[${NAME}, On]`)).drawn, `${NAME}, On`);
    const page = await app.until("[Pause]");
    // Hum does the work, and the connection drops before its answer.
    server.prependOnceListener("request", (_, res: ServerResponse) => {
      res.writeHead = () => {
        res.destroy();
        return res;
      };
    });
    tap(page.drawn, "Pause");
    const failed = await app.until("Not paused. Try again.");
    assert.match(failed.read, /\| On \|/, role);
    assert.equal(app.calls.length, 1, `${role}: the pause got no answer`);
    const after = await history(id);
    assert.deepEqual(
      [after.at(-1)?.by, after.at(-1)?.state],
      [person, "paused"],
    );

    app.props.online = false;
    const offline = await app.until("[Pause] dimmed");
    assert.match(offline.read, /As it was at .*Needs a connection\./, role);
    tap(page.drawn, "Pause");
    app.props.online = true;
    const back = await app.until(/Paused by .* Works \d+, \d\d:\d\d/);
    assert.deepEqual(
      app.calls.map(([call, , status]) => [call.split(" ")[0], status]),
      [
        ["GET", 200],
        ["GET", 200],
      ],
      role,
    );
    assert.deepEqual(await history(id), after, role);
    tap(back.drawn, "Resume");
    await app.until(`${NAME} is on from now.`);
  }
});

test("a phone never switches on a rule that is off or restored, whoever holds it", async () => {
  const { mill, author, readers } = await plantWithReaders();
  const off = await mill.add(author, mill.site, mill.rule({ name: "Fresh" }));
  const id = await mill.addOn(author, mill.site, mill.rule());
  const root = `/api/sites/${mill.site}/automation-rules/${id}`;
  const paused = await mill.call(author, "POST", `${root}/pause`, {
    version: await versionOf(id),
  });
  assert.equal(paused.status, 200, paused.text);
  const pausedNow = /\[Line 3 breakdowns, (Paused by Lee Works \d+, [^\]]+)\]/;
  const open = [];
  for (const reader of readers) {
    const app = await reopened(reader.person, mill);
    const fresh = await app.until("[Fresh, Off]");
    tap(fresh.drawn, "Fresh, Off");
    const page = await app.until("Switch it on from a computer");
    assert.doesNotMatch(page.read, /\[(Pause|Resume)\]/);
    tap(page.drawn, "Back to Automation rules");
    const list = await app.until(pausedNow);
    tap(list.drawn, `${NAME}, ${pausedNow.exec(list.read)?.[1]}`);
    open.push({ ...reader, app, page: await app.until("[Resume]") });
  }
  const was = [await history(off), await history(id)];

  // The restore lands while each page still offers Resume.
  await restore();
  const label = `${NAME}, Off since the restore on 24 Dec`;
  for (const { role, app, page } of open) {
    tap(page.drawn, "Resume");
    const list = await app.until("The rules changed. Check them again.");
    assert.doesNotMatch(list.read, /is on from now/, role);
    const back = await app.until(`[${label}]`);
    assert.deepEqual(
      app.calls.map(([call, , status]) => [call.split("/").at(-1), status]),
      [
        ["automation-rules", 200],
        ["switch-on", app.admin ? 409 : 403],
        ["automation-rules", 200],
      ],
      role,
    );
    tap(back.drawn, label);
    const { read } = await app.until(
      app.admin
        ? "Switch it on from a computer"
        : "An Admin can switch it on, from a computer.",
    );
    assert.doesNotMatch(read, /\[(Pause|Resume)\]/, role);
    assert.equal(app.calls.length, 3, role);
  }
  assert.deepEqual([await history(off), await history(id)], was);
});
