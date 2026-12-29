import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import {
  type ApprovalItem,
  approvalPaths,
  type RuleAction,
} from "@hum/session";
import type pg from "pg";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createAuditService } from "../src/audit.ts";
import { createRuleDrafts } from "../src/automation-draft.ts";
import { runAutomationRules } from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { dispatchEvents } from "../src/notifications.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { restoredList } from "../src/restored-list.ts";
import type { WebhookQueue } from "../src/webhook-delivery.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { automationPlant } from "./automation-plant.ts";
import type { restoreDatabase } from "./restore-db.ts";
import { comparePlant, type Readers } from "./restore-proof/compare.ts";
import { disconnect, fill, problemsAfter } from "./restore-proof/faults.ts";
import type { SyncHarness } from "./sync-harness.ts";

/**
 * Automation rules, approvals and webhooks through a real export and restore,
 * compared record by record (#1508). Every name is invented, and a stub stands
 * in for each webhook's receiver and for the AI, so nothing leaves the test.
 */

const HOUR = 60 * 60_000;
const BOARD = "Line board";
const EVENTS = ["asset_changed", "work_reopened"];
const CALLS = "Call the board";
const SEALS = "Seal kits";
const NO_EPOCH = "00000000-0000-0000-0000-000000000000";

export function sampleDrafts(
  h: SyncHarness,
  onRequest: () => void,
  name = "Line 3 breakdowns",
  rules = createAutomationRulesService({ pool: h.appPool }),
) {
  const config = parseAiConfig(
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
  );
  return createRuleDrafts({
    gateway: createAiGateway({
      pool: h.appPool,
      config,
      fetch: async () => {
        onRequest();
        return Response.json({
          outcome: "draft",
          name,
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
}

export async function seedAutomation(h: SyncHarness) {
  // The clock starts ahead, so what the engine queues by its own is due.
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
  const webhooksOn = (pool: pg.Pool) =>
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
    address: `https://board.example.test/${path}`,
    events: EVENTS,
    account: { role: "Planner" as const },
  });
  /** What a good answer holds, or the test ends with the refusal. */
  function good<T extends object>(answer: T): Exclude<T, { error: unknown }> {
    if ("error" in answer) assert.fail(JSON.stringify(answer.error));
    return answer as Exclude<T, { error: unknown }>;
  }
  const ruled = async (pool: pg.Pool) => {
    let read = 0;
    for (let n = -1; n !== 0; read += n) n = await runAutomationRules(pool);
    return read;
  };
  const purchasingOn = (pool: pg.Pool) =>
    createPurchasingService({ pool, policy: signedInPurchasing });

  let draftRequests = 0;
  /** One draft from a stub AI, which the Planner rejects. */
  async function rejectDraft(planner: string, site: string) {
    const drafts = sampleDrafts(h, () => {
      draftRequests++;
    });
    const reply = good(
      await drafts.draft(
        planner,
        site,
        "When a breakdown is created, tell every Planner",
      ),
    );
    assert.ok(reply.kind === "draft", JSON.stringify(reply));
    const decided = good(
      await drafts.decide(planner, site, { proof: reply.proof, rule: null }),
    );
    assert.equal(decided.decision, "rejected");
    assert.equal(draftRequests, 1);
  }

  type Plant = Awaited<ReturnType<typeof automationPlant>>;

  /** One approval waiting, one approved and one rejected, whose Planner has read why. */
  async function seedApprovals(at: Plant, manager: string) {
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
      const { rows } = await h.pool.query<{ id: string }>(
        "SELECT id FROM work_order_approval WHERE work_order_id = $1",
        [made.work_order.id],
      );
      const [approval, ...more] = rows;
      assert.ok(approval && more.length === 0);
      if (decision) {
        const item: ApprovalItem = await ask(
          manager,
          "GET",
          approvalPaths.item(approval.id),
        );
        await ask(manager, "POST", approvalPaths.decision(approval.id), {
          facts_version: item.facts_version,
          ...decision,
        });
      }
      return { approval: approval.id, order: made.work_order.id };
    };
    const waiting = await asked("Replace the coupling");
    await asked("Line the chute", { decision: "approved" });
    const rejected = await asked("Repaint the guard", {
      decision: "rejected",
      reason: "Not this year",
    });
    await at.read(at.planner, `/api/work-orders/${rejected.order}`);
    return waiting.approval;
  }

  /** A rule for each action, all on, and a tenth that is paused. Returns their ids by name. */
  async function seedRules(at: Plant, webhook: string) {
    const {
      rows: [{ organisation_id }],
    } = await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
      at.site,
    ]);
    const crew = await at.make("site_crew", {
      site_id: at.site,
      name: "Crew B",
    });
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
    const tell: RuleAction = {
      kind: "notify",
      people: [at.tech],
      roles: [],
      crews: [],
    };
    const actions: [name: string, action: RuleAction][] = [
      ["Tell Terry", tell],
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
      ["Paused", tell],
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

  const at = await automationPlant(h);
  const manager = (await at.member("Mina Sample", "Manager")).person;
  const store = (await at.member("Stella Sample", "Storekeeper")).person;
  const source = webhooksOn(h.appPool);
  good(
    await source.changePrivateAddresses(h.admin, at.site, {
      intent: randomUUID(),
      private_addresses: "https",
      version: 0,
    }),
  );
  const webhook = randomUUID();
  good(
    await source.create(h.admin, at.site, {
      intent: webhook,
      ...settings("first"),
    }),
  );
  const { ids, part } = await seedRules(at, webhook);
  await rejectDraft(at.planner, at.site);
  const waiting = await seedApprovals(at, manager);

  // Two calls that will be retried, one with no try yet and one event unread.
  for (const title of ["Tried", "Tried again"]) {
    await at.raise(title);
    await ruled(h.appPool);
    ahead += 1_000;
    while ((await source.drain()) > 0);
  }
  assert.equal(sent.length, 2);
  const queuedOrder = await at.raise("Queued");
  await ruled(h.appPool);
  await dispatchEvents(h.appPool);
  await at.raise("Unread");

  // Two tests with a recent try, on either side of the 720 hours kept.
  status = 204;
  const tests: string[] = [];
  for (const age of [719, 721]) {
    const version = good(await source.detail(h.admin, at.site, webhook)).webhook
      .version;
    const by = { intent: randomUUID(), version };
    const answer = good(await source.test(h.admin, at.site, webhook, by));
    assert.equal(answer.outcome, "accepted");
    const id = sent.at(-1) ?? "";
    tests.push(id);
    const { rowCount } = await h.pool.query(
      "UPDATE webhook_delivery SET created_at = $2 WHERE id = $1",
      [id, new Date(Date.now() - age * HOUR)],
    );
    assert.equal(rowCount, 1);
    ahead += 1_000;
  }
  const [kept = "", tooOld = ""] = tests;
  // The runs keep their author's name as it was then.
  await at.edit("person", at.planner, { name: "Priya Example" });

  const all = async (pool: pg.Pool, sql: string, values: unknown[] = []) =>
    (await pool.query(sql, values)).rows;
  const one = async (pool: pg.Pool, sql: string, values: unknown[] = []) => {
    const [row, ...more] = await all(pool, sql, values);
    assert.ok(row && more.length === 0, sql);
    return row;
  };
  // A pre-0235 claim could expire after a POST without leaving a try.
  // Model the 0237 backfill without inventing a dispatch timestamp.
  const expired = await one(
    h.pool,
    `UPDATE webhook_delivery SET claim = gen_random_uuid(),
       claimed_until = now() - interval '1 second', claimed_at_upgrade = true
     WHERE state = 'waiting' AND attempts = 0 AND dispatch_started_at IS NULL
     RETURNING id`,
  );
  assert.equal(
    (
      await one(
        h.pool,
        `SELECT count(*)::int AS n FROM webhook_delivery
       WHERE state = 'retry' AND dispatch_started_at IS NOT NULL`,
      )
    ).n,
    2,
  );
  const sentBefore = sent.length;
  assert.equal(sentBefore, 4);
  assert.deepEqual(signed, [true, true, true, true]);
  // Every state the restore has to settle is there.
  assert.deepEqual(
    await all(
      h.pool,
      `SELECT state, attempts, event_id IS NULL AS test, count(*)::int AS n,
              bool_and(rule_runs <> '{}') AS runs
       FROM webhook_delivery GROUP BY 1, 2, 3 ORDER BY 1, 2`,
    ),
    [
      { state: "accepted", attempts: 1, test: true, n: 2, runs: false },
      { state: "retry", attempts: 1, test: false, n: 2, runs: true },
      { state: "waiting", attempts: 0, test: false, n: 1, runs: true },
    ],
  );
  assert.deepEqual(
    await all(
      h.pool,
      "SELECT state, count(*)::int AS n FROM work_order_approval GROUP BY 1 ORDER BY 1",
    ),
    ["approved", "rejected", "waiting"].map((state) => ({ state, n: 1 })),
  );
  const seeded = await one(
    h.pool,
    `SELECT (SELECT count(*)::int FROM work_order_approval_decision) AS decisions,
            (SELECT array_agg(person_id::text ORDER BY person_id::text)
             FROM work_order_approval_told) AS told,
            (SELECT count(*)::int FROM site_webhook_setting) AS settings,
            (SELECT count(*)::int FROM hum_event_read WHERE read_at IS NULL) > 0 AS unread,
            (SELECT array_agg(decision) FROM automation_rule_draft_decision) AS drafts,
            (SELECT array_agg(DISTINCT rule_id::text ORDER BY rule_id::text)
             FROM automation_rule_run) AS ran`,
  );
  const { Paused: paused, ...on } = ids;
  assert.deepEqual(seeded, {
    decisions: 2,
    // The Manager who decided, and the Planner who read it.
    told: [manager, at.planner].sort(),
    settings: 1,
    unread: true,
    drafts: ["rejected"],
    ran: Object.values(on).sort(),
  });
  assert.ok(paused);
  const { secret } = await one(
    h.pool,
    "SELECT id AS secret FROM webhook_secret WHERE webhook_id = $1",
    [webhook],
  );

  // Keep the identities and ordered actions, including which event each run saw.
  const runs = (db: pg.Pool) =>
    all(
      db,
      `SELECT r.id, r.rule_id, r.rule_version, r.event_id, r.record_id, r.did, a.actions
     FROM automation_rule_run r JOIN automation_rule a ON a.id = r.rule_id
     WHERE r.site_id = $1 ORDER BY r.id`,
      [at.site],
    );
  const history = await runs(h.pool);
  const notices = (db: pg.Pool) =>
    all(
      db,
      `SELECT i.id, n.person_id, n.record_id, e.id AS event_id
       FROM hum_event e JOIN notification_item i ON i.event_id=e.id
       JOIN notification n ON n.id=i.notification_id
       WHERE e.site_id=$1 AND e.kind='automation_rule_notice'
         AND e.caused_by_rule=$2 ORDER BY i.id`,
      [at.site, ids["Tell Terry"]],
    );
  const delivered = await notices(h.pool);
  // The group's last kind can change when a second notice joins it.
  assert.equal(delivered.length, 3);
  assert.deepEqual([...new Set(delivered.map((n) => n.person_id))], [at.tech]);

  return async function checkAutomation(
    target: Awaited<ReturnType<typeof restoreDatabase>>,
    readers: Readers,
  ) {
    // Compared before Hum starts there. The copies need the database to themselves.
    await comparePlant(h.pool, target.app, readers);
    await disconnect(target.app);
    await disconnect(target.admin);
    for (const [sql, expected, id] of [
      [
        `UPDATE webhook_delivery SET dispatch_started_at = now(),
         claimed_at_upgrade = true, unconfirmed_before_resend = true
       WHERE id = '${expired.id}' RETURNING id`,
        "webhook_delivery id=$id: claimed_at_upgrade, dispatch_started_at, unconfirmed_before_resend",
        expired.id,
      ],
      [
        "UPDATE work_order_approval SET rule_name = 'Other rule' WHERE state = 'waiting' RETURNING id",
        "work_order_approval id=$id: rule_name",
        waiting,
      ],
      [
        `UPDATE webhook_try SET status = 202
       WHERE delivery_id = '${kept}' AND status = 204 RETURNING delivery_id AS id`,
        "webhook_try attempt=1 delivery_id=$id: status",
        kept,
      ],
    ] as const) {
      const fault = await problemsAfter(target, h.pool, readers, sql);
      assert.equal(fault.ids.id, id);
      assert.deepEqual(fault.problems, fill([expected], fault.ids));
    }
    await comparePlant(h.pool, target.app, readers);

    // The two tests' tries are as recent as each other: only a delivery's age counts.
    const { app } = target;
    assert.deepEqual(await runs(app), history);
    assert.deepEqual(await notices(app), delivered);
    assert.deepEqual(
      await all(
        app,
        `SELECT decision, reason, created_by FROM work_order_approval_decision
      WHERE site_id=$1 ORDER BY decision`,
        [at.site],
      ),
      [
        { decision: "approved", reason: null, created_by: manager },
        { decision: "rejected", reason: "Not this year", created_by: manager },
      ],
    );
    assert.deepEqual(
      await all(app, "SELECT id FROM webhook_delivery WHERE event_id IS NULL"),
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
        `SELECT count(*)::int AS n, array_agg(DISTINCT epoch::text) AS epochs,
              bool_and(subscribed || switched_off || paused || called = '{}') AS nobody
       FROM webhook_event`,
      ),
      { n: 3, epochs: [NO_EPOCH], nobody: true },
    );
    const local = () =>
      one(
        app,
        `SELECT (SELECT count(*)::int FROM hum_event_read WHERE read_at IS NULL) AS unread,
              (SELECT count(*)::int FROM mail_queue) AS mail,
              (SELECT count(*)::int FROM webhook_secret) AS secrets`,
      );
    assert.deepEqual(await local(), { unread: 0, mail: 0, secrets: 0 });

    // What the rules raised and suggested, under the author's name of the time.
    const raised = await all(
      app,
      `SELECT w.title, made.source_id AS rule, made.source_name AS name,
            made.source_by_name AS author
     FROM work_order w JOIN audit_entry made ON made.table_name = 'work_order'
       AND made.record_id = w.id AND made.action = 'create'
     WHERE w.created_by = 'system:automation'`,
    );
    assert.deepEqual(raised, [
      {
        title: "Inspect the guard",
        rule: ids["Follow up"],
        name: "Follow up",
        author: "Priya Sample",
      },
    ]);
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

    const effects = () =>
      all(
        app,
        `SELECT (SELECT count(*)::int FROM notification) AS notices,
              (SELECT count(*)::int FROM mail_delivery) AS mail,
              (SELECT count(*)::int FROM hum_event) AS events,
              (SELECT count(*)::int FROM automation_rule_run) AS runs,
              (SELECT count(*)::int FROM work_order) AS orders,
              (SELECT count(*)::int FROM purchase_request) AS requests,
              (SELECT json_agg(to_jsonb(d) - 'rule_runs' ORDER BY d.id) FROM webhook_delivery d) AS calls,
              (SELECT json_agg(t ORDER BY t.delivery_id, t.attempt) FROM webhook_try t) AS tries`,
      );
    const said = async () => {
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
    assert.deepEqual(await said(), { ...tried, Queued: queued });
    const quiet = await effects();
    assert.deepEqual(quiet[0].requests, 0);
    assert.equal(sent.length, sentBefore);
    const restored = webhooksOn(app);
    const work = async () => {
      assert.equal(await ruled(app), 0);
      assert.deepEqual(await dispatchEvents(app), []);
      ahead += 24 * HOUR;
      assert.equal(await restored.drain(), 0);
    };
    await work();
    const corrected = await one(
      app,
      "SELECT count(*)::int AS entries FROM audit_entry",
    );
    await work();
    assert.deepEqual(
      await one(app, "SELECT count(*)::int AS entries FROM audit_entry"),
      corrected,
    );
    assert.deepEqual(await effects(), quiet);
    assert.deepEqual(await notices(app), delivered);
    assert.equal(sent.length, sentBefore);
    assert.deepEqual(await said(), { ...tried, Queued: unsure });
    // The correction is an entry of its own: who queued the call is still said.
    const activity = good(
      await createAuditService({ pool: app }).page(h.admin, at.site, {
        table: "work_order",
        record: queuedOrder,
      }),
    ).entries.map((entry) => entry.action);
    for (const words of [`${queued} by rule “${CALLS}”`, unsure])
      assert.equal(activity.filter((action) => action === words).length, 1);
    const technician = good(
      await createAuditService({ pool: app }).page(at.tech, at.site, {
        table: "work_order",
        record: queuedOrder,
      }),
    ).entries.map((entry) => entry.action);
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

    // An address alone leaves it off. Switching it on gives it a new secret.
    const list = await restoredList(app);
    assert.ok(list);
    assert.equal(list.remaining.webhooks, 1);
    assert.equal(list.remaining.automations, Object.keys(ids).length);
    assert.ok(list.remaining.passwords > 0);
    const view = async () =>
      good(await restored.detail(h.admin, at.site, webhook)).webhook;
    const off = await view();
    assert.equal(off.address, null);
    assert.equal(off.off?.reason, "restore");
    assert.deepEqual(off.events, EVENTS);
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
    assert.deepEqual(addressed.events, EVENTS);
    assert.deepEqual(await restoredList(app), list);
    assert.equal((await local()).secrets, 0);

    // The answer's one-time secret is never read here.
    good(
      await restored.switchOn(h.admin, at.site, webhook, {
        intent: randomUUID(),
      }),
    );
    const back = await view();
    assert.equal(back.off, null);
    assert.deepEqual(back.events, EVENTS);
    const issued = await one(
      app,
      `SELECT id, created_at FROM webhook_secret
     WHERE webhook_id = $1 AND deleted_at IS NULL AND works_until IS NULL`,
      [webhook],
    );
    assert.equal(back.secret_issued_at, issued.created_at.toISOString());
    assert.notEqual(issued.id, secret);
    assert.deepEqual(
      await all(
        app,
        `SELECT record_id, after_value = '{}' AS empty,
              after_value ->> 'secret_ciphertext' = '[redacted]' AS hidden
       FROM audit_entry WHERE table_name = 'webhook_secret' AND action = 'create'
       ORDER BY id`,
      ),
      [
        { record_id: secret, empty: true, hidden: null },
        { record_id: issued.id, empty: false, hidden: true },
      ],
    );
    assert.deepEqual(await restoredList(app), {
      ...list,
      remaining: { ...list.remaining, webhooks: 0 },
      sites: { ...list.sites, webhooks: [] },
    });
    await work();
    assert.equal(sent.length, sentBefore, "switching it on sends nothing old");
    assert.equal(draftRequests, 1);
    assert.deepEqual(await notices(app), delivered);
  };
}
