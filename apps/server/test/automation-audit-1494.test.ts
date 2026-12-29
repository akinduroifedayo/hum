import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beforeEach, test } from "node:test";
import { createRecord, setAuditContext, withActor } from "@hum/db";
import {
  type AuditEntryView,
  type AuditPage,
  type AutomationRuleInput,
  parseAgentWithKey,
  parseAutomationRules,
  parseRulePreview,
  type RuleEventKind,
} from "@hum/session";
import { createAuditService } from "../src/audit.ts";
import { ask, type Caller, good } from "./approval-calls.ts";
import {
  as,
  h,
  id,
  input,
  make,
  ok,
  send,
  site,
  writeAs,
} from "./approval-harness.ts";

/**
 * What the audit trail tells a program's key about automation rules (#1494):
 * as the rules list does, nothing of a rule while it starts from an approval.
 */

const APPROVALS = [
  "approval_waiting",
  "approval_approved",
  "approval_rejected",
  "approval_reassigned",
] as const;
const HIDDEN = "Kept from keys";
const root = () => `/api/sites/${site}/automation-rules`;
const trailOf = () => `/api/sites/${site}/audit`;

/** An agent's and an integration's key, each with a role that builds rules and reads the whole trail. */
const keys: { id: string; by: Record<string, string> }[] = [];
const agentKey = () => keys[0] ?? assert.fail("no agent");

// The harness is up by the first test, not by this file's own `before`.
beforeEach(async () => {
  if (keys.length > 0) return;
  for (const kind of ["agent", "integration"]) {
    const { agent, key } = parseAgentWithKey(
      await ok(
        send(as("Admin"), "POST", "/api/agents", {
          kind,
          name: `Trail ${kind}`,
          acts_for_id: null,
          sites: [{ site_id: site, roles: ["Manager"] }],
          company_role: null,
        }),
      ),
    );
    keys.push({ id: agent.id, by: { authorization: `Bearer ${key.key}` } });
  }
});

const listed = async (who: Caller = "Planner") =>
  parseAutomationRules((await good(ask(who, "GET", root()))).body).rules;
const now = async (rule: string) =>
  (await listed()).find((r) => r.id === rule) ?? assert.fail("no rule");

async function add(name: string, event: RuleEventKind): Promise<string> {
  const rule = randomUUID();
  const body: AutomationRuleInput = {
    name,
    event,
    conditions: [],
    actions: [
      { kind: "notify", people: [id("Technician")], roles: [], crews: [] },
    ],
  };
  await good(ask("Planner", "POST", root(), { id: rule, ...body }));
  return rule;
}
async function change(rule: string, over: Partial<AutomationRuleInput>) {
  const { version, name, event, conditions, actions } = await now(rule);
  await good(
    ask("Planner", "PUT", `${root()}/${rule}`, {
      ...{ version, name, event, conditions, actions },
      ...over,
    }),
  );
}
async function switchOn(rule: string) {
  const { version, event, conditions, actions } = await now(rule);
  const { key } = parseRulePreview(
    (
      await good(
        ask("Planner", "POST", `${root()}/preview`, {
          event,
          conditions,
          actions,
        }),
      )
    ).body,
  );
  await good(
    ask("Planner", "POST", `${root()}/${rule}/switch-on`, {
      version,
      preview_key: key,
    }),
  );
}
const pause = async (rule: string) =>
  good(
    ask("Planner", "POST", `${root()}/${rule}/pause`, {
      version: (await now(rule)).version,
    }),
  );
const remove = async (rule: string) =>
  good(
    ask(
      "Planner",
      "DELETE",
      `${root()}/${rule}?version=${(await now(rule)).version}`,
    ),
  );

const trail = async (who: Caller, query: string) =>
  (await good(ask(who, "GET", `${trailOf()}?${query}`))).body as AuditPage & {
    next_cursor?: string | null;
  };
/** What was done to `rule`, oldest first, as `who` reads it. */
const historyOf = async (who: Caller, rule: string) => {
  const { entries, total } = await trail(who, `record=${rule}`);
  assert.equal(total, entries.length);
  return entries.map((entry) => entry.action).reverse();
};
const about = (entries: readonly AuditEntryView[]) =>
  entries.filter((entry) => entry.action.startsWith("Automation rule"));
const csvFor = async (who: Record<string, string>, filter: object) => {
  const res = await h.app.request(`http://hum.test${trailOf()}/exports`, {
    method: "POST",
    headers: {
      ...who,
      "content-type": "application/json",
      "X-Hum-Request-Id": randomUUID(),
    },
    body: JSON.stringify(filter),
  });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return text;
};

test("a key reads what was done to a rule only while it starts from no approval; people read it all", async () => {
  const plain = await add("Plain", "work_order_created");
  await switchOn(plain);
  await pause(plain);
  await change(plain, { name: "Plain again" });
  await remove(plain);
  const plainStory = [
    "Automation rule “Plain” added",
    "Automation rule “Plain” switched on",
    "Automation rule “Plain” paused",
    "Automation rule “Plain again” changed",
    "Automation rule “Plain again” removed",
  ];
  for (const { by } of keys)
    assert.deepEqual(await historyOf(by, plain), plainStory);

  for (const event of APPROVALS) {
    const rule = await add(HIDDEN, event);
    await switchOn(rule);
    await pause(rule);
    await change(rule, { name: `${HIDDEN} still` });
    const story = [
      `Automation rule “${HIDDEN}” added`,
      `Automation rule “${HIDDEN}” switched on`,
      `Automation rule “${HIDDEN}” paused`,
      `Automation rule “${HIDDEN} still” changed`,
    ];
    for (const who of ["Manager", "Admin"] as const)
      assert.deepEqual(await historyOf(who, rule), story, `${who} ${event}`);
    for (const { by } of keys)
      assert.deepEqual(await historyOf(by, rule), [], event);
    await remove(rule);
    for (const { by } of keys)
      assert.deepEqual(await historyOf(by, rule), [], `${event} removed`);
    assert.deepEqual(await historyOf("Manager", rule), [
      ...story,
      `Automation rule “${HIDDEN} still” removed`,
    ]);
  }
  // A role that reads no trail still reads none.
  for (const who of ["Planner", "Technician"] as const)
    assert.equal((await ask(who, "GET", trailOf())).status, 403);
});

test("each entry goes by the event it kept, on both sides of a change, not by what the rule starts from now", async () => {
  const rule = await add("Moves", "work_order_created");
  const first = ["Automation rule “Moves” added"];
  const read = () => historyOf(agentKey().by, rule);
  assert.deepEqual(await read(), first);
  // To an approval: that entry shows the approval, and so do those after it.
  await change(rule, { event: "approval_waiting" });
  await change(rule, { name: HIDDEN });
  assert.deepEqual(await read(), first);
  // And away from it: the entry still shows what it was.
  await change(rule, { event: "work_commented", name: "Moved" });
  assert.deepEqual(await read(), first);
  await change(rule, { name: "Moved on" });
  const seen = [...first, "Automation rule “Moved on” changed"];
  assert.deepEqual(await read(), seen);
  await change(rule, { event: "work_on_hold" });
  assert.deepEqual(await read(), [
    ...seen,
    "Automation rule “Moved on” changed",
  ]);
  const { entries } = await trail(agentKey().by, `record=${rule}`);
  const text = JSON.stringify(entries);
  assert.ok(!text.includes(HIDDEN) && !/approval/i.test(text), text);
  assert.equal((await historyOf("Manager", rule)).length, 6);
});

test("counts, filters, pages and exports leave the same entries out", async () => {
  const day = "kind=Settings&source=Person";
  const read = async (who: Caller) => trail(who, day);
  const [keyBefore, personBefore] = [
    await read(agentKey().by),
    await read("Manager"),
  ];
  const shown = await add("Counted", "asset_created");
  const hidden = await add(HIDDEN, "approval_rejected");
  await change(hidden, { name: `${HIDDEN} too` });
  await change(shown, { name: "Counted too" });
  const [byKey, byHand] = [await read(agentKey().by), await read("Manager")];
  const added = (after: AuditPage, was: AuditPage) => [
    after.total - was.total,
    (after.activityCounts.Settings ?? 0) - (was.activityCounts.Settings ?? 0),
    (after.activityCounts.Person ?? 0) - (was.activityCounts.Person ?? 0),
  ];
  assert.deepEqual(added(byKey, keyBefore), [2, 2, 2]);
  assert.deepEqual(added(byHand, personBefore), [4, 4, 4]);

  // Pages are filled after the hidden ones are left out.
  const paged: string[] = [];
  let cursor: string | null | undefined;
  do {
    const page: Awaited<ReturnType<typeof trail>> = await trail(
      agentKey().by,
      `${day}&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    assert.equal(page.entries.length, 1);
    paged.push(...page.entries.map((entry) => entry.id));
    cursor = page.next_cursor;
  } while (cursor);
  assert.equal(paged.length, byKey.total);
  assert.equal(new Set(paged).size, byKey.total);

  const filter = { kind: "Settings", source: "Person" } as const;
  const keyFile = await csvFor(agentKey().by, filter);
  assert.ok(keyFile.includes("Counted too"));
  assert.ok(!keyFile.includes(HIDDEN));
  assert.ok((await csvFor(as("Manager"), filter)).includes(`${HIDDEN} too`));

  // And one prepared in the background.
  const audit = createAuditService({ pool: h.appPool, backgroundAbove: 0 });
  for (const [person, sees] of [
    [agentKey().id, false],
    [id("Manager"), true],
  ] as const) {
    const started = await audit.startExport(person, site, filter);
    assert.ok("job" in started, JSON.stringify(started));
    await audit.idle();
    const file = await audit.download(person, site, started.job.id);
    assert.ok("csv" in file, JSON.stringify(file));
    assert.ok(file.csv.includes("Counted too"));
    assert.equal(file.csv.includes(HIDDEN), sees);
  }
});

test("an entry that kept no event, or one this Hum doesn't know, is people's to read", async () => {
  const rule = await add("Older", "work_order_created");
  await change(rule, { name: "Older still" });
  assert.equal((await historyOf(agentKey().by, rule)).length, 2);
  // Copies of the last entry, as an older or a newer Hum could have kept it.
  const kept = async (was: string, is: string) =>
    withActor(h.pool, h.admin, ({ client }) =>
      client.query(
        `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
         before_value, after_value, created_by, created_at, sync_seq, sync_txid)
       SELECT organisation_id, site_id, table_name, record_id, action, ${was}, ${is},
         created_by, now(), sync_seq, sync_txid
       FROM audit_entry WHERE table_name = 'automation_rule' AND record_id = $1
       ORDER BY id LIMIT 1 OFFSET 1`,
        [rule],
      ),
    );
  const future = `|| '{"event":"future_event"}'`;
  await kept("before_value - 'event'", "after_value - 'event'");
  await kept("before_value - 'event'", "after_value");
  await kept(`before_value ${future}`, `after_value ${future}`);
  assert.equal((await historyOf(agentKey().by, rule)).length, 2);
  assert.equal((await historyOf("Manager", rule)).length, 5);
});

test("what a rule did names its id to a key only while the key's list has the rule", async () => {
  const rule = await add("Linked", "work_order_created");
  const order = await make(input());
  await writeAs("system:automation", async (tx) => {
    await setAuditContext(tx, {
      source: {
        kind: "automation_rule",
        id: rule,
        name: "Linked",
        by: { personId: id("Planner"), role: null },
      },
    });
    await createRecord(tx, "automation_rule_run", {
      site_id: site,
      rule_id: rule,
      rule_version: 1,
      event_id: randomUUID(),
      event: "work_order_created",
      record_table: "work_order",
      record_id: order,
      did: JSON.stringify([{ kind: "notify" }]),
    });
  });
  const ran = async (who: Caller) => {
    const { entries } = await trail(who, `table=work_order&record=${order}`);
    return entries
      .filter((entry) => entry.action.startsWith("Notice raised"))
      .map((entry) => entry.ruleId ?? null);
  };
  assert.deepEqual(await ran(agentKey().by), [rule]);
  await change(rule, { event: "approval_approved" });
  assert.ok((await listed(agentKey().by)).every((r) => r.id !== rule));
  assert.deepEqual(await ran(agentKey().by), [null]);
  assert.deepEqual(await ran("Planner"), [rule]);
  await change(rule, { event: "work_commented" });
  assert.deepEqual(await ran(agentKey().by), [rule]);
});

test("no rule's entry reaches another site's trail", async () => {
  const other = (await h.createSite("Example Quarry", [])).id;
  const rule = await add("Here only", "work_order_created");
  const there = await good(
    ask("Admin", "GET", `/api/sites/${other}/audit?record=${rule}`),
  );
  assert.deepEqual(about((there.body as AuditPage).entries), []);
  assert.equal(
    (await ask(agentKey().by, "GET", `/api/sites/${other}/audit`)).status,
    404,
  );
});
