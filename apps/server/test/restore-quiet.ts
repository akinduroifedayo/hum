import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { LINK_TOKEN_BYTES, linkTokenFromBytes } from "@hum/session";
import type { Pool } from "pg";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { createAgentsService } from "../src/agents.ts";
import type { AiGateway } from "../src/ai.ts";
import { sumUpUpgrade } from "../src/approval-summary.ts";
import { createAuditService } from "../src/audit.ts";
import { createAuthService, hashToken, sweepGuests } from "../src/auth.ts";
import { createBacklogService } from "../src/backlog.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import { sweepDueWork } from "../src/due-work.ts";
import { createFullExports } from "../src/full-exports.ts";
import { pruneKeyCalls } from "../src/key-requests.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMediaService } from "../src/media.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPeopleService } from "../src/people.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { sweepIntervalProposals } from "../src/pm-interval-look.ts";
import { sweepPmSummaries } from "../src/pm-summary.ts";
import { runPmSweep } from "../src/pms.ts";
import { createPushService } from "../src/push.ts";
import { createReportExports } from "../src/report-exports.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { createReportSummariser } from "../src/report-summary.ts";
import { requestTokenOf } from "../src/requests.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { createSyncService } from "../src/sync.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";

const invitation = linkTokenFromBytes(randomBytes(LINK_TOKEN_BYTES));
const key = randomUUID();
const agent = randomUUID();
// Synthetic source only. Plant pending work without actually scheduling sends.
export async function seedQuiet(
  pool: Pool,
  admin: string,
  site: string,
  local: string,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN; SET LOCAL session_replication_role=replica");
    await db.query("UPDATE location SET name=$1, sync_seq=9007199254740994", [
      "A fitting'); SELECT 1; --",
    ]);
    await db.query(
      "ALTER TABLE audit_entry ALTER COLUMN id RESTART WITH 9007199254740993; UPDATE audit_entry SET id=DEFAULT WHERE id=(SELECT max(id) FROM audit_entry)",
    );
    const org = (await db.query("SELECT id FROM organisation")).rows[0].id;
    await db.query(
      `WITH login AS (
      INSERT INTO auth_session(organisation_id,person_id,device_id,client,token_hash)
      VALUES ($1,$2,'synthetic','phone',repeat('1',64)) RETURNING id)
      INSERT INTO push_device(organisation_id,person_id,auth_session_id,platform,token)
      SELECT $1,$2,id,'ios','synthetic-device-token' FROM login`,
      [org, admin],
    );
    await db.query(
      "UPDATE login SET link_kind='reset',link_hash=repeat('f',64),link_expires_at=now()+interval '1 day' WHERE person_id=$1",
      [admin],
    );
    await db.query(
      "UPDATE login SET password_hash=NULL,link_kind='invite',link_hash=$1,link_expires_at=now()+interval '1 day' WHERE person_id=$2",
      [hashToken(invitation), local],
    );
    await db.query(
      "INSERT INTO person(id,organisation_id,name) VALUES($1,$2,'Gauge')",
      [agent, org],
    );
    await db.query("INSERT INTO agent(id,organisation_id) VALUES($1,$2)", [
      agent,
      org,
    ]);
    await db.query(
      "INSERT INTO agent_key(organisation_id,agent_id,key_hash,last_four) VALUES($1,$2,$3,'A2BC')",
      [org, agent, hashToken(key)],
    );
    await db.query(
      "INSERT INTO site_ai_setting(site_id,mode,slot_mode,profile_id,profile_label,secret,secret_last4) VALUES($1,'own_key','own_key','meter','Meter','example','A8K7')",
      [site],
    );
    await db.query(
      "INSERT INTO site_mail_setting(site_id,host,port,security,username,password_ciphertext,password_generation,from_name,from_address) VALUES($1,'mail.example.test',587,'starttls','mill','example',1,'Mill','mill@example.test')",
      [site],
    );
    await db.query(
      "INSERT INTO mail_delivery(id,site_id,event,recipient_address) VALUES(gen_random_uuid(),$1,'invite','mill@example.test')",
      [site],
    );
    // One the mail server had not answered yet.
    await db.query(
      `INSERT INTO mail_delivery(id,site_id,event,recipient_address,outcome,attempt_count,last_attempt_at)
       VALUES(gen_random_uuid(),$1,'invite','furnace@example.test','sent',1,now())`,
      [site],
    );
    await db.query(
      `INSERT INTO audit_export(site_id,person_id,filter,with_emails,entry_count,state,finished_at,expires_at)
       VALUES ($1,$2,'{}',false,0,'preparing',null,null),
              ($1,$2,'{}',false,1,'failed','2025-01-01',null),
              ($1,$2,'{}',false,2,'ready','2025-01-02','2100-01-01'),
              ($1,$2,'{}',false,3,'ready','2025-01-03','2025-01-10')`,
      [site, admin],
    );
    await db.query(
      "INSERT INTO hum_event(organisation_id,site_id,kind,record_table,record_id,actor,source) VALUES($1,$2,'agent_key_changed','agent',$3,$4,'person')",
      [org, site, agent, admin],
    );
    await db.query(
      `WITH r AS (INSERT INTO report(site_id,person_id,name,definition) VALUES($1,$2,'Daily','{}') RETURNING id)
 INSERT INTO report_schedule(site_id,report_id,sender_id,cadence,run_time,recipient_ids,ai_summary,next_run_at) SELECT $1,id,$2,'{}','08:00',ARRAY[$2::uuid],true,now() FROM r`,
      [site, admin],
    );
    await db.query(`INSERT INTO request(id,site_id,location_id,description,state,token_hash,device_hash,ip_hash)
 SELECT gen_random_uuid(),site_id,id,'Check pump','sent',repeat('a',64),repeat('b',64),repeat('c',64) FROM location`);
    await db.query(
      `INSERT INTO agent_proposal(site_id,agent_id,agent_key_id,acting_role,acting_company,kind,proposed,reason,sources,status,pending,decided_by,decided_at,decision_reason,undo_until)
      SELECT $1,agent_id,id,'Planner',false,'create','{}','Pump inspection','[]','waiting','reject',$2,now(),'Already done',now()+interval '10 seconds' FROM agent_key`,
      [site, admin],
    );
    await db.query(
      `INSERT INTO time_sheet_export(site_id,person_id,press_id,period_from,period_to,decision,state,with_no_rate)
      VALUES($1,$2,gen_random_uuid(),current_date,current_date,'accepted','counting',false)`,
      [site, admin],
    );
    await db.query(
      `WITH runs AS (INSERT INTO report_run(site_id,person_id,name,definition,charts_total,state)
      VALUES($1,$2,'Day','{}',1,'running') RETURNING id)
      INSERT INTO report_export(site_id,person_id,run_id,format,handoff,charts,record_count,state)
      SELECT $1,$2,id,'pdf','download',ARRAY[gen_random_uuid()],0,'preparing' FROM runs`,
      [site, admin],
    );
    await db.query(`INSERT INTO closeout_draft(id,site_id,state,source_media_id,source_digest,language,updated_at)
      SELECT work_order_id, site_id,'drafting',id,digest,'en',now()-interval '1 day' FROM media WHERE kind='recording'`);
    await db.query(
      `INSERT INTO sync_change(change_id,site_id,device_id,person_id,table_name,record_id,outcome,response,payload,created_by)
       SELECT k,site_id,'tablet',$1,'work_order',id,'late','{}','{}',$1 FROM work_order CROSS JOIN unnest(ARRAY['late','choice']) AS k`,
      [admin],
    );
    await db.query(
      `INSERT INTO sync_conflict(site_id,table_name,record_id,client_person_id,client_device_id,change_id,status,route,resolution,resolved_value,resolved_by,resolved_at,resolved_change_id,undo_until,late_reason,late_at)
      SELECT site_id,'work_order',id,$1,'tablet','late','resolved','review_queue','accepted','{}',$1,now(),'choice',now()+interval '10 seconds','closed',now() FROM work_order`,
      [admin],
    );
    await db.query("COMMIT");
  } finally {
    db.release(true);
  }
  assert.equal(
    (
      await createPeopleService({
        pool,
        auth: createAuthService({ pool }),
      }).linkInfo(invitation)
    ).state,
    "ok",
  );
}
export async function assertQuiet(pool: Pool, realGateway?: AiGateway) {
  const people = createPeopleService({
    pool,
    auth: createAuthService({ pool }),
  });
  assert.equal((await people.linkInfo(invitation)).state, "used_or_unknown");
  assert.equal(await createAgentsService({ pool }).authenticate(key), null);
  const r = (await pool.query("SELECT * FROM request")).rows[0];
  assert.equal(r.token_hash, hashToken(await requestTokenOf(pool, r.id)));
  assert.notEqual(r.device_hash, "b".repeat(64));
  assert.notEqual(r.ip_hash, "c".repeat(64));
  for (const sql of [
    "SELECT FROM agent WHERE read_only_at IS NULL",
    "SELECT FROM agent_key WHERE revoked_at IS NULL",
    realGateway
      ? "SELECT FROM site_ai_setting WHERE mode IN ('own_key','own_agent')"
      : "SELECT FROM site_ai_setting WHERE mode<>'off'",
    "SELECT FROM site_mail_setting WHERE deleted_at IS NULL",
    "SELECT FROM audit_export WHERE state='preparing' OR expires_at>now()",
    "SELECT FROM mail_delivery WHERE attempt_count=0 AND outcome IS DISTINCT FROM 'not_sent'",
    "SELECT FROM mail_delivery WHERE attempt_count>0 AND (outcome,failure_reason,may_have_left) IS DISTINCT FROM ('failed'::text,'interrupted'::text,true)",
    "SELECT FROM report_schedule WHERE next_run_at IS NOT NULL",
    "SELECT FROM hum_event WHERE dispatched_at IS NULL",
    "SELECT FROM login WHERE link_kind IS NOT NULL OR link_hash IS NOT NULL",
    "SELECT FROM agent_proposal WHERE pending IS NOT NULL OR undo_until IS NOT NULL",
    "SELECT FROM sync_conflict WHERE status<>'open' OR undo_until IS NOT NULL",
    "SELECT FROM closeout_draft WHERE state<>'failed'",
    "SELECT FROM time_sheet_export WHERE state<>'failed'",
    "SELECT FROM report_run WHERE state<>'cancelled'",
    "SELECT FROM report_export WHERE state<>'cancelled'",
    // What happens after the restore waits for its readers as usual.
    `SELECT FROM hum_event_read r JOIN hum_event e ON e.id=r.event_id
       WHERE e.created_at <= (SELECT max(restored_at) FROM restore_completion)`,
    "SELECT FROM api_request",
    "SELECT FROM push_device",
    "SELECT FROM site_ai_setting WHERE secret IS NOT NULL OR secret_last4 IS NOT NULL",
    "SELECT FROM site_mail_setting WHERE password_ciphertext IS NOT NULL",
  ])
    assert.equal((await pool.query(sql)).rowCount, 0, sql);
  assert.deepEqual(
    (
      await pool.query(`SELECT entry_count,state FROM audit_export
    WHERE (entry_count=0 AND expires_at<=now())
       OR (entry_count=1 AND finished_at='2025-01-01' AND expires_at IS NULL)
       OR (entry_count=2 AND finished_at='2025-01-02' AND expires_at<=now())
       OR (entry_count=3 AND finished_at='2025-01-03' AND expires_at='2025-01-10')
    ORDER BY entry_count`)
    ).rows,
    ["ready", "failed", "ready", "ready"].map((state, entry_count) => ({
      state,
      entry_count,
    })),
  );
  let attempted = 0;
  const never = async (): Promise<never> => {
    attempted++;
    throw new Error("unexpected send");
  };
  const now = new Date();
  await pruneKeyCalls(pool);
  const gateway = realGateway ?? { ready: async () => true, send: never };
  await createAuditService({ pool }).expireFiles();
  await createTimeSheetExports({ pool }).sweep();
  await createFullExports({ pool }).sweep();
  await createReportRuns({
    pool,
    backlog: createBacklogService({ pool, gateway }),
    pmCompliance: createPmComplianceService({ pool }),
  }).sweep();
  await createReportExports({ pool, fonts: never }).sweep();
  await createSyncService({ pool }).finalizeDue();
  await createAgentProposalsService({ pool }).finalizeDue();
  await createMediaService({ pool }).sweep();
  await createCloseOutDrafts({ pool, gateway }).sweep();
  await sweepGuests(pool);
  await runPmSweep(pool, now);
  await sweepDueWork(pool, now);
  await sweepStockAlerts(pool);
  await sweepPmSummaries(pool, now);
  assert.equal(await sumUpUpgrade(pool), 0);
  await sweepIntervalProposals(pool, gateway, now);
  await createReportSchedules({
    pool,
    live: never,
    mail: null,
    summarise: createReportSummariser(gateway),
  }).sweep();
  assert.deepEqual(await dispatchEvents(pool), []);
  await createMailDispatcher({
    pool,
    secretKey: randomBytes(32),
    maySend: async () => true,
    send: never,
  }).dispatch();
  await createPushService({
    pool,
    notifications: createNotificationsService({ pool }),
    relay: { send: never },
  }).dispatchReady();
  assert.equal((await pool.query("SELECT FROM notification")).rowCount, 0);
  assert.equal(attempted, 0);
}
