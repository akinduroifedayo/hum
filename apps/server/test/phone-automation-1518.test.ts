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
const { mayManageAutomation } = await phonePart(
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
  const { props, show } = drawAutomation(
    async (url: string, init: RequestInit) => {
      const res = await fetch(url, init);
      const path = url.replace(`${origin}/api/sites/${at.site}`, "");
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
  return { props, calls, until };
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
  }
});
