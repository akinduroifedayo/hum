import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { withActor } from "@hum/db";
import {
  type ApprovalItem,
  type AutomationRuleInput,
  approvalPaths,
  MOST_RUNS_AN_HOUR,
  type NotificationKind,
  type RuleAction,
} from "@hum/session";
import type pg from "pg";
import { createAiGateway, parseAiConfig } from "../../src/ai.ts";
import { createAuditService } from "../../src/audit.ts";
import { createRuleDrafts } from "../../src/automation-draft.ts";
import { runAutomationRules } from "../../src/automation-engine.ts";
import { createAutomationRulesService } from "../../src/automation-rules.ts";
import { createMailSetup } from "../../src/mail-setup.ts";
import { createNotificationMailer } from "../../src/notification-mail.ts";
import { createNotificationSettingsService } from "../../src/notification-settings.ts";
import { dispatchEvents } from "../../src/notifications.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../../src/purchasing.ts";
import { restoredList } from "../../src/restored-list.ts";
import type { WebhookQueue } from "../../src/webhook-delivery.ts";
import { createWebhookSetup } from "../../src/webhook-setup.ts";
import { insertWorkOrder } from "../../src/work-orders.ts";
import { automationPlant } from "../automation-plant.ts";
import { automationSteps } from "../automation-steps.ts";
import { type SyncHarness, services } from "../sync-harness.ts";
import { HUM_MAIL } from "./mail-key.ts";

/**
 * Automation rules, decisions on drafted rules, approvals and the webhook calls
 * rules make, beside everything else the plant holds (#1508). Every name is
 * invented, and a stub stands in for each receiver and for the AI, so nothing
 * leaves the test.
 */

const HOUR = 60 * 60_000;
const BOARD = "Selvedge board";
const EVENTS = ["asset_changed", "work_reopened"];
const CALLS = "Call the board";
const SEALS = "Seal kits";
const NO_EPOCH = "00000000-0000-0000-0000-000000000000";
/** The delivery a rule asked for that no worker had tried. */
const UNTRIED = `(SELECT d.id FROM webhook_delivery d JOIN webhook w ON w.id = d.webhook_id
  WHERE w.name = '${BOARD}' AND d.attempts = 0)`;
/** The rule `name`. */
const ruled = (name: string) =>
  `(SELECT id FROM automation_rule WHERE name = '${name}')`;

/** One fault in each kind of record this adds, and every line the comparison may say. */
export const AUTOMATION_FAULTS: [
  name: string,
  sql: string,
  problems: string[],
][] = [
  [
    "an approval changed after the export",
    "UPDATE work_order_approval SET rule_name = 'Other rule' WHERE state = 'waiting' AND rule_name = 'Corrective work' RETURNING id",
    ["work_order_approval id=$id: rule_name"],
  ],
  [
    "a rejection that lost its reason's words",
    "UPDATE work_order_approval_decision SET reason = 'Next year' WHERE reason = 'Not this year' RETURNING id",
    ["work_order_approval_decision id=$id: reason"],
  ],
  [
    "a rule that names other work",
    `UPDATE automation_rule SET conditions = '[]' WHERE id = ${ruled(CALLS)} RETURNING id`,
    ["automation_rule id=$id: conditions"],
  ],
  [
    "a paused rule that came back on",
    `UPDATE automation_rule SET state = 'on' WHERE id = ${ruled("Paused")} RETURNING id`,
    ["automation_rule id=$id: state"],
  ],
  [
    "a run that says it did nothing",
    `UPDATE automation_rule_run SET did = '[]' WHERE id = (SELECT id FROM automation_rule_run
       WHERE rule_id = ${ruled(SEALS)} ORDER BY id LIMIT 1) RETURNING id`,
    ["automation_rule_run id=$id: did"],
  ],
  [
    "a run that ran again",
    `INSERT INTO automation_rule_run SELECT (jsonb_populate_record(r, jsonb_build_object(
         'id', gen_random_uuid(), 'event_id', gen_random_uuid()))).*
       FROM automation_rule_run r WHERE rule_id = ${ruled("Follow up")} ORDER BY id LIMIT 1 RETURNING id`,
    ["automation_rule_run id=$id: not in the original"],
  ],
  [
    "a drafted rule whose decision names another draft",
    `UPDATE automation_rule_draft_decision SET drafted_name = 'Other draft'
     WHERE decision = 'edited' RETURNING id`,
    ["automation_rule_draft_decision id=$id: drafted_name"],
  ],
  [
    "a rejected draft that is gone",
    "DELETE FROM automation_rule_draft_decision WHERE decision = 'rejected' RETURNING id",
    ["automation_rule_draft_decision id=$id: missing after the restore"],
  ],
  [
    "an event that forgot the rule behind it",
    `UPDATE hum_event SET caused_by_rule = NULL WHERE id = (SELECT id FROM hum_event
       WHERE kind = 'automation_rule_notice' ORDER BY id LIMIT 1) RETURNING id`,
    ["hum_event id=$id: caused_by_rule"],
  ],
  [
    "a call that kept this install's evidence of sending",
    `UPDATE webhook_delivery SET dispatch_started_at = now(),
       claimed_at_upgrade = true, unconfirmed_before_resend = true
     WHERE id = ${UNTRIED} RETURNING id`,
    [
      "webhook_delivery id=$id: claimed_at_upgrade, dispatch_started_at, unconfirmed_before_resend",
    ],
  ],
  [
    "a call that forgot which run asked for it",
    `UPDATE webhook_delivery SET rule_runs = '{}' WHERE id = ${UNTRIED} RETURNING id`,
    ["webhook_delivery id=$id: rule_runs"],
  ],
  [
    "an old event still to be called",
    `UPDATE webhook_event SET called = ARRAY[(SELECT id FROM webhook WHERE name = '${BOARD}')]
     WHERE event_id = (SELECT event_id FROM webhook_delivery WHERE id = ${UNTRIED})
     RETURNING event_id`,
    ["webhook_event event_id=$event_id: called"],
  ],
  [
    "a try with another answer",
    `UPDATE webhook_try SET status = 202 WHERE status = 204 AND delivery_id = (
       SELECT d.id FROM webhook_delivery d JOIN webhook w ON w.id = d.webhook_id
       WHERE w.name = '${BOARD}' AND d.event_id IS NULL) RETURNING delivery_id AS id`,
    ["webhook_try attempt=1 delivery_id=$id: status"],
  ],
];

/** Old work a restore could leave live, each of which `replay` must notice. */
export const LEFT_LIVE: [name: string, sql: string][] = [
  [
    "an old event waiting for the rules",
    `INSERT INTO hum_event_read (event_id, reader) SELECT event_id, 'automation_rules'
     FROM webhook_delivery WHERE id = ${UNTRIED} RETURNING event_id`,
  ],
  [
    "a change from before the export that nobody was told of",
    `UPDATE hum_event SET dispatched_at = NULL WHERE kind = 'work_assigned' AND record_id =
       (SELECT id FROM work_order WHERE title = 'Unread') RETURNING id`,
  ],
  [
    "an old call still queued",
    `UPDATE webhook_delivery SET state = 'waiting', skipped = NULL, stopped_by = NULL,
       due_at = now() - interval '1 minute' WHERE id = ${UNTRIED} RETURNING id`,
  ],
];

/** What a good answer holds, or the test ends with the refusal. */
function good<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  if ("error" in answer) assert.fail(JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

type Db = pg.Pool;
type Plant = Awaited<ReturnType<typeof automationPlant>>;

const all = async (db: Db, sql: string, values: unknown[] = []) =>
  (await db.query(sql, values)).rows;
const one = async (db: Db, sql: string, values: unknown[] = []) => {
  const [row, ...more] = await all(db, sql, values);
  assert.ok(row && more.length === 0, sql);
  return row;
};

/** Lets the engine read until nothing waits for it. Returns how much it read. */
async function runRules(db: Db) {
  let read = 0;
  for (let n = -1; n !== 0; read += n) n = await runAutomationRules(db);
  return read;
}

const purchasingOn = (pool: Db) =>
  createPurchasingService({ pool, policy: signedInPurchasing });

/** Tells people what waits, in their inbox and by email that is never sent. */
async function tell(pool: Db) {
  const purchasing = purchasingOn(pool);
  const waiting = async () =>
    (
      await pool.query(
        "SELECT FROM hum_event WHERE dispatched_at IS NULL LIMIT 1",
      )
    ).rowCount;
  while (await waiting())
    await dispatchEvents(pool, {
      batch: 200,
      mailer: createNotificationMailer(HUM_MAIL),
      purchaseNoticeAccess: purchasing.canReadNotice,
      purchaseOrderRead: purchasing.canReadOrder,
    });
}

/** Gives the site a mail server and emails these kinds by default. */
async function emails(h: SyncHarness, site: string, kinds: NotificationKind[]) {
  good(
    await createMailSetup({
      pool: h.appPool,
      secretKey: HUM_MAIL.secretKey,
      sendTest: () => assert.fail("the plant sends no email"),
    }).save(h.admin, site, {
      host: "smtp.example.test",
      port: 25,
      security: "none",
      from_name: "Selvedge",
      from_address: "mill@example.test",
    }),
  );
  good(
    await createNotificationSettingsService({
      pool: h.appPool,
      mail: async () => true,
    }).saveSiteDefaults(h.admin, site, {
      version: 0,
      defaults: Object.fromEntries(
        kinds.map((kind) => [kind, { push: false, email: true }]),
      ),
    }),
  );
}

/** Three drafts from a stub AI: kept as drafted, kept with every part changed, and rejected. */
async function decideDrafts(h: SyncHarness, at: Plant) {
  let requests = 0;
  const rules = createAutomationRulesService({ pool: h.appPool });
  const drafts = createRuleDrafts({
    gateway: createAiGateway({
      pool: h.appPool,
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
        requests++;
        return Response.json({
          outcome: "draft",
          name: "Breakdowns",
          event: { value: "work_order_created", said: "is created" },
          conditions: [
            { kind: "work_type", value: "breakdown", said: "breakdown" },
          ],
          actions: [
            {
              kind: "notify",
              said: "tell",
              recipients: [{ kind: "role", value: "Planner", said: "Planner" }],
            },
          ],
        });
      },
    }),
    rules,
  });
  const decide = async (
    rule: (drafted: AutomationRuleInput) => AutomationRuleInput | null,
  ) => {
    const reply = good(
      await drafts.draft(
        at.planner,
        at.site,
        "When a breakdown is created, tell every Planner",
      ),
    );
    assert.ok(reply.kind === "draft", JSON.stringify(reply));
    const kept = rule(reply.draft as AutomationRuleInput);
    const confirmed = kept && { id: randomUUID(), ...kept };
    return good(
      await drafts.decide(at.planner, at.site, {
        proof: reply.proof,
        rule: confirmed,
        ...(confirmed && {
          preview_key: good(await rules.preview(at.planner, at.site, confirmed))
            .key,
        }),
      }),
    );
  };
  const decided = [
    await decide((drafted) => drafted),
    await decide(() => ({
      name: "Any asset change",
      event: "asset_changed",
      conditions: [],
      actions: [{ kind: "notify", people: [at.tech], roles: [], crews: [] }],
    })),
    await decide(() => null),
  ];
  assert.deepEqual(
    decided.map(({ decision, edited }) => [decision, edited]),
    [
      ["accepted", []],
      ["edited", ["name", "event", "conditions", "actions"]],
      ["rejected", []],
    ],
  );
  return () => assert.equal(requests, 3, "the AI is asked for the drafts only");
}

/** One approval waiting, one approved and one rejected, whose Planner has read why. */
async function decideApprovals(h: SyncHarness, at: Plant, manager: string) {
  const ask = async (
    who: string,
    method: string,
    path: string,
    body?: object,
  ) => {
    const answer = await at.call(who, method, path, body);
    assert.ok(answer.status < 300, `${method} ${path} ${answer.text}`);
    return answer.json();
  };
  const rules = `/api/sites/${at.site}/approval-rules`;
  await ask(h.admin, "PATCH", rules, { on: true });
  await ask(h.admin, "POST", rules, {
    name: "Corrective work",
    work_type: "corrective",
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: manager,
    approver_role: null,
    backup_person_id: h.admin,
    forbid_own_request: false,
  });
  const asked = async (title: string, decision?: object) => {
    const made = await ask(
      at.planner,
      "POST",
      `/api/sites/${at.site}/work-orders`,
      {
        asset_id: at.pump,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
    );
    const { id } = await one(
      h.pool,
      "SELECT id FROM work_order_approval WHERE work_order_id = $1",
      [made.work_order.id],
    );
    if (decision) {
      const item: ApprovalItem = await ask(
        manager,
        "GET",
        approvalPaths.item(id),
      );
      await ask(manager, "POST", approvalPaths.decision(id), {
        facts_version: item.facts_version,
        ...decision,
      });
    }
    return made.work_order.id as string;
  };
  await asked("Replace the coupling");
  await asked("Line the chute", { decision: "approved" });
  const rejected = await asked("Repaint the guard", {
    decision: "rejected",
    reason: "Not this year",
  });
  await at.read(at.planner, `/api/work-orders/${rejected}`);
}

/** A rule for each action, all on, and a tenth that is paused. Returns their ids by name. */
async function addRules(h: SyncHarness, at: Plant, webhook: string) {
  const { organisation_id } = await one(
    h.pool,
    "SELECT organisation_id FROM site WHERE id = $1",
    [at.site],
  );
  const crew = await at.make("site_crew", { site_id: at.site, name: "Crew B" });
  const leak = await at.make("work_sub_type", {
    organisation_id,
    work_type: "breakdown",
    name: "Sample leak",
  });
  const checklist = await at.make("checklist_template", {
    site_id: at.site,
    name: "Sample belt check",
    steps: JSON.stringify([
      {
        section: "",
        kind: "pass_fail",
        title: "Belt guard is on",
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      },
    ]),
  });
  const part = await at.make("part", {
    organisation_id,
    site_id: at.site,
    name: "Shaft seal",
    stock_unit: "each",
  });
  const terry: RuleAction = {
    kind: "notify",
    people: [at.tech],
    roles: [],
    crews: [],
  };
  const actions: [name: string, action: RuleAction][] = [
    ["Tell Terry", terry],
    ["Name a lead", { kind: "fill_lead", value: at.tech }],
    ["Name a crew", { kind: "fill_crew", value: crew }],
    ["Name a sub-type", { kind: "fill_sub_type", value: leak }],
    ["Checks", { kind: "apply_readiness", checks: ["machine_available"] }],
    ["Checklist", { kind: "apply_checklist", value: checklist }],
    [
      "Follow up",
      {
        kind: "raise_work_order",
        title: "Inspect the guard",
        work_type: "safety",
        urgency: "normal",
      },
    ],
    [SEALS, { kind: "suggest_purchase", part, quantity: 7 }],
    [CALLS, { kind: "webhook", webhook }],
    ["Paused", terry],
  ];
  const ids: Record<string, string> = {};
  for (const [name, action] of actions)
    ids[name] = await at.addOn(
      at.planner,
      at.site,
      at.rule({ name, actions: [action] }),
    );
  await at.pause(at.planner, at.site, ids.Paused ?? "");
  return { ids, part };
}

/** A second mill where Hum paused two rules itself: one ran too often, one lost its author. A Manager's stays on. */
async function pausedByHum(h: SyncHarness) {
  const at = await automationPlant(h, "Selvedge Annexe");
  await emails(h, at.site, ["automation_rule_paused"]);
  const gone = (await at.member("Arlo Sample", "Planner")).person;
  const manager = (await at.member("Mina Sample", "Manager")).person;
  const rule = (name: string) =>
    at.rule({ name, event: "asset_changed", conditions: [] });
  const busy = await at.addOn(at.planner, at.site, rule("Too often"));
  const orphan = await at.addOn(
    gone,
    at.site,
    at.rule({ name: "Author gone" }),
  );
  const managed = await at.addOn(
    manager,
    at.site,
    at.rule({ name: "Manager's own" }),
  );
  good(
    await services(h.appPool).people.changeRoles(h.admin, gone, {
      scope: "site",
      site_id: at.site,
      from: ["Planner"],
      roles: ["Technician"],
    }),
  );
  await at.raise("Seen by the Manager's rule");
  await runRules(h.appPool);
  for (let i = 0; i <= MOST_RUNS_AN_HOUR; i++)
    await at.edit("asset", at.pump, { make: `Norvane ${i}` });
  await runRules(h.appPool);
  assert.deepEqual(
    await all(
      h.pool,
      `SELECT id, state, hum_reason, (SELECT count(*)::int FROM automation_rule_run
         WHERE rule_id = r.id) AS runs
       FROM automation_rule r WHERE site_id = $1 ORDER BY position`,
      [at.site],
    ),
    [
      {
        id: busy,
        state: "paused_by_hum",
        hum_reason: "too_many_runs",
        runs: MOST_RUNS_AN_HOUR + 1,
      },
      {
        id: orphan,
        state: "paused_by_hum",
        hum_reason: "author_gone",
        runs: 0,
      },
      { id: managed, state: "on", hum_reason: null, runs: 1 },
    ],
  );
}

/**
 * It goes after the other webhooks, whose worker would try these calls. Its own
 * clock stays seconds ahead, short of the hour another board's retry is held.
 */
export async function seedAutomation(h: SyncHarness) {
  let ahead = 1_000;
  const now = () => new Date(Date.now() + ahead);
  let status = 503;
  const sent: string[] = [];
  const signed: boolean[] = [];
  const send: WebhookQueue["send"] = async ({ headers }) => {
    sent.push(headers["webhook-id"]);
    // The worker catches receiver errors, so assert outside this callback.
    signed.push(
      /^\d+$/.test(headers["webhook-timestamp"]) &&
        /^v1,[A-Za-z0-9+/]{43}=$/.test(headers["webhook-signature"]),
    );
    return { outcome: status === 503 ? "not_accepted" : "accepted", status };
  };
  const webhooksOn = (pool: Db) =>
    createWebhookSetup({
      pool,
      statement: { stated: "self_host" },
      secretKey: randomBytes(32),
      now,
      check: async () => ({ outcome: "ok", needs: "nothing" }),
      delivery: {
        maySend: async () => true,
        send,
        webhookPayload: async (_, { event }) => ({ type: event.kind }),
      },
    });
  const settings = (path: string) => ({
    name: BOARD,
    address: `https://selvedge.example.test/${path}`,
    events: EVENTS,
    account: { role: "Planner" as const },
  });

  await pausedByHum(h);
  const at = await automationPlant(h, "Selvedge Mill");
  const here = [at.site];
  await emails(h, at.site, ["automation_rule_notice", "purchase_suggested"]);
  const manager = (await at.member("Mina Sample", "Manager")).person;
  const store = (await at.member("Stella Sample", "Storekeeper")).person;
  const source = webhooksOn(h.appPool);
  const webhook = randomUUID();
  const { secret: issuedOnce } = good(
    await source.create(h.admin, at.site, {
      intent: webhook,
      ...settings("first"),
    }),
  );
  assert.ok(issuedOnce);
  const { ids, part } = await addRules(h, at, webhook);
  const draftsQuiet = await decideDrafts(h, at);
  await decideApprovals(h, at, manager);

  // Two calls that will be retried, and one with no try yet.
  for (const title of ["Tried", "Tried again"]) {
    await at.raise(title);
    await runRules(h.appPool);
    ahead += 1_000;
    while ((await source.drain()) > 0);
  }
  assert.equal(sent.length, 2);
  const queuedOrder = await at.raise("Queued");
  await runRules(h.appPool);
  await tell(h.appPool);
  // Neither the engine nor the person it names has heard of this one.
  good(
    await services(h.appPool).workOrders.update(
      at.planner,
      await at.raise("Unread"),
      { lead_id: at.tech },
    ),
  );

  // Two tests with a recent try, on either side of the 720 hours kept.
  status = 204;
  const tests: string[] = [];
  for (const age of [719, 721]) {
    const { version } = good(
      await source.detail(h.admin, at.site, webhook),
    ).webhook;
    const by = { intent: randomUUID(), version };
    const answer = good(await source.test(h.admin, at.site, webhook, by));
    assert.equal(answer.outcome, "accepted");
    const id = sent.at(-1) ?? "";
    tests.push(id);
    await one(
      h.pool,
      "UPDATE webhook_delivery SET created_at = $2 WHERE id = $1 RETURNING id",
      [id, new Date(Date.now() - age * HOUR)],
    );
    ahead += 1_000;
  }
  const [kept = "", tooOld = ""] = tests;
  // The runs keep their author's name as it was then.
  await at.edit("person", at.planner, { name: "Priya Example" });

  // A pre-0235 claim could expire after a POST without leaving a try.
  // Model the 0237 backfill without inventing a dispatch timestamp.
  await one(
    h.pool,
    `UPDATE webhook_delivery SET claim = gen_random_uuid(),
       claimed_until = now() - interval '1 second', claimed_at_upgrade = true
     WHERE webhook_id = $1 AND state = 'waiting' AND attempts = 0
       AND dispatch_started_at IS NULL RETURNING id`,
    [webhook],
  );
  const sentBefore = sent.length;
  assert.equal(sentBefore, 4);
  assert.deepEqual(signed, [true, true, true, true]);
  // Every state the restore has to settle is there.
  assert.deepEqual(
    await all(
      h.pool,
      `SELECT state, attempts, event_id IS NULL AS test, count(*)::int AS n,
              bool_and(rule_runs <> '{}') AS runs, bool_and(by_rule) AS by_rule,
              bool_and(dispatch_started_at IS NOT NULL) AS begun
       FROM webhook_delivery WHERE webhook_id = $1 GROUP BY 1, 2, 3 ORDER BY 1, 2`,
      [webhook],
    ),
    [
      { state: "accepted", attempts: 1, test: true, n: 2 },
      { state: "retry", attempts: 1, test: false, n: 2 },
      { state: "waiting", attempts: 0, test: false, n: 1 },
    ].map((row) => ({
      ...row,
      runs: !row.test,
      by_rule: !row.test,
      begun: row.state === "retry",
    })),
  );
  const { Paused: _, ...on } = ids;
  assert.deepEqual(
    await one(
      h.pool,
      `SELECT (SELECT array_agg(t.person_id::text ORDER BY t.person_id::text)
               FROM work_order_approval_told t JOIN work_order_approval a ON a.id = t.approval_id
               WHERE a.site_id = $1) AS told,
              (SELECT count(*)::int FROM hum_event e JOIN hum_event_read r ON r.event_id = e.id
               WHERE e.site_id = $1 AND r.reader = 'automation_rules' AND r.read_at IS NULL) > 0 AS unread,
              (SELECT count(*)::int FROM hum_event WHERE site_id = $1 AND dispatched_at IS NULL) > 0 AS untold,
              (SELECT array_agg(DISTINCT rule_id::text ORDER BY rule_id::text)
               FROM automation_rule_run WHERE site_id = $1) AS ran`,
      here,
    ),
    {
      // The Manager who decided, and the Planner who read it.
      told: [manager, at.planner].sort(),
      unread: true,
      untold: true,
      ran: Object.values(on).sort(),
    },
  );
  const secrets = await all(
    h.pool,
    "SELECT id, secret_ciphertext AS sealed FROM webhook_secret WHERE webhook_id = $1",
    [webhook],
  );
  assert.equal(secrets.length, 1);
  const secret: string = secrets[0].id;

  /** The rules, what they did and what people decided, in their own order. */
  const history = async (db: Db) => ({
    // Keep the identities and ordered actions, including which event each run saw.
    runs: await all(
      db,
      `SELECT r.id, r.rule_id, r.rule_version, r.event_id, r.record_id, r.did, a.actions,
              a.state, a.hum_reason
       FROM automation_rule_run r JOIN automation_rule a ON a.id = r.rule_id ORDER BY r.id`,
    ),
    decisions: await all(
      db,
      `SELECT decision, edited, rule_id, drafted_name, drafted_event, drafted_conditions,
              drafted_actions, person_id, created_by, created_at
       FROM automation_rule_draft_decision WHERE site_id = $1 ORDER BY decision`,
      here,
    ),
    approvals: await all(
      db,
      `SELECT decision, reason, created_by FROM work_order_approval_decision
       WHERE site_id = $1 ORDER BY decision`,
      here,
    ),
    notices: await all(
      db,
      `SELECT i.id, n.person_id, n.record_id, e.id AS event_id, e.kind
       FROM hum_event e JOIN notification_item i ON i.event_id = e.id
       JOIN notification n ON n.id = i.notification_id
       WHERE e.kind IN ('automation_rule_notice', 'automation_rule_paused', 'purchase_suggested')
       ORDER BY i.id`,
    ),
  });
  const was = await history(h.pool);
  assert.deepEqual(was.approvals, [
    { decision: "approved", reason: null, created_by: manager },
    { decision: "rejected", reason: "Not this year", created_by: manager },
  ]);
  assert.deepEqual(
    was.decisions.map(({ decision, rule_id }) => [decision, rule_id !== null]),
    [
      ["accepted", true],
      ["edited", true],
      ["rejected", false],
    ],
  );
  const raisedHere = new Set(
    was.runs.filter((r) => r.rule_id === ids["Tell Terry"]).map((r) => r.id),
  );
  assert.equal(raisedHere.size, 3);

  /** Reads alone, so the restored plant stays as it came. */
  async function verify(app: Db) {
    draftsQuiet();
    assert.equal(sent.length, sentBefore);
    assert.deepEqual(await history(app), was);
    // The two tests' tries are as recent as each other: only a delivery's age counts.
    assert.deepEqual(
      await all(
        app,
        "SELECT id FROM webhook_delivery WHERE webhook_id = $1 AND event_id IS NULL",
        [webhook],
      ),
      [{ id: kept }],
    );
    assert.deepEqual(
      await all(app, "SELECT FROM webhook_try WHERE delivery_id = $1", [
        tooOld,
      ]),
      [],
    );
    assert.deepEqual(
      await one(
        app,
        `SELECT count(*)::int AS n, array_agg(DISTINCT v.epoch::text) AS epochs,
                bool_and((v.subscribed, v.switched_off, v.paused, v.called)
                  = ('{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[])) AS nobody
         FROM webhook_event v JOIN hum_event e ON e.id = v.event_id WHERE e.site_id = $1`,
        here,
      ),
      { n: 3, epochs: [NO_EPOCH], nobody: true },
    );
    // What the rules raised and suggested, under the author's name of the time.
    assert.deepEqual(
      await all(
        app,
        `SELECT w.title, made.source_id AS rule, made.source_name AS name,
                made.source_by_name AS author
         FROM work_order w JOIN audit_entry made ON made.table_name = 'work_order'
           AND made.record_id = w.id AND made.action = 'create'
         WHERE w.site_id = $1 AND w.created_by = 'system:automation'`,
        here,
      ),
      [
        {
          title: "Inspect the guard",
          rule: ids["Follow up"],
          name: "Follow up",
          author: "Priya Sample",
        },
      ],
    );
    const suggestions = await all(
      app,
      "SELECT id FROM automation_rule_run WHERE rule_id = $1",
      [ids[SEALS]],
    );
    assert.equal(suggestions.length, 3);
    for (const { id } of suggestions)
      assert.deepEqual(
        good(await purchasingOn(app).suggestion(store, at.site, id)).suggestion,
        {
          id,
          site_id: at.site,
          part_id: part,
          units: 7,
          suggested_by: { rule: SEALS, author: "Priya Sample" },
          request_id: null,
        },
      );
    const states = new Set<string>();
    for (const { id } of await all(
      app,
      "SELECT DISTINCT site_id AS id FROM automation_rule",
    ))
      for (const rule of good(
        await createAutomationRulesService({ pool: app }).list(h.admin, id),
      ).rules)
        states.add(rule.state.kind);
    assert.deepEqual([...states], ["restored"]);
  }

  const effects = (app: Db) =>
    one(
      app,
      `SELECT (SELECT count(*)::int FROM notification) AS notices,
              (SELECT count(*)::int FROM notification_item) AS items,
              (SELECT count(*)::int FROM mail_delivery) AS mail,
              (SELECT count(*)::int FROM mail_queue) AS queued,
              (SELECT count(*)::int FROM hum_event) AS events,
              (SELECT count(*)::int FROM automation_rule_run) AS runs,
              (SELECT count(*)::int FROM automation_rule_draft_decision) AS drafts,
              (SELECT count(*)::int FROM work_order) AS orders,
              (SELECT count(*)::int FROM work_order_approval) AS approvals,
              (SELECT count(*)::int FROM purchase_request) AS requests,
              (SELECT json_agg(to_jsonb(d) - 'rule_runs' ORDER BY d.id) FROM webhook_delivery d) AS calls,
              (SELECT json_agg(t ORDER BY t.delivery_id, t.attempt) FROM webhook_try t) AS tries`,
    );
  const said = async (app: Db) => {
    const page = good(
      await createAutomationRulesService({ pool: app }).runs(
        h.admin,
        at.site,
        ids[CALLS] ?? "",
        null,
      ),
    );
    return Object.fromEntries(page.runs.map((run) => [run.name, run.did]));
  };
  const queued = `Call to ${BOARD} queued`;
  const unsure = `Hum couldn’t confirm the call to ${BOARD}. Hum won’t retry it automatically.`;
  const tried = { Tried: queued, "Tried again": queued };

  /** Every worker, a day later. None finds anything to do. */
  const work = async (
    app: Db,
    restored: ReturnType<typeof webhooksOn>,
  ): Promise<void> => {
    assert.equal(await runRules(app), 0);
    assert.deepEqual(await dispatchEvents(app), []);
    ahead += 24 * HOUR;
    assert.equal(await restored.drain(), 0);
  };

  /** Hum starts on a restored copy: its workers correct one call's words and do nothing else. */
  async function replay(app: Db) {
    const restored = webhooksOn(app);
    assert.deepEqual(await said(app), { ...tried, Queued: queued });
    const quiet = await effects(app);
    assert.equal(quiet.queued, 0);
    const entries = () =>
      one(app, "SELECT count(*)::int AS entries FROM audit_entry");
    const before = await entries();
    await work(app, restored);
    assert.deepEqual(await entries(), { entries: before.entries + 1 });
    await work(app, restored);
    assert.deepEqual(await entries(), { entries: before.entries + 1 });
    assert.deepEqual(await effects(app), quiet);
    const { runs, ...rest } = was;
    const now = await history(app);
    assert.deepEqual({ ...rest, runs: [] }, { ...now, runs: [] });
    assert.deepEqual(
      now.runs.map((r) => r.id),
      runs.map((r) => r.id),
    );
    assert.equal(sent.length, sentBefore);
    draftsQuiet();
    assert.deepEqual(await said(app), { ...tried, Queued: unsure });
    // The correction is an entry of its own: who queued the call is still said.
    const activity = async (person: string) =>
      good(
        await createAuditService({ pool: app }).page(person, at.site, {
          table: "work_order",
          record: queuedOrder,
        }),
      ).entries.map((entry) => entry.action);
    const admin = await activity(h.admin);
    for (const words of [`${queued} by rule “${CALLS}”`, unsure])
      assert.equal(admin.filter((action) => action === words).length, 1);
    const technician = await activity(at.tech);
    assert.equal(
      technician.filter(
        (action) =>
          action ===
          "Hum couldn’t confirm a webhook call. Hum won’t retry it automatically.",
      ).length,
      1,
    );
    assert.ok(technician.includes(`Webhook call queued by rule “${CALLS}”`));
    assert.ok(technician.every((action) => !action.includes(BOARD)));
    assert.deepEqual(
      await all(
        app,
        `SELECT a.action, a.source_name AS rule, a.source_by_name AS author
         FROM audit_entry a JOIN automation_rule_run r ON r.id = a.record_id
         WHERE a.table_name = 'automation_rule_run' AND r.rule_id = $1 AND r.record_id = $2
         ORDER BY a.id`,
        [ids[CALLS], queuedOrder],
      ),
      [
        // The engine makes the run, then writes what it did.
        { action: "create", rule: CALLS, author: "Priya Sample" },
        { action: "update", rule: CALLS, author: "Priya Sample" },
        { action: "update", rule: CALLS, author: "Priya Example" },
      ],
    );
  }

  /**
   * An Admin switches the webhook and its rule back on after `replay`. The
   * same workers then act once, on new work alone, which shows that they
   * would have acted on the old.
   */
  async function resume(app: Db) {
    const restored = webhooksOn(app);
    const list = await restoredList(app);
    assert.ok(list);
    const live = await one(
      app,
      `SELECT (SELECT count(*)::int FROM webhook WHERE deleted_at IS NULL) AS webhooks,
              (SELECT count(*)::int FROM automation_rule WHERE deleted_at IS NULL) AS automations`,
    );
    const { webhooks, automations } = list.remaining;
    assert.deepEqual({ webhooks, automations }, live);
    assert.ok(list.sites.webhooks.includes(at.site));
    const view = async () =>
      good(await restored.detail(h.admin, at.site, webhook)).webhook;
    const off = await view();
    assert.equal(off.address, null);
    assert.equal(off.off?.reason, "restore");
    assert.deepEqual(off.events, EVENTS);
    // An address alone leaves it off. Switching it on gives it a new secret.
    good(
      await restored.edit(h.admin, at.site, webhook, {
        ...settings("again"),
        intent: randomUUID(),
        version: off.version,
      }),
    );
    const addressed = await view();
    assert.equal(addressed.address, settings("again").address);
    assert.deepEqual(addressed.off, off.off);
    assert.equal(addressed.secret_issued_at, null);
    assert.deepEqual(await restoredList(app), list);
    assert.deepEqual(await all(app, "SELECT id FROM webhook_secret"), []);
    const back = good(
      await restored.switchOn(h.admin, at.site, webhook, {
        intent: randomUUID(),
      }),
    );
    assert.ok(back.secret && back.secret !== issuedOnce);
    assert.equal((await view()).off, null);
    const issued = await one(
      app,
      `SELECT id FROM webhook_secret
       WHERE webhook_id = $1 AND deleted_at IS NULL AND works_until IS NULL`,
      [webhook],
    );
    assert.notEqual(issued.id, secret);
    assert.deepEqual(
      await all(
        app,
        `SELECT record_id, after_value = '{}' AS empty,
                after_value ->> 'secret_ciphertext' = '[redacted]' AS hidden
         FROM audit_entry WHERE table_name = 'webhook_secret' AND action = 'create'
           AND record_id = ANY ($1) ORDER BY id`,
        [[secret, issued.id]],
      ),
      [
        { record_id: secret, empty: true, hidden: null },
        { record_id: issued.id, empty: false, hidden: true },
      ],
    );
    assert.deepEqual(await restoredList(app), {
      ...list,
      remaining: { ...list.remaining, webhooks: webhooks - 1 },
      sites: {
        ...list.sites,
        webhooks: list.sites.webhooks.filter((id) => id !== at.site),
      },
    });
    await work(app, restored);
    assert.equal(sent.length, sentBefore, "switching it on sends nothing old");

    const steps = automationSteps(app, app);
    await steps.switchOn(h.admin, at.site, ids[CALLS] ?? "");
    await work(app, restored);
    assert.equal(sent.length, sentBefore, "nor does its rule");
    const { runs } = await history(app);
    assert.equal(runs.length, was.runs.length);

    const fresh = await withActor(
      app,
      h.admin,
      async (tx) =>
        (
          await insertWorkOrder(tx, h.admin, at.site, {
            asset_id: at.pump,
            location_id: at.line,
            title: "After the restore",
            work_type: "breakdown",
            sub_type_id: null,
            description: null,
            estimated_hours: null,
            urgency: "normal",
          })
        ).id,
    );
    assert.ok((await runRules(app)) > 0);
    ahead += 1_000;
    while ((await restored.drain()) > 0);
    await tell(app);
    await work(app, restored);
    assert.equal(sent.length, sentBefore + 1, "the new order calls once");
    const old = new Set(was.runs.map((r) => r.id));
    assert.deepEqual(
      (await history(app)).runs
        .filter((r) => !old.has(r.id))
        .map((r) => [r.rule_id, r.record_id]),
      [[ids[CALLS], fresh]],
    );
    assert.deepEqual((await history(app)).notices, was.notices);
    draftsQuiet();
    // Later copies start from the same count.
    sent.length = sentBefore;
  }

  return {
    /** What no package may hold. */
    hidden: [
      issuedOnce,
      secrets[0].sealed as string,
      new URL(settings("first").address).host,
    ],
    verify,
    replay,
    resume,
  };
}
