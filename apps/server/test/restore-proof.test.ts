import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  migrationFiles,
  updateRecord,
  withActor,
} from "@hum/db";
import pg from "pg";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, readArchive, server } from "./restore-fixture.ts";
import {
  assertCarriedSafety,
  carriedSafetyRefusals,
} from "./restore-proof/carried.ts";
import { restoreChoices } from "./restore-proof/choices.ts";
import { comparePlant } from "./restore-proof/compare.ts";
import {
  disconnect,
  fill,
  inCopy,
  problemsAfter,
} from "./restore-proof/faults.ts";
import { seedPlant } from "./restore-proof/plant.ts";
import {
  allowedLists,
  listProblems,
  missingTypes,
  statesOf,
  storedStates,
} from "./restore-proof/states.ts";
import { PENDING_TYPES, UNSTORED } from "./restore-proof/unstored.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

const PASSWORD = "Glintmill red pin 2026!";
const UNEXPLAINED = "the plant stores none, and no list says why";

/** Flips one bit of a file part, and its checksum with it. */
const flip = (from: string) => `
  UPDATE ${from}_part SET data = set_byte(data, 0, get_byte(data, 0) # 1),
    sha256 = encode(sha256(set_byte(data, 0, get_byte(data, 0) # 1)), 'hex')`;

/** The notices seed's invite, still being sent when the plant was exported. */
const MID_SEND = `(SELECT id FROM mail_delivery
  WHERE event = 'invite' AND recipient_address = 'nt.hal.viewer@example.test')`;

// `$id` is the record a fault changed; every line the comparison may say is listed.
const FAULTS: [name: string, sql: string, problems: string[]][] = [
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
];

describe("an invented plant, exported and restored", () => {
  let dir = "";
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;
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
    [h, target] = await Promise.all([startSyncHarness(), restoreDatabase()]);
    await seedPlant(h);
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
  });
  after(async () => {
    await small;
    await target?.close();
    await h?.close();
    await rm(dir, { recursive: true, force: true });
  });

  const matches = async () => {
    try {
      await comparePlant(h.pool, target.app);
    } finally {
      await disconnect(target.app);
    }
  };

  it("matches record by record and byte by byte", matches);

  for (const [name, sql, expected] of FAULTS)
    it(`finds ${name}`, async () => {
      const { ids, problems } = await problemsAfter(target, h.pool, sql);
      assert.deepEqual(problems, fill(expected, ids));
    });

  it("still matches after the faults", matches);

  it("has a record of every exported type but the ones still to come", async () => {
    const types = Object.keys(EXPORT_RECORDS);
    const missing = new Set(await missingTypes(h.pool));
    const stored = types.filter((type) => !missing.has(type));
    const pending = Object.keys(PENDING_TYPES);
    assert.deepEqual(listProblems(types, stored, pending), []);

    // The same check, told of a plant or an export that isn't this one.
    for (const family of [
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

    const lost = "mail_delivery.failure_reason=interrupted";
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
           FROM work_order ORDER BY status, asset_id`,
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
        found.push((await imports.undoPlan(site_id, id))?.state);
      return found;
    };
    const before = await plans(h.appPool);
    const restored = await plans(target.app);
    await disconnect(target.app);
    assert.deepEqual(before, ["later", "undone", "later", "ready"]);
    assert.deepEqual(restored, ["restored", "undone", "restored", "restored"]);
  });
});
