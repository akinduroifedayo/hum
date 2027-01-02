import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  migrationFiles,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  agentProposalKinds,
  can,
  type FirstWeek,
  firstWeekProgress,
  holdableStatuses,
  holdRule,
  proposalActions,
  workOrderMoveAction,
} from "@hum/session";
import pg from "pg";
import { readEvents } from "../src/event-readers.ts";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, readArchive, server } from "./restore-fixture.ts";
import {
  BRIEF_FAULTS,
  pickFor,
  seedBriefs,
} from "./restore-proof/approval-briefs.ts";
import {
  AUTOMATION_FAULTS,
  LEFT_LIVE,
  seedAutomation,
} from "./restore-proof/automation.ts";
import {
  assertCarriedSafety,
  carriedSafetyRefusals,
} from "./restore-proof/carried.ts";
import { restoreChoices } from "./restore-proof/choices.ts";
import {
  comparePlant,
  type Readers,
  readersOf,
} from "./restore-proof/compare.ts";
import {
  disconnect,
  fill,
  inCopy,
  problemsAfter,
  problemsOf,
} from "./restore-proof/faults.ts";
import {
  FIRST_WEEK_FAULTS,
  type LoopbackProvider,
  loopbackProvider,
  seedFirstWeek,
} from "./restore-proof/first-week.ts";
import { reportEvidence } from "./restore-proof/import-ask.ts";
import { mockProvider, seedLoom } from "./restore-proof/loom.ts";
import { seedMachines } from "./restore-proof/machines.ts";
import {
  seedOldWork,
  verifyOldWork,
  WALK_UNDO,
} from "./restore-proof/old-work.ts";
import { seedPlant } from "./restore-proof/plant.ts";
import { kilnModel, seedProposals } from "./restore-proof/proposals.ts";
import { ATTACHED, ATTACHED_LATER, FOUNDRY } from "./restore-proof/since.ts";
import { seedSix } from "./restore-proof/six.ts";
import {
  allowedLists,
  listProblems,
  missingTypes,
  statesOf,
  storedStates,
} from "./restore-proof/states.ts";
import { PENDING_TYPES, UNSTORED } from "./restore-proof/unstored.ts";
import { seedWebhooks } from "./restore-proof/webhooks.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

const PASSWORD = "Glintmill red pin 2026!";
const UNEXPLAINED = "the plant stores none, and no list says why";

/** An event reader of the plant, and one of the install that receives its package. */
const SOURCE_READER = "pg_old_feed";
const OWN_READER = "pg_new_feed";

/** The plant's one comment edit still inside its Undo. The restore reopens it. */
const PENDING_EDIT = `(SELECT id FROM agent_proposal
  WHERE kind = 'comment_edit' AND status = 'waiting')`;

/** What agents may do and propose since #1472 to #1475, and how many records say so. */
const PROGRAM_STATES: Record<string, number> = {
  "agent_grant.action=commentOnWorkOrders": 1,
  "agent_grant.action=moveWorkOrderStatus": 1,
  "agent_grant.action=recordMeterReading": 1,
  "agent_grant.action=sendAppRequest": 1,
  "agent_proposal.acting_role=Requester": 2,
  "agent_proposal.acting_role=Team lead": 3,
  "agent_proposal.acting_role=Technician": 12,
  "agent_proposal.closed_as=comment_changed": 1,
  "agent_proposal.closed_as=comment_edit_window": 1,
  "agent_proposal.closed_as=comment_withdrawn": 1,
  "agent_proposal.closed_as=mention_refused": 1,
  "agent_proposal.closed_as=not_saved": 1,
  "agent_proposal.closed_as=role_refused": 1,
  "agent_proposal.kind=comment": 2,
  "agent_proposal.kind=comment_edit": 9,
  "agent_proposal.kind=comment_withdraw": 1,
  "agent_proposal.kind=meter_reading": 3,
  "agent_proposal.kind=request_create": 2,
  "agent_proposal.kind=status_move": 1,
  "meter_reading.source=api": 3,
};

/**
 * The foundry's imported people: name, the email and rate still waiting for an
 * invitation, the rate an invitation put in use, and whether an undo removed them.
 */
const PEOPLE = [
  ["SN Nia Marl", "sn.nia@example.test", 31.5, null, false],
  ["SN Oz Flint", null, 0, null, false],
  ["SN Pim Dray", null, null, 28, false],
  ["SN Quin Ashe", null, null, 30, false],
  ["SN Rae Holm", "sn.rae@example.test", null, null, true],
];

/** Its approvals: each state, why it ended if a rule or an order ended it, and how many. */
const APPROVALS = [
  ["approved", "", 3],
  ["ended", "cancelled", 1],
  // Rejected, then sent again once its cost no longer needed a yes.
  ["ended", "no_longer_needed", 1],
  ["ended", "replaced", 1],
  ["ended", "rule_off", 1],
  ["ended", "rule_removed", 1],
  ["ended", "site_off", 1],
  ["rejected", "", 2],
  ["waiting", "", 5],
];

/** Flips one bit of a file part, and its checksum with it. */
const flip = (from: string) => `
  UPDATE ${from}_part SET data = set_byte(data, 0, get_byte(data, 0) # 1),
    sha256 = encode(sha256(set_byte(data, 0, get_byte(data, 0) # 1)), 'hex')`;

/** The notices seed's invite, still being sent when the plant was exported. */
const MID_SEND = `(SELECT id FROM mail_delivery
  WHERE event = 'invite' AND recipient_address = 'nt.hal.viewer@example.test')`;

// `$id` is the record a fault changed; every line the comparison may say is listed.
const FAULTS: [name: string, sql: string, problems: string[]][] = [
  ...AUTOMATION_FAULTS,
  ...FIRST_WEEK_FAULTS,
  ...BRIEF_FAULTS,
  [
    "a restored delivery still leased",
    `UPDATE webhook_delivery SET claim=gen_random_uuid(), claimed_until=now()
     WHERE stopped_by='restore' AND attempts=1
       AND webhook_id=(SELECT id FROM webhook WHERE name='Line board') RETURNING id`,
    ["webhook_delivery id=$id: claim, claimed_until"],
  ],
  [
    "a webhook event belonging to the receiving install",
    `UPDATE webhook_event SET epoch=(SELECT id FROM sync_epoch)
     WHERE event_id=(SELECT event_id FROM webhook_event ORDER BY event_id LIMIT 1) RETURNING event_id`,
    ["webhook_event event_id=$event_id: epoch"],
  ],
  [
    "a hierarchy decision attributed to another column",
    `UPDATE import_proposal_decision SET proposed='{"column":"f3s1c2"}',used='{"column":"f3s1c2"}'
     WHERE about='parents' AND target='f3s1' RETURNING id`,
    ["import_proposal_decision id=$id: proposed, used"],
  ],
  [
    "history detached from its imported order",
    `UPDATE work_order_import SET work_order_id=gen_random_uuid()
     WHERE source_id='K-2' RETURNING id`,
    ["work_order_import id=$id: work_order_id"],
  ],
  [
    "a changed revival time for the cancelled order",
    `UPDATE import_batch_refresh SET undone_at=undone_at-interval '1 day'
     WHERE kind='work_order' AND undone_at IS NOT NULL RETURNING batch_id AS batch,record_id AS record`,
    ["import_batch_refresh batch_id=$batch record_id=$record: undone_at"],
  ],
  [
    "a proposal request still claimed after restore",
    `INSERT INTO import_proposal_claim (id, request_digest, holder)
     SELECT id, request_digest, gen_random_uuid() FROM import_proposal_set LIMIT 1 RETURNING id`,
    ["import_proposal_claim: a restored install starts with none"],
  ],
  [
    "an edited import decision with a changed row count",
    "UPDATE import_proposal_decision SET row_count = row_count + 1 WHERE target = 'f2s1c4' AND decision = 'edited' RETURNING id",
    ["import_proposal_decision id=$id: row_count"],
  ],
  [
    "a hidden first week list made visible",
    "UPDATE first_week_list SET hidden = false WHERE hidden RETURNING id",
    ["first_week_list id=$id: hidden"],
  ],
  [
    "a changed value",
    "UPDATE asset SET name = name || ' 2' WHERE id = (SELECT id FROM asset ORDER BY id LIMIT 1) RETURNING id",
    ["asset id=$id: name"],
  ],
  [
    "a link to another record",
    `UPDATE work_order SET asset_id = other.id FROM (
       SELECT w.id AS order_id, a.id FROM work_order w JOIN asset a
         ON a.site_id = w.site_id AND a.id <> w.asset_id ORDER BY w.id, a.id LIMIT 1) other
     WHERE work_order.id = other.order_id RETURNING work_order.id`,
    ["work_order id=$id: asset_id"],
  ],
  [
    "one byte of a photo or recording",
    `${flip("media")} WHERE id = (SELECT p.id FROM media_part p JOIN media m ON m.id = p.media_id
       WHERE p.data IS NOT NULL AND m.verified_at IS NOT NULL ORDER BY p.id LIMIT 1)
     RETURNING id, media_id AS owner`,
    [
      "media id=$owner: its file does not match its checksum",
      "media_part id=$id: data, sha256",
    ],
  ],
  [
    "one byte of a document",
    `${flip("document")} WHERE id = (SELECT p.id FROM document_part p JOIN document_version v ON v.id = p.version_id
       WHERE v.verified_at IS NOT NULL
         AND NOT EXISTS (SELECT FROM document_version c WHERE c.copied_from_id = v.id) ORDER BY p.id LIMIT 1)
     RETURNING id, version_id AS owner`,
    [
      "document_version id=$owner: its file does not match its checksum",
      "document_part id=$id: data, sha256",
    ],
  ],
  [
    "a copied document that follows another original",
    `UPDATE document_version c SET copied_from_id = (SELECT s.id FROM document_version s
       WHERE s.verified_at IS NOT NULL AND s.copied_from_id IS NULL AND s.digest <> c.digest
       ORDER BY s.id LIMIT 1)
     WHERE c.id = (SELECT id FROM document_version WHERE copied_from_id IS NOT NULL ORDER BY id LIMIT 1)
     RETURNING id`,
    [
      "document_version id=$id: its file does not match its checksum",
      "document_version id=$id: copied_from_id",
    ],
  ],
  [
    "a missing record",
    "DELETE FROM work_order_time WHERE id = (SELECT id FROM work_order_time ORDER BY id LIMIT 1) RETURNING id",
    ["work_order_time id=$id: missing after the restore"],
  ],
  [
    "an extra record",
    "INSERT INTO person (organisation_id, name) SELECT id, 'Extra' FROM organisation RETURNING id",
    ["person id=$id: not in the original"],
  ],
  [
    "a changed audit entry",
    `UPDATE audit_entry SET after_value = after_value || '{"name": "Other"}'
     WHERE id = (SELECT min(id) FROM audit_entry WHERE after_value ? 'name') RETURNING id`,
    ["audit_entry id=$id: after_value"],
  ],
  [
    "a site on Hum's AI switched off for a key it didn't use",
    `UPDATE site_ai_setting SET mode = 'off' WHERE mode = 'on'
     AND site_id = (SELECT id FROM site WHERE code = 'AX3') RETURNING id`,
    ["site_ai_setting id=$id: mode"],
  ],
  [
    "a site that forgot it used its own key",
    `UPDATE site_ai_setting SET resume_mode = NULL
     WHERE site_id = (SELECT id FROM site WHERE code = 'AX1') RETURNING id`,
    ["site_ai_setting id=$id: resume_mode"],
  ],
  [
    "a site that took its own agent for its own key",
    `UPDATE site_ai_setting SET resume_mode = 'own_key'
     WHERE site_id = (SELECT id FROM site WHERE code = 'AX5') RETURNING id`,
    ["site_ai_setting id=$id: resume_mode"],
  ],
  [
    "a site switched off its on-site model",
    `UPDATE site_ai_setting SET mode = 'off'
     WHERE site_id = (SELECT id FROM site WHERE code = 'AX6') RETURNING id`,
    ["site_ai_setting id=$id: mode"],
  ],
  [
    "an email cut off mid-send that still reads as under way",
    `UPDATE mail_delivery SET outcome = 'sent', failure_reason = NULL, may_have_left = false
     WHERE id = ${MID_SEND} RETURNING id`,
    ["mail_delivery id=$id: failure_reason, may_have_left, outcome"],
  ],
  [
    "a delivered email that reads as interrupted too",
    `UPDATE mail_delivery SET outcome = 'failed', failure_reason = 'interrupted', may_have_left = true
     WHERE id = ${MID_SEND};
     UPDATE mail_delivery SET outcome = 'failed', failure_reason = 'interrupted', may_have_left = true
     WHERE id = (SELECT id FROM mail_delivery WHERE outcome = 'delivered' ORDER BY id LIMIT 1) RETURNING id`,
    ["mail_delivery id=$id: failure_reason, may_have_left, outcome"],
  ],
  [
    "a comment edit inside its Undo that kept when it was confirmed",
    // Hum's own CHECK refuses this row, so the copy loses the CHECK first.
    `ALTER TABLE agent_proposal DROP CONSTRAINT agent_proposal_confirm_reached;
     UPDATE agent_proposal SET confirm_reached_at = (
       SELECT (after_value ->> 'confirm_reached_at')::timestamptz FROM audit_entry
       WHERE table_name = 'agent_proposal' AND record_id = agent_proposal.id
         AND after_value ->> 'confirm_reached_at' IS NOT NULL)
     WHERE id = ${PENDING_EDIT} RETURNING id`,
    ["agent_proposal id=$id: confirm_reached_at"],
  ],
  [
    "a saved comment edit that lost when it was confirmed",
    `ALTER TABLE agent_proposal DROP CONSTRAINT agent_proposal_confirm_reached;
     UPDATE agent_proposal SET confirm_reached_at = NULL
     WHERE id = (SELECT id FROM agent_proposal WHERE kind = 'comment_edit'
       AND status = 'confirmed' ORDER BY id LIMIT 1) RETURNING id`,
    ["agent_proposal id=$id: confirm_reached_at"],
  ],
  [
    "this install's own event reader lost",
    `DELETE FROM hum_event_reader WHERE name = '${OWN_READER}' RETURNING name`,
    ["hum_event_reader name=$name: missing after the restore"],
  ],
  [
    "an event reader of the plant that came along",
    `INSERT INTO hum_event_reader (name) VALUES ('${SOURCE_READER}') RETURNING name`,
    ["hum_event_reader name=$name: not this install's own"],
  ],
  [
    "an event reader registered at another time",
    `UPDATE hum_event_reader SET created_at = created_at - interval '1 microsecond'
     WHERE name = '${OWN_READER}' RETURNING name`,
    ["hum_event_reader name=$name: created_at"],
  ],
  [
    "a restored event waiting for this install's reader",
    `INSERT INTO hum_event_read (event_id, reader)
     SELECT id, '${OWN_READER}' FROM hum_event ORDER BY id LIMIT 1 RETURNING event_id`,
    ["hum_event_read: a restored install starts with none"],
  ],
];

describe("an invented plant, exported and restored", () => {
  let dir = "";
  let hooks: Awaited<ReturnType<typeof seedWebhooks>>;
  let machineKeys: string[] = [];
  let automation: Awaited<ReturnType<typeof seedAutomation>>;
  let week: FirstWeek;
  let firstWeek: Awaited<ReturnType<typeof seedFirstWeek>>;
  let briefs: Awaited<ReturnType<typeof seedBriefs>>;
  /** The AI of the plant and of the restored install, for the first week and then for the approvals. */
  let providers: LoopbackProvider[] = [];
  let checkReplay: (pool: pg.Pool) => Promise<void>;
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;
  /** The receiving install's event readers, as they were before the restore. */
  let readers: Readers = new Map();
  /** What an install has one of, as stored by small installs restored exactly. */
  let choices: string[] = [];
  let small: Promise<PromiseSettledResult<string[]>[]> = Promise.resolve([]);

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-proof-"));
    // They restore while the plant is seeded, which costs the suite least.
    small = Promise.allSettled([
      restoreChoices("us", "sealed", join(dir, "sealed.zip")),
      restoreChoices("us", "off", join(dir, "off.zip")),
    ]);
    const model = kilnModel();
    [h, target] = await Promise.all([
      startSyncHarness({ ai: model.ai }),
      restoreDatabase(),
    ]);
    // Each install registers a reader as Hum does. The plant's has read some
    // events, and the rest wait for it.
    const register = (pool: pg.Pool, name: string) =>
      pool.query("SELECT hum_add_event_reader($1)", [name]);
    await register(h.appPool, SOURCE_READER);
    await register(target.app, OWN_READER);
    readers = await readersOf(target.app);
    const { verifyPrograms } = await seedPlant(h);
    const verifyProposals = await seedProposals(h, model);
    const walk = await seedOldWork(h);
    const { verify: verifySix, ask } = await seedSix(h);
    const source = mockProvider();
    const loom = await seedLoom(h, source);
    await loom.verify(h.appPool);
    const evidence = await reportEvidence(h.appPool);
    assert.equal(evidence.length, 26);
    const restored = mockProvider();
    const [plantAi, restoredAi, briefAi, restoredBriefAi] = await Promise.all([
      loopbackProvider(),
      loopbackProvider(),
      loopbackProvider(pickFor),
      loopbackProvider(pickFor),
    ]);
    providers = [plantAi, restoredAi, briefAi, restoredBriefAi];
    // Choosing each import provider checked it once, and nothing checks one again.
    const checked = () =>
      assert.deepEqual(
        [model.checks(), source.checks(), restored.checks()],
        [1, 1, 0],
        "health checks",
      );
    const quiet = () => {
      checked();
      assert.equal(restoredAi.calls(), 0);
      assert.equal(restoredBriefAi.calls(), 0);
      assert.equal(model.requests.length, 1);
      assert.equal(source.sent.length, 1);
      assert.equal(restored.sent.length, 0);
      ask.quiet();
    };
    quiet();
    checkReplay = async (pool) => {
      quiet();
      await loom.replay(pool, PASSWORD, restored.ai);
      quiet();
      await ask.replay(pool, PASSWORD, restored);
      assert.deepEqual(await reportEvidence(pool), evidence);
      assert.equal(source.sent.length, 1);
      assert.equal(model.requests.length, 1);
      checked();
      firstWeek.quiet();
      briefs.quiet();
      assert.equal(restoredAi.calls(), 0);
      assert.equal(restoredBriefAi.calls(), 0);
      await briefs.replay(pool, PASSWORD, restoredBriefAi);
      assert.equal(restoredAi.calls(), 0);
      await firstWeek.replay(pool, PASSWORD, restoredAi);
      assert.deepEqual(await reportEvidence(pool), evidence);
    };
    await verifyPrograms(h.appPool);
    await verifyProposals(h.appPool);
    await verifyOldWork(h.appPool, walk);
    await verifySix(h.appPool);
    briefs = await seedBriefs(h, briefAi);
    await briefs.verify(h.appPool);
    // Export finds earned steps while the original sessions still exist.
    // The seed reads them first, so even the stored done field must match exactly.
    firstWeek = await seedFirstWeek(h, plantAi);
    week = firstWeek.week;
    await firstWeek.verify(h.appPool);
    assert.equal(
      await readEvents(h.appPool, SOURCE_READER, async () => {}, { limit: 5 }),
      5,
    );
    hooks = await seedWebhooks(h);
    automation = await seedAutomation(h);
    const machines = await seedMachines(h);
    machineKeys = machines.keys;
    await hooks.raise();
    server.migrations = migrationFiles();
    const check = await exported(h.pool, h.admin, join(dir, "plant.zip"));
    const client = await target.owner.connect();
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: {
        personId: h.admin,
        passwordHash: await hashPassword(PASSWORD),
      },
    });
    client.release(true);
    await disconnect(target.admin);
    assert.ok(result.ok, JSON.stringify(result));
    await verifyPrograms(target.app);
    await machines.verifyFixedReading(target.app);
    await verifyProposals(target.app);
    await verifyOldWork(target.app, walk);
    await verifySix(target.app);
    await loom.verify(target.app);
    await automation.verify(target.app);
    await firstWeek.verify(target.app);
    await briefs.verify(target.app);
    assert.deepEqual(await reportEvidence(target.app), evidence);
    quiet();
    assert.deepEqual(
      (
        await target.app.query(
          "SELECT person_id,site_id,hidden FROM first_week_list",
        )
      ).rows,
      [{ person_id: h.admin, site_id: week.site_id, hidden: true }],
    );
    await disconnect(target.app);
  });
  after(async () => {
    await small;
    await target?.close();
    await h?.close();
    for (const provider of providers) provider.close();
    await rm(dir, { recursive: true, force: true });
  });

  const matches = async () => {
    try {
      await comparePlant(h.pool, target.app, readers);
    } finally {
      await disconnect(target.app);
    }
  };

  it("matches record by record and byte by byte", matches);

  for (const [name, sql, expected] of FAULTS)
    it(`finds ${name}`, async () => {
      const { ids, problems } = await problemsAfter(
        target,
        h.pool,
        readers,
        sql,
      );
      assert.deepEqual(problems, fill(expected, ids));
    });

  it("still matches after the faults", matches);

  it("repeated worker passes send no old webhooks, run no old rules and duplicate no notices, and new work acts once", () =>
    inCopy(target, async (_, connectionString) => {
      const pool = new pg.Pool({ connectionString });
      try {
        await automation.replay(pool);
        await hooks.quiet(pool);
        await automation.resume(pool);
        await hooks.quiet(pool);
      } finally {
        await pool.end();
      }
    }));

  for (const [name, sql] of LEFT_LIVE)
    it(`the worker passes would notice ${name}`, () =>
      inCopy(target, async (owner, connectionString) => {
        const editor = new pg.Client({ connectionString: owner });
        await editor.connect();
        try {
          await editor.query("SET session_replication_role = replica");
          assert.equal((await editor.query(sql)).rowCount, 1);
        } finally {
          await editor.end();
        }
        const pool = new pg.Pool({ connectionString });
        try {
          await assert.rejects(automation.replay(pool), assert.AssertionError);
        } finally {
          await pool.end();
        }
      }));

  it("replays proposals, imports, approvals and the first week silently, and asks an AI only what a person asks for anew", () =>
    inCopy(target, async (_, connectionString) => {
      const pool = new pg.Pool({ connectionString });
      try {
        await checkReplay(pool);
      } finally {
        await pool.end();
      }
    }));

  it("differs once someone signs in, so the comparison comes first", () =>
    inCopy(target, async (_, connectionString) => {
      const pool = new pg.Pool({ connectionString });
      try {
        assert.deepEqual(await problemsOf(h.pool, pool, readers), []);
        const signed = await services(pool).auth.signIn({
          email: "ada@example.test",
          password: PASSWORD,
          client: "web",
          device_id: randomUUID(),
        });
        assert.ok(signed.ok);
        assert.ok(
          (await problemsOf(h.pool, pool, readers)).includes(
            "auth_session: a restored install starts with none",
          ),
        );
      } finally {
        await pool.end();
      }
    }));

  it("keeps the first Admin's hidden progress and next step after sign-in", async () => {
    await inCopy(target, async (_, connectionString) => {
      const pool = new pg.Pool({ connectionString });
      try {
        const { auth, firstWeek } = services(pool);
        const signed = await auth.signIn({
          email: "ada@example.test",
          password: PASSWORD,
          client: "web",
          device_id: randomUUID(),
        });
        assert.ok(signed.ok);
        const owner = signed.view.person.id;
        assert.equal(owner, h.admin);
        const list = await firstWeek.read(owner);
        assert.ok(list?.hidden);
        assert.equal(list.site_id, week.site_id);
        assert.notEqual(list.install, week.install);
        assert.deepEqual(
          firstWeekProgress(list.steps),
          firstWeekProgress(week.steps),
        );
        assert.deepEqual(await firstWeek.show(owner, week.install), {
          error: "install_changed",
        });
        assert.deepEqual(await firstWeek.show(owner, list.install), {
          saved: true,
        });
        const opened = await firstWeek.read(owner);
        assert.ok(opened && !opened.hidden);
        assert.equal(firstWeekProgress(opened.steps).next, "labels");
      } finally {
        await pool.end();
      }
    });
  });

  it("has a record of every exported type but the ones still to come", async () => {
    const types = Object.keys(EXPORT_RECORDS);
    const missing = new Set(await missingTypes(h.pool));
    const stored = types.filter((type) => !missing.has(type));
    const pending = Object.keys(PENDING_TYPES);
    assert.deepEqual(listProblems(types, stored, pending), []);

    // The same check, told of a plant or an export that isn't this one.
    for (const family of [
      ["work_order_import", "work_order_import_undo"],
      ["import_batch", "import_batch_kept", "import_batch_row"],
      [
        "asset_downtime",
        "equipment_flag",
        "equipment_flag_photo",
        "label_print",
        "meter_decision",
        "meter_reading",
        "pm_cycle_outcome",
        "pm_interval_look",
        "pm_interval_proposal",
        "pm_procedure",
        "stop_observation",
      ],
    ])
      assert.deepEqual(
        listProblems(
          types,
          stored.filter((type) => !family.includes(type)),
          pending,
        ),
        family.map((type) => `${type}: ${UNEXPLAINED}`),
      );
    assert.deepEqual(listProblems([...types, "torque_log"], stored, pending), [
      `torque_log: ${UNEXPLAINED}`,
    ]);
    assert.deepEqual(listProblems(types, stored, ["meter_reading"]), [
      "meter_reading: stored now, so take it off the list",
    ]);
  });

  it("restores an install with US units, and with sealed push or none", async () => {
    const restored = (await small).map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    assert.deepEqual(
      restored.map((stored) => stored.toSorted()),
      ["sealed", "off"].map((push) => [
        `organisation.push_from_server=${push}`,
        "organisation.units=us",
      ]),
    );
    choices = [...new Set(restored.flat())];
  });

  it("stores every value a status, kind or outcome may have but the listed ones", async () => {
    const lists = await allowedLists(h.pool);
    const allowed = statesOf(lists);
    const plant = [...(await storedStates(h.pool, lists)).keys()];
    const stored = [...plant, ...choices];
    const listed = UNSTORED.map(({ state }) => state);
    assert.deepEqual(listProblems(allowed, stored, listed), []);
    // Only the small installs' own restores stand for these.
    assert.deepEqual(listProblems(allowed, plant, listed), [
      `organisation.push_from_server=off: ${UNEXPLAINED}`,
      `organisation.push_from_server=sealed: ${UNEXPLAINED}`,
      `organisation.units=us: ${UNEXPLAINED}`,
    ]);

    for (const lost of [
      "audit_entry.source=automation_rule",
      "audit_entry.source_by_role=Manager",
      "automation_rule.hum_reason=author_gone",
      "automation_rule_draft_decision.decision=edited",
      "webhook_delivery.state=retry",
      "webhook_try.outcome=refused",
      "import_batch_refresh.kind=meter",
      "import_batch_missing.kind=pm",
      "import_batch_refresh.kind=work_order",
      "import_batch_refresh.kind=part",
      "import_batch_missing.kind=part",
      "mail_delivery.failure_reason=interrupted",
      "agent_proposal.closed_as=not_saved",
    ])
      assert.deepEqual(
        listProblems(
          allowed,
          stored.filter((state) => state !== lost),
          listed,
        ),
        [`${lost}: ${UNEXPLAINED}`],
      );
    const wider = lists.map((list) =>
      list.table === "work_order" && list.column === "status"
        ? { ...list, values: [...list.values, "parked"] }
        : list,
    );
    assert.deepEqual(listProblems(statesOf(wider), stored, listed), [
      `work_order.status=parked: ${UNEXPLAINED}`,
    ]);
  });

  it("brings back the readings, comments, moves and requests agents sent, in every state", async () => {
    const lists = await allowedLists(h.pool);
    for (const pool of [h.pool, target.app]) {
      const held = await storedStates(pool, lists);
      assert.deepEqual(
        Object.fromEntries(
          Object.keys(PROGRAM_STATES).map((state) => [state, held.get(state)]),
        ),
        PROGRAM_STATES,
      );
      // Hum wrote each one, and the audit trail has it.
      const { rows } = await pool.query(
        `SELECT p.kind FROM agent_proposal p WHERE NOT EXISTS (SELECT FROM audit_entry e
           WHERE e.table_name = 'agent_proposal' AND e.record_id = p.id AND e.action = 'create')
         OR (p.status <> 'waiting' AND NOT EXISTS (SELECT FROM audit_entry e
           WHERE e.table_name = 'agent_proposal' AND e.record_id = p.id
             AND e.after_value ->> 'status' = p.status))`,
      );
      assert.deepEqual(rows, []);
    }
    await disconnect(target.app);

    // No proposal can act as a role on the list: it may make none of the changes.
    const never = UNSTORED.flatMap(({ state }) => {
      const [column, role] = state.split("=");
      return column === "agent_proposal.acting_role" ? [role] : [];
    });
    assert.deepEqual(never, ["Viewer"]);
    const moves = [
      ...Object.values(workOrderMoveAction),
      ...holdableStatuses.flatMap((from) => holdRule(from)?.action ?? []),
    ];
    for (const kind of agentProposalKinds)
      for (const move of kind === "status_move" ? moves : [undefined])
        for (const action of proposalActions(kind, ["title", "lead_id"], move))
          assert.equal(can("Viewer", action), false, action);
  });

  it("brings back what the foundry imported, and what waits for approval there", async () => {
    const digest = (files: Readonly<Record<string, Buffer>>) =>
      Object.entries(files).map(([path, bytes]) => [
        basename(path),
        createHash("sha256").update(bytes).digest("hex"),
      ]);
    for (const pool of [h.pool, target.app]) {
      const list = async (sql: string) =>
        (await pool.query({ text: sql, values: [FOUNDRY], rowMode: "array" }))
          .rows;
      // The two pins of one name and both identified spares keep their opening stock.
      assert.deepEqual(
        await list(
          `SELECT p.name, b.on_hand::float, c.average_cost::float, c.stock_value::float,
             o.quantity = b.on_hand AND o.unit_cost = c.average_cost AND o.total_value = c.stock_value
           FROM part p JOIN part_bin b ON b.part_id = p.id JOIN site s ON s.id = b.site_id
           JOIN part_site_cost c ON c.part_id = p.id AND c.site_id = s.id
           LEFT JOIN part_opening_balance o ON o.part_id = p.id AND o.part_bin_id = b.id
           WHERE s.name = $1 ORDER BY 2 DESC`,
        ),
        [
          ["SN Clapper pin", 8, 2.5, 20, true],
          ["SN Long guide pin", 6, 3, 18, true],
          ["SN Clapper pin", 3, 4, 12, true],
          ["SN Guide bush", 2, 7, 14, true],
        ],
      );
      // Both receipts belong to the same refresh and point to the original parts.
      assert.deepEqual(
        await list(
          `SELECT p.name, r.before, m.source_id, m.name, m.hidden, omitted.name
           FROM import_batch_refresh r JOIN import_batch_missing m USING (batch_id)
           JOIN site s ON s.id = r.site_id JOIN part p ON p.id = r.record_id
           JOIN part omitted ON omitted.id = m.record_id
           WHERE s.name = $1 AND r.kind = 'part' AND m.kind = 'part'`,
        ),
        [
          [
            "SN Long guide pin",
            { name: "SN Guide pin" },
            "S2",
            "SN Guide bush",
            false,
            "SN Guide bush",
          ],
        ],
      );
      // Everyone imported, their rate, and whether an undo took them away.
      assert.deepEqual(
        await list(
          `SELECT p.name, n.email, n.rate::float, r.rate::float, n.deleted_at IS NOT NULL
           FROM import_person n JOIN site s ON s.id = n.site_id JOIN person p ON p.id = n.id
           LEFT JOIN labour_rate r ON r.person_id = p.id AND r.site_id = s.id
           WHERE s.name = $1 ORDER BY 1`,
        ),
        PEOPLE,
      );
      // The files' bytes, read back from what is stored, by the record they hang on.
      assert.deepEqual(
        await list(
          `SELECT l.name, v.file_name,
             encode(sha256(string_agg(d.data, ''::bytea ORDER BY d.part_index)), 'hex')
           FROM document o JOIN location l ON l.id = o.location_id JOIN site s ON s.id = o.site_id
           JOIN document_version v ON v.document_id = o.id JOIN document_part d ON d.version_id = v.id
           WHERE s.name = $1 AND l.deleted_at IS NULL
           GROUP BY 1, 2 ORDER BY 2`,
        ),
        [...digest(ATTACHED), ...digest(ATTACHED_LATER)]
          .map((file) => ["SN Crane hall", ...file])
          .sort(([, a = ""], [, b = ""]) => (a < b ? -1 : 1)),
      );
      assert.deepEqual(
        await list(
          `SELECT a.state, coalesce(a.end_cause, ''), count(*)::int
           FROM work_order_approval a JOIN site s ON s.id = a.site_id
           WHERE s.name = $1 GROUP BY 1, 2 ORDER BY 1, 2`,
        ),
        APPROVALS,
      );
    }
    await disconnect(target.app);
  });

  it("clears when an edit was confirmed only while its Undo was open", async () => {
    const confirmed = async (pool: pg.Pool) =>
      (
        await pool.query(
          `SELECT kind, status, pending, count(*)::int AS records FROM agent_proposal
           WHERE confirm_reached_at IS NOT NULL GROUP BY 1, 2, 3 ORDER BY 2, 1`,
        )
      ).rows;
    const edit = { kind: "comment_edit", records: 1 };
    const saved = { ...edit, status: "confirmed", pending: null, records: 2 };
    const withdrawal = {
      kind: "comment_withdraw",
      status: "confirmed",
      pending: null,
      records: 1,
    };
    assert.deepEqual(await confirmed(h.pool), [
      saved,
      withdrawal,
      { ...edit, status: "waiting", pending: "confirm" },
    ]);
    assert.deepEqual(await confirmed(target.app), [saved, withdrawal]);
    await disconnect(target.app);
  });

  it("keeps only this install's event readers, and gives them only new events", async () => {
    // Nothing in the package names the plant's reader.
    for (const [path, bytes] of await readArchive(join(dir, "plant.zip"))) {
      assert.doesNotMatch(path, /event_read/);
      assert.doesNotMatch(path, /webhook_(secret|command|event)/);
      for (const value of [
        ...hooks.hidden,
        ...machineKeys,
        ...automation.hidden,
        ...firstWeek.hidden,
        ...briefs.hidden,
      ])
        assert.ok(!Buffer.from(bytes).includes(value), path);
      assert.ok(!Buffer.from(bytes).includes(SOURCE_READER), path);
    }
    const { rows: kept } = await h.pool.query(
      `SELECT count(read_at) FILTER (WHERE kind <> 'approval_upgrade_summary')::int AS read,
         count(read_at) FILTER (WHERE kind = 'approval_upgrade_summary')::int AS never_its,
         count(*) > 6 AS more
       FROM hum_event_read JOIN hum_event ON id = event_id WHERE reader = $1`,
      [SOURCE_READER],
    );
    // Hum marks the approvals summary read for every reader but its own sender.
    assert.deepEqual(kept, [{ read: 5, never_its: 1, more: true }]);
    assert.deepEqual([...readers.keys()].sort(), [
      "name=automation_rules",
      `name=${OWN_READER}`,
    ]);
    await inCopy(target, async (_owner, connectionString) => {
      const copy = new pg.Pool({ connectionString });
      try {
        assert.deepEqual(await readersOf(copy), readers);
        const { rows: events } = await copy.query(
          "SELECT count(*) > 0 AS restored FROM hum_event",
        );
        assert.deepEqual(events, [{ restored: true }]);
        const seen: string[] = [];
        const read = () =>
          readEvents(copy, OWN_READER, async (_, event) => {
            seen.push(event.record_id);
          });
        assert.deepEqual([await read(), await read()], [0, 0]);
        const { rows: sites } = await copy.query(
          "SELECT id FROM site WHERE name = 'PG Tile Kiln'",
        );
        const { id } = await withActor(copy, h.admin, (tx) =>
          createRecord(tx, "location", {
            site_id: sites[0]?.id,
            name: "PG New bay",
          }),
        );
        assert.deepEqual([await read(), await read()], [1, 0]);
        assert.deepEqual(seen, [id]);
      } finally {
        await copy.end();
      }
    });
  });

  it("opens the approved procedure a PM work order carries", () =>
    inCopy(target, async (_owner, connectionString) => {
      const copy = new pg.Pool({ connectionString });
      try {
        await assertCarriedSafety(h.pool, copy, {
          id: h.admin,
          password: PASSWORD,
        });
      } finally {
        await copy.end();
      }
    }));

  it("refuses the plant's package once that procedure is damaged", async () => {
    const { file, ...refusals } = await carriedSafetyRefusals(
      h.pool,
      await readArchive(join(dir, "plant.zip")),
      () => mkdtemp(join(dir, "case-")),
    );
    const damaged = (problem: string) => ({
      kind: "damaged",
      files: [{ path: file, problem }],
    });
    assert.deepEqual(refusals, {
      unchanged: "accepted",
      "bytes missing": damaged("missing"),
      "bytes altered": damaged("changed"),
      "record missing": { kind: "invalid" },
      "copy of another original": { kind: "invalid" },
    });
  });

  it("can't store a requested work order", () =>
    inCopy(target, async (_owner, connectionString) => {
      const copy = new pg.Pool({ connectionString });
      const refusal = (write: (tx: ActorTx) => Promise<unknown>) =>
        withActor(copy, h.admin, write).then(
          () => "stored",
          (err: Error) => err.message,
        );
      try {
        const { rows } = await copy.query<Record<string, string>>(
          `SELECT DISTINCT ON (status) status, id, site_id, asset_id, location_id
           FROM work_order WHERE deleted_at IS NULL AND undone_at IS NULL ORDER BY status, asset_id,id`,
        );
        const hidden = await copy.query<{ id: string }>(
          "SELECT id FROM work_order WHERE undone_at IS NOT NULL AND deleted_at IS NULL AND status='cancelled'",
        );
        assert.equal(hidden.rows.length, 1);
        for (const { id } of hidden.rows)
          assert.equal(
            await refusal((tx) =>
              updateRecord(tx, "work_order", id, { status: "requested" }),
            ),
            "work_order_kept",
          );
        const refused: Record<string, string> = {};
        for (const { status = "", id = "" } of rows)
          refused[status] = await refusal((tx) =>
            updateRecord(tx, "work_order", id, { status: "requested" }),
          );
        for (const unplanned of [false, true])
          refused[unplanned ? "new, on the spot" : "new"] = await refusal(
            (tx) =>
              createRecord(tx, "work_order", {
                site_id: rows[0]?.site_id,
                asset_id: rows[0]?.asset_id,
                location_id: rows[0]?.location_id,
                title: "Asked for",
                work_type: "breakdown",
                status: "requested",
                unplanned,
              }),
          );
        assert.deepEqual(refused, {
          approved: "work_order_move_invalid",
          cancelled: "work_order_locked",
          closed: "work_order_locked",
          complete: "work_order_move_invalid",
          in_progress: "work_order_move_invalid",
          on_hold: "work_order_move_invalid",
          planned: "work_order_move_invalid",
          scheduled: "work_order_move_invalid",
          new: "work_order_start_status",
          "new, on the spot": "work_order_start_status",
        });
      } finally {
        await copy.end();
      }
    }));

  it("offers no Undo of an import made before the export", async () => {
    const { rows } = await h.pool.query<{ id: string; site_id: string }>(
      "SELECT id, site_id FROM import_batch ORDER BY created_at",
    );
    const plans = async (pool: pg.Pool) => {
      const { imports } = services(pool);
      const found = [];
      for (const { id, site_id } of rows)
        found.push(await imports.undoPlan(site_id, id));
      return found;
    };
    const before = await plans(h.appPool);
    const restored = await plans(target.app);
    await disconnect(target.app);
    // Only the newest one still in Hum can be undone. In order: two single
    // files, one of them undone, a file and its refresh, then a set that was
    // undone, a set and its refresh. Then the foundry's: stock, parts, two of
    // people, places and their refresh, one undone, then spares and their refresh.
    // Then the kiln, the rope walk and the frit works.
    const states = before.map((plan) => plan?.state);
    assert.deepEqual(states, [
      "later",
      "undone",
      "later",
      "later",
      "undone",
      "later",
      "ready",
      "later",
      "later",
      "later",
      "undone",
      "later",
      "later",
      "undone",
      "later",
      "ready",
      "ready",
      ...WALK_UNDO,
      "later",
      "later",
      "later",
      "ready",
      "ready", // Loom shed
    ]);
    assert.deepEqual(
      restored.map((plan) => [
        plan?.state,
        plan?.state === "unavailable" && plan.before_restore,
      ]),
      states.map((state) =>
        state === "undone" ? [state, false] : ["unavailable", true],
      ),
    );
  });
});
