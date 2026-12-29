import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { serve } from "@hono/node-server";
import { withActor } from "@hum/db";
import { parseSessionView, sessionFromView } from "@hum/session";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** The phone's automation screen, drawn from its source, against the real server over HTTP (#1518). */

/** Loaded by name, so this package's typecheck doesn't take in the phone's own source. */
const phonePart = (file: string) => import(file);
const { mayManageAutomation, sheetGroups } = await phonePart(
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
  const { event, conditions } = at.rule();
  const body = planner.calls[2]?.[1] as { preview_key?: unknown } | undefined;
  assert.equal(typeof body?.preview_key, "string");
  assert.deepEqual(planner.calls, [
    [`GET ${root}`, null, 200],
    [`POST ${root}/preview`, { event, conditions }, 200],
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

  // As a restore ends: its entry, then a new identity for the install.
  await withActor(h.pool, "system:restore", async ({ client }) => {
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
