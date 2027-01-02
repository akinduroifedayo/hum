import type { PoolClient } from "pg";
import { lockedUntil } from "./auth.ts";
import { intervalCandidates } from "./pm-interval-look.ts";
import { ident, insist, LoadRefusal } from "./restore-stage.ts";

export async function validateLoaded(
  c: PoolClient,
  org: string,
  admin: string,
) {
  insist(
    (
      await c.query(
        `SELECT 1 FROM organisation o WHERE id=$1 AND deleted_at IS NULL
    AND (SELECT count(*) FROM organisation)=1 AND EXISTS(SELECT FROM site WHERE deleted_at IS NULL)
    AND NOT EXISTS(SELECT FROM site s WHERE s.organisation_id<>o.id OR NOT hum_is_time_zone(s.time_zone))
    AND NOT EXISTS(SELECT FROM person WHERE organisation_id<>o.id)
    AND NOT EXISTS(SELECT FROM approval_rule r
      LEFT JOIN location l ON l.id=r.location_id LEFT JOIN asset a ON a.id=r.asset_id
      WHERE l.site_id<>r.site_id OR a.site_id<>r.site_id)
    AND NOT EXISTS(SELECT FROM login WHERE organisation_id<>o.id)`,
        [org],
      )
    ).rowCount,
  );
  insist(
    (
      await c.query(
        `SELECT 1 FROM login l JOIN person p ON p.id=l.person_id
    WHERE p.id=$1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL AND p.company_role='Admin'
    AND l.deleted_at IS NULL AND l.kind='staff' AND NOT EXISTS(SELECT FROM agent WHERE id=p.id)
    AND NOT EXISTS(SELECT FROM site_guest WHERE person_id=p.id)`,
        [admin],
      )
    ).rowCount === 1,
    "admin_not_eligible",
  );
  for (const table of ["location", "asset"]) {
    // Walking from the roots also excludes cycles in removed subtrees.
    insist(
      (
        await c.query(`WITH RECURSIVE tree AS (
      SELECT id,site_id FROM ${ident(table)} WHERE parent_id IS NULL
      UNION ALL SELECT t.id,t.site_id FROM ${ident(table)} t JOIN tree p ON p.id=t.parent_id AND p.site_id=t.site_id)
      SELECT 1 WHERE (SELECT count(*) FROM tree)=(SELECT count(*) FROM ${ident(table)})`)
      ).rowCount,
    );
  }
  insist(
    !(
      await c.query(`SELECT FROM login l JOIN person p ON p.id=l.person_id
      WHERE hum_is_agent(p.id::text) OR (l.kind='guest' AND (p.company_role IS NOT NULL OR NOT EXISTS
         (SELECT FROM site_guest g WHERE g.person_id=p.id)))
    UNION ALL SELECT FROM site_guest g WHERE NOT hum_is_guest(g.person_id::text)
    UNION ALL SELECT FROM site_member m WHERE m.deleted_at IS NULL AND hum_is_guest(m.person_id)
    UNION ALL SELECT FROM site_crew c JOIN site_shift s ON s.id=c.shift_id WHERE s.site_id<>c.site_id
    UNION ALL SELECT FROM site_crew c WHERE NOT (c.member_ids @> c.lead_ids)
    UNION ALL SELECT FROM report_export e JOIN report_run r ON r.id=e.run_id
      WHERE e.site_id<>r.site_id OR e.person_id<>r.person_id
    UNION ALL SELECT FROM report_schedule s JOIN report r ON r.id=s.report_id
      WHERE s.paused IS NULL AND s.deleted_at IS NULL AND s.sender_id<>r.person_id
    UNION ALL SELECT FROM report_snapshot s JOIN report_run r ON r.id=s.run_id
      WHERE NOT r.published OR (s.site_id,s.person_id,s.report_id) IS DISTINCT FROM (r.site_id,r.person_id,r.report_id)
    UNION ALL SELECT FROM agent a WHERE NOT EXISTS(SELECT FROM person WHERE id=a.id AND organisation_id=a.organisation_id)
      OR (a.acts_for_id IS NOT NULL AND NOT EXISTS(SELECT FROM login WHERE person_id=a.acts_for_id AND kind='staff'))
    UNION ALL SELECT FROM agent_key k JOIN agent a ON a.id=k.agent_id WHERE a.organisation_id<>k.organisation_id
    UNION ALL SELECT FROM agent_proposal p JOIN agent_key k ON k.id=p.agent_key_id WHERE p.agent_id<>k.agent_id
    UNION ALL SELECT FROM agent_proposal p JOIN work_order w ON w.id=p.work_order_id WHERE w.site_id<>p.site_id
    UNION ALL SELECT FROM agent_proposal p JOIN meter m ON m.id=p.meter_id
      WHERE (m.site_id,m.asset_id) IS DISTINCT FROM (p.site_id,p.asset_id)
    UNION ALL SELECT FROM agent_proposal p JOIN comment c ON c.id=p.comment_id
      WHERE (c.work_order_id,c.created_by) IS DISTINCT FROM (p.work_order_id,p.agent_id::text)
    UNION ALL SELECT FROM agent_proposal p JOIN request r ON r.id=p.request_id WHERE r.site_id<>p.site_id
      -- A confirm sends the request as the program, with the proposal's ID. A triage may name anyone's.
      OR (p.kind='request_create' AND (r.id,r.created_by) IS DISTINCT FROM (p.id,p.agent_id::text))
    UNION ALL SELECT FROM comment c JOIN agent a ON a.id::text=c.created_by WHERE c.work_order_id IS NULL
    UNION ALL SELECT FROM webhook w JOIN site s ON s.id=w.site_id JOIN agent a ON a.id=w.account_id
      WHERE a.organisation_id<>s.organisation_id OR a.acts_for_id IS NOT NULL
        OR (a.kind='webhook' AND EXISTS(SELECT FROM webhook o WHERE o.account_id=w.account_id AND o.id<>w.id))
    UNION ALL SELECT FROM machine_feed f JOIN site s ON s.id=f.site_id JOIN agent a ON a.id=f.sender_id
      WHERE a.organisation_id<>s.organisation_id OR a.kind<>'integration'
    UNION ALL SELECT FROM agent a WHERE a.kind='webhook' AND (EXISTS(SELECT FROM agent_key WHERE agent_id=a.id)
      OR EXISTS(SELECT FROM agent_grant WHERE agent_id=a.id))
    UNION ALL SELECT FROM work_order_approval a JOIN work_order w ON w.id=a.work_order_id JOIN approval_rule r ON r.id=a.rule_id
      WHERE w.site_id<>a.site_id OR r.site_id<>a.site_id
    UNION ALL SELECT FROM work_order_approval a LEFT JOIN work_order_approval_decision d ON d.approval_id=a.id
      WHERE CASE WHEN d.id IS NULL THEN a.state IN ('approved','rejected')
        ELSE (a.state<>d.decision AND NOT (a.state='ended' AND d.decision='rejected'))
          OR (d.site_id,d.work_order_id,d.rule_id)<>(a.site_id,a.work_order_id,a.rule_id) END
    UNION ALL SELECT FROM work_order_approval a JOIN work_order_event e ON e.id=a.started_event_id
      WHERE e.work_order_id<>a.work_order_id OR e.to_status IS DISTINCT FROM 'in_progress'
    UNION ALL SELECT FROM work_order_approval a JOIN work_order_approval b ON b.id=a.resubmitted_from
      -- Asked later than the one it follows, so no chain can loop. A rejected one may since have ended.
      WHERE b.work_order_id<>a.work_order_id OR b.asked_order>=a.asked_order
        OR NOT EXISTS(SELECT FROM work_order_approval_decision d WHERE d.approval_id=b.id AND d.decision='rejected')
    UNION ALL SELECT FROM media m JOIN work_order w ON w.id=m.work_order_id WHERE m.site_id<>w.site_id
    UNION ALL SELECT FROM media m JOIN request r ON r.id=m.request_id WHERE m.site_id<>r.site_id
    UNION ALL SELECT FROM document_version v JOIN document d ON d.id=v.document_id
      WHERE d.site_id IS DISTINCT FROM v.site_id OR d.organisation_id<>v.organisation_id
    UNION ALL SELECT FROM request r JOIN location l ON l.id=r.location_id WHERE l.site_id<>r.site_id
    UNION ALL SELECT FROM request r JOIN asset a ON a.id=r.asset_id WHERE a.site_id<>r.site_id
    UNION ALL SELECT FROM pm p JOIN asset a ON a.id=p.asset_id WHERE a.site_id<>p.site_id
    UNION ALL SELECT FROM asset a JOIN location l ON l.id=a.location_id WHERE l.site_id<>a.site_id
    UNION ALL SELECT FROM work_order w JOIN location l ON l.id=w.location_id WHERE l.site_id<>w.site_id
    UNION ALL SELECT FROM work_order w JOIN asset a ON a.id=w.asset_id WHERE a.site_id<>w.site_id
    LIMIT 1`)
    ).rowCount,
  );
  const brokenCopy = await c.query(`SELECT FROM document_version v
      JOIN document d ON d.id=v.document_id
      JOIN document_version original ON original.id=v.copied_from_id
      JOIN document src ON src.id=original.document_id
      LEFT JOIN work_order w ON w.id=d.work_order_id
      LEFT JOIN pm p ON p.id=w.pm_id
      WHERE p.id IS NULL OR p.site_id<>w.site_id OR w.site_id IS DISTINCT FROM d.site_id
        OR (src.site_id,src.organisation_id,src.safety) IS DISTINCT FROM (d.site_id,d.organisation_id,d.safety)
        -- A later unlink leaves both the historical link and the issued copy.
        OR (src.pm_id IS DISTINCT FROM p.id AND NOT EXISTS (
          SELECT FROM pm_procedure link WHERE link.pm_id=p.id AND link.document_id=src.id AND link.site_id=p.site_id))
        OR (src.safety AND original.approved_at IS NULL)
        OR (v.approved_at,v.approved_by,v.approved_by_name,v.approved_role) IS DISTINCT FROM
           (original.approved_at,original.approved_by,original.approved_by_name,original.approved_role)
      LIMIT 1`);
  if (brokenCopy.rowCount) throw new LoadRefusal({ kind: "invalid" });
}

// These are restore-time substitutions, not new user edits. Preserve stamps,
// history and sync versions, and leave all internal FK triggers in place.
export async function settle(
  c: PoolClient,
  person: string,
  passwordHash: string,
) {
  const tables = [
    "login",
    "agent",
    "agent_key",
    "fixed_reading_approval",
    "hum_event",
    "mail_delivery",
    "audit_export",
    "report_export",
    "time_sheet_export",
    "report_run",
    "report_schedule",
    "closeout_draft",
    "agent_proposal",
    "sync_conflict",
    "pm_interval_look",
  ];
  const toggle = (mode: "ENABLE" | "DISABLE") =>
    tables
      .map((t) => `ALTER TABLE ${ident(t)} ${mode} TRIGGER USER;`)
      .join("\n");
  await c.query(toggle("DISABLE"));
  await c.query(
    `UPDATE login l SET failures_cleared_at=clock_timestamp(),failures_cleared_reason='new_password'
    WHERE person_id=$1 AND deleted_at IS NULL
      AND ${lockedUntil("l.organisation_id", "l.email", "l.failures_cleared_at")} IS NOT NULL`,
    [person],
  );
  await c.query(
    "UPDATE login SET password_hash=$2 WHERE person_id=$1 AND deleted_at IS NULL",
    [person, passwordHash],
  );
  // One without a live key can't act, so it stays as it was.
  await c.query(
    `UPDATE agent a SET read_only_at=now(), read_only_by=$1 WHERE read_only_at IS NULL
      AND EXISTS (SELECT FROM agent_key k
        WHERE k.agent_id=a.id AND k.revoked_at IS NULL AND k.deleted_at IS NULL)`,
    [person],
  );
  await c.query(
    "UPDATE agent_key SET revoked_at=now(),revoked_by=$1 WHERE revoked_at IS NULL",
    [person],
  );
  await c.query(
    "UPDATE fixed_reading_approval SET revoked_at=now(),revoked_by=$1 WHERE revoked_at IS NULL",
    [person],
  );
  await c.query(`
    UPDATE hum_event SET dispatched_at=now() WHERE dispatched_at IS NULL;
    UPDATE mail_delivery SET outcome='not_sent' WHERE outcome IS NULL;
    -- 'sent' is a send that had no answer yet, as the dispatcher settles one.
    UPDATE mail_delivery SET outcome='failed',failure_reason='interrupted',may_have_left=true WHERE outcome='sent';
    UPDATE audit_export SET state='ready',finished_at=coalesce(finished_at,now()),expires_at=least(expires_at,now())
      WHERE state='preparing' OR (state='ready' AND expires_at>now());
    UPDATE report_export SET state='cancelled',finished_at=now() WHERE state='preparing';
    UPDATE time_sheet_export SET state='failed',finished_at=now() WHERE state IN ('preparing','counting');
    UPDATE report_run SET state='cancelled',finished_at=now() WHERE state='running';
    UPDATE report_schedule SET paused='person',next_run_at=NULL WHERE deleted_at IS NULL AND next_run_at<=clock_timestamp();
    UPDATE closeout_draft SET state='failed',failed_reason='unreachable' WHERE state='drafting';
    UPDATE agent_proposal SET pending=NULL,decided_by=NULL,decided_at=NULL,decision=NULL,decision_reason=NULL,
      undo_until=NULL,undo_held_until=NULL,confirm_reached_at=NULL WHERE pending IS NOT NULL;
    UPDATE sync_conflict SET status='open', resolution=NULL,resolved_value=NULL,resolved_by=NULL,resolved_at=NULL,
      resolved_change_id=NULL,reject_reason=NULL,undo_until=NULL,undo_held_until=NULL
      WHERE route='review_queue' AND undo_until IS NOT NULL;
  `);
  // No package says which runs asked for a delivery. Those of its event that
  // still say it was called did. With no try written down it may still have
  // been sent, just before the export, so the webhook worker corrects them,
  // with an audit entry, to say only that it isn't sent from here.
  await c.query(
    `UPDATE webhook_delivery d SET rule_runs=called.runs FROM (
      SELECT q.id,array_agg(r.id ORDER BY r.id) AS runs FROM webhook_delivery q
      JOIN automation_rule_run r ON r.event_id=q.event_id AND r.did @> jsonb_build_array(
        jsonb_build_object('kind','webhook','webhook',q.webhook_id,'skipped',NULL))
      WHERE q.attempts=0 AND q.state IN ('skipped','failed') GROUP BY q.id) called
    WHERE d.id=called.id`,
  );
  const { text, values } = intervalCandidates(new Date());
  await c.query(
    `INSERT INTO pm_interval_look AS l(pm_id,site_id,cycle_index,tries,looked_at)
    SELECT id,site_id,cycle_index,1,now() FROM (${text}) due
    ON CONFLICT(pm_id) DO UPDATE SET cycle_index=excluded.cycle_index,retry_at=NULL,
      tries=CASE WHEN l.cycle_index=excluded.cycle_index THEN l.tries ELSE 1 END,
      looked_at=CASE WHEN l.cycle_index=excluded.cycle_index THEN l.looked_at ELSE now() END`,
    values,
  );
  await c.query(toggle("ENABLE"));
}

/** Identity ownership and nextval defaults are different catalog dependencies. */
export async function resetSequences(c: PoolClient) {
  const { rows } = await c.query<{
    seq: string;
    lim: string;
    col: string;
    tab: string;
  }>(`
    WITH uses AS (
      SELECT objid seq,refobjid tab,refobjsubid col FROM pg_depend
        WHERE classid='pg_class'::regclass AND refclassid='pg_class'::regclass AND deptype IN ('i','a')
      UNION SELECT refobjid,adrelid,adnum FROM pg_depend d JOIN pg_attrdef ON pg_attrdef.oid=d.objid
        WHERE d.classid='pg_attrdef'::regclass AND refclassid='pg_class'::regclass)
    SELECT r.relname AS seq,s.seqmax::text lim,t.relname tab,a.attname col
      FROM pg_sequence s JOIN pg_class r ON r.oid=s.seqrelid
      LEFT JOIN uses u ON u.seq=s.seqrelid LEFT JOIN pg_class t ON t.oid=u.tab
      LEFT JOIN pg_attribute a ON a.attrelid=u.tab AND a.attnum=u.col
      WHERE r.relnamespace='public'::regnamespace`);
  const sequences = new Map<
    string,
    { lim: bigint; cols: Set<string>; tables: Set<string> }
  >();
  for (const r of rows) {
    insist(r.col && r.tab);
    if (!sequences.has(r.seq))
      sequences.set(r.seq, {
        lim: BigInt(r.lim),
        cols: new Set(),
        tables: new Set(),
      });
    sequences.get(r.seq)?.cols.add(r.col);
    sequences.get(r.seq)?.tables.add(r.tab);
  }
  let sync = "0",
    audit = "0";
  for (const [seq, { lim, cols, tables }] of sequences) {
    insist(cols.size === 1);
    const col = [...cols][0];
    insist(col);
    if (col === "sync_seq") {
      const all = await c.query(
        "SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='sync_seq'",
      );
      for (const row of all.rows) tables.add(row.table_name);
    }
    const maxima = [...tables].map(
      (t) => `SELECT max(${ident(col)}) AS n FROM ${ident(t)}`,
    );
    if (
      col === "sync_seq" &&
      (await c.query("SELECT to_regclass('public.sync_era') AS eras")).rows[0]
        .eras
    )
      maxima.push("SELECT max(last_seq) AS n FROM public.sync_era");
    const result = await c.query(
      // i18n-ignore: SQL union
      `SELECT greatest(0,max(n))::text AS high FROM (${maxima.join(" UNION ALL ")}) vals`,
    );
    const high: string = result.rows[0].high;
    const consumesOne = col === "sync_seq" || tables.has("audit_entry");
    insist(BigInt(high) + (consumesOne ? 1n : 0n) < lim);
    await c.query("SELECT setval($1::regclass,$2::bigint,false)", [
      seq,
      (BigInt(high) + 1n).toString(),
    ]);
    if (col === "sync_seq") sync = high;
    else if (tables.has("audit_entry")) audit = high;
  }
  return { sync, audit };
}
