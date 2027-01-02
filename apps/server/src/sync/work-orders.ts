import type { RecordFields } from "@hum/db";
import {
  parseCloseOutCommand,
  parseHoldCommand,
  parsePartKitCommand,
  parsePartReservationCommand,
  parsePriorityChange,
  parseReadinessCommand,
  parseWorkOrderMove,
  temporaryFixJudgedBy,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { holdAiSettings } from "../ai.ts";
import { acceptsDraft, applyCloseOutCommand } from "../close-out.ts";
import { lockPartReservations } from "../part-reservation-store.ts";
import { lockTemporaryFixOrders, temporaryFixOf } from "../temporary-fixes.ts";
import { applyWorkOrderOrPriority, importedDays } from "../work-orders.ts";
import {
  createdForWorkOrder,
  entryWorkOrderSql,
  GUEST_ASSIGNED,
  guestCreatesOn,
  lockLateChoice,
  recordWorkOrder,
} from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

const ENTRY_WORK_ORDER_SQL = entryWorkOrderSql("work_order_id");
// Only detailed entries get inspection evidence. The proposed job is separate
// from the standing repair. A later reading may not count, so prefer the row
// that settles the step and show the latest entry only while it remains open.
const findingInbox = {
  workOrderOf: recordWorkOrder,
  detailFields: ["inspection"],
  recordSql: `(SELECT ${ENTRY_WORK_ORDER_SQL} || jsonb_build_object('inspection',jsonb_build_object(
 'step',s.id,'number',(SELECT count(*) FROM checklist_step x WHERE x.work_order_id=s.work_order_id AND x.deleted_at IS NULL AND (x.position,x.id)<=(s.position,s.id)),
 'title',s.title,'unit',s.reading_unit,'first',r.reading,'repair',job.code,'status',job.status,
 'current',coalesce(to_jsonb(checks.reason),to_jsonb(checks.reading)),'by',checks.recorded_by_name,'at',checks.recorded_at,
 'settled',settlement.id IS NOT NULL,'settled_kind',CASE WHEN settlement.id IS NOT NULL THEN checks.kind END,
 'proposed',proposed.code))
 FROM sync_change held JOIN checklist_result r ON r.id::text=lower(held.payload->'fields'->>'result_id')
 JOIN checklist_step s ON s.id=r.step_id
 LEFT JOIN work_order job ON job.id=hum_checklist_finding_work(s.id)
 LEFT JOIN work_order proposed ON c.table_name='checklist_finding_response'
   AND held.payload->'fields'->>'kind'='link'
   AND proposed.id::text=lower(held.payload->'fields'->>'linked_work_order_id')
   AND proposed.site_id=c.site_id AND proposed.deleted_at IS NULL AND proposed.undone_at IS NULL
 CROSS JOIN LATERAL (SELECT hum_checklist_finding_settled_by(s.id) AS id OFFSET 0) settlement
 LEFT JOIN checklist_finding_recheck checks ON checks.step_id=s.id AND checks.id=coalesce(settlement.id,(
   SELECT v.id FROM checklist_finding_recheck v WHERE v.step_id=s.id
   ORDER BY v.recorded_at DESC,v.sync_seq DESC LIMIT 1))
 WHERE held.change_id=c.change_id AND r.site_id=c.site_id AND r.work_order_id::text=lower(held.payload->'fields'->>'work_order_id'))`,
};

/**
 * A route's checkpoint result or step (#522): its work order, named by the
 * checkpoint, with the checkpoint's asset's Retired.
 */
const CHECKPOINT_ENTRY_SQL = `(
    SELECT jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title, 'state', w.status,
                              'asset_retired', a.state = 'retired', 'version', 0,
                              'field_versions', '{}'::jsonb,
                              'checkpoint', CASE WHEN k.id IS NOT NULL THEN
                                jsonb_build_object('position', k.position, 'name', a.name, 'code', a.code) END)
    FROM sync_change ch
    JOIN work_order w ON w.id::text = ch.payload -> 'fields' ->> 'work_order_id'
    LEFT JOIN checklist_step s ON s.work_order_id = w.id
      AND s.id::text = ch.payload -> 'fields' ->> 'step_id'
    LEFT JOIN work_order_checkpoint k ON k.work_order_id = w.id
      AND (k.id::text = ch.payload -> 'fields' ->> 'checkpoint_id' OR k.id = s.checkpoint_id)
    LEFT JOIN asset a ON a.id = coalesce(k.asset_id, w.asset_id) AND a.site_id = w.site_id
    WHERE ch.change_id = c.change_id AND w.site_id = c.site_id)`;

function isCompletion(change: Change) {
  return change.op === "command" && change.fields.kind === "complete";
}

/** A reservation or kit command, which takes the site's reservation lock. */
function reservesParts(change: Change) {
  return Boolean(
    parsePartReservationCommand(change.fields) ||
      parsePartKitCommand(change.fields),
  );
}

/** An entry made for a work order (#177): it may arrive late, and is judged by that work order. */
const entry = {
  late: true,
  entryWorkOrder: createdForWorkOrder,
} as const;

/** A phone drops every order that undoing its import took out. */
const UNDONE_IS_REMOVED =
  "jsonb_build_object('deleted_at', coalesce(x.deleted_at, x.undone_at))";

/**
 * The old system's days on work an import brought in (#1489), so a phone
 * never dates it by when Hum got it. Work made in Hum gains nothing.
 */
const IMPORTED_DAYS = `coalesce((SELECT jsonb_build_object('imported', ${importedDays("x")})
      FROM work_order_import i WHERE i.work_order_id = x.id), '{}'::jsonb)`;

export const WORK_ORDER_ADAPTERS = {
  work_order: defineTableAdapter("work_order", {
    pull: {
      more: () => ` || ${UNDONE_IS_REMOVED} || ${IMPORTED_DAYS}`,
      guest: {
        where: "x.site_id = $1 AND x.assignee_ids ? $5::text",
        // No other person on it (guestView in @hum/session).
        row: `jsonb_build_object('lead_id', NULL, 'crew_id', NULL,
            'assignee_ids', jsonb_build_array($5::text)) || ${UNDONE_IS_REMOVED} || ${IMPORTED_DAYS}`,
      },
    },
    access: {
      guestWorkOrder: (_tx, change) =>
        change.op === "command" ? change.record_id : null,
    },
    push: {
      command: (fields, { drafting }) => {
        const command =
          parseWorkOrderMove(fields) ??
          parsePriorityChange(fields) ??
          parseReadinessCommand(fields) ??
          parsePartReservationCommand(fields) ??
          parsePartKitCommand(fields) ??
          parseHoldCommand(fields);
        return (
          command && {
            kind: command.kind,
            apply: (tx, person, id, site, at, now) =>
              applyWorkOrderOrPriority(
                tx,
                person,
                id,
                command,
                site,
                at,
                now,
                drafting,
              ),
          }
        );
      },
      exactReplay: reservesParts,
    },
    review: {
      late: true,
      // Its own field edits. Its commands are judged by their authority, and
      // a stale or locked one is refused (WO rule 21).
      entryWorkOrder: (change) =>
        change.op === "update" ? change.record_id : null,
      completion: isCompletion,
      commandShows: ["status", "priority", "readiness"],
      lockBeforeAccept: async (tx, conflict, sent) => {
        if (
          sent.op === "command" &&
          (isCompletion(sent) ||
            sent.fields.kind === "cancel" ||
            reservesParts(sent))
        )
          await lockPartReservations(tx, conflict.site_id);
        else await lockLateChoice(tx, conflict, sent);
      },
    },
    inbox: {
      recordSql: `(
    SELECT to_jsonb(w) || jsonb_build_object('name', w.title, 'state', w.status, 'asset_retired', a.state = 'retired')
    FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id WHERE w.id = c.record_id AND w.site_id = c.site_id)`,
      workOrderOf: recordWorkOrder,
    },
  }),
  work_order_hold: defineTableAdapter("work_order_hold"),
  work_order_time: defineTableAdapter("work_order_time", {
    pull: {
      guest: {
        where: `x.site_id = $1 AND x.person_id::text = $5
      AND x.work_order_id IN ${GUEST_ASSIGNED}`,
      },
    },
    access: { guestWorkOrder: guestCreatesOn },
    // Time is never refused for arriving late: it waits in review (#158).
    review: entry,
    inbox: { recordSql: ENTRY_WORK_ORDER_SQL, workOrderOf: recordWorkOrder },
  }),
  // A close-out has its work order's id (#162): its edits and its confirms alike.
  work_order_closeout: defineTableAdapter("work_order_closeout", {
    pull: { guest: { where: `x.site_id = $1 AND x.id IN ${GUEST_ASSIGNED}` } },
    access: {
      guestWorkOrder: (_tx, change) =>
        change.op === "discard" ? null : change.record_id,
    },
    push: {
      command: (fields, { drafting }) => {
        const command = parseCloseOutCommand(fields);
        return (
          command && {
            kind: command.kind,
            apply: async (tx, person, id, site, at) => {
              const done = await applyCloseOutCommand(
                tx,
                person,
                id,
                command,
                drafting,
                site,
                at,
              );
              if ("error" in done) return done;
              const row = await tx.client.query<
                Pick<RecordFields, "version" | "field_versions">
              >(
                "SELECT version, field_versions FROM work_order_closeout WHERE id = $1",
                [id],
              );
              // Dismissing a draft (#165) writes no close-out: none may exist.
              return { row: row.rows[0] ?? { version: 0, field_versions: {} } };
            },
          }
        );
      },
    },
    // A close-out typed after Close or Cancel waits in review too (#162).
    review: {
      late: true,
      entryWorkOrder: (change) => change.record_id,
      commandShows: [
        "confirmed_at",
        "confirmed_for",
        "confirm_reason",
        "confirm_note",
      ],
      createMayExist: true,
      lockBeforeAccept: async (tx, conflict, sent) => {
        if (acceptsDraft(String(sent.fields.kind)))
          await holdAiSettings(tx.client, conflict.site_id);
        await lockLateChoice(tx, conflict, sent);
      },
    },
    inbox: {
      recordSql: `(
    SELECT coalesce(to_jsonb(co), jsonb_build_object('version', 0, 'field_versions', '{}'::jsonb))
      || jsonb_build_object('id', w.id, 'code', w.code, 'name', w.title, 'state', w.status, 'asset_retired', a.state = 'retired')
    FROM work_order w
    LEFT JOIN asset a ON a.id = w.asset_id AND a.site_id = w.site_id
    LEFT JOIN work_order_closeout co ON co.id = w.id AND co.site_id = w.site_id
    WHERE w.id = c.record_id AND w.site_id = c.site_id)`,
      workOrderOf: recordWorkOrder,
    },
  }),
  closeout_draft: defineTableAdapter("closeout_draft", {
    pull: { guest: { where: `x.site_id = $1 AND x.id IN ${GUEST_ASSIGNED}` } },
  }),
  closeout_ai_field: defineTableAdapter("closeout_ai_field", {
    pull: {
      guest: {
        where: `x.site_id = $1 AND x.work_order_id IN ${GUEST_ASSIGNED}`,
      },
    },
  }),
  work_order_checkpoint: defineTableAdapter("work_order_checkpoint", {
    pull: {
      guest: {
        where: `x.site_id = $1 AND x.work_order_id IN ${GUEST_ASSIGNED}`,
      },
    },
  }),
  checklist_step: defineTableAdapter("checklist_step"),
  // A checklist result after the sign-off, Close or Cancel, and a sign-off
  // after Close or Cancel (#171).
  checklist_result: defineTableAdapter("checklist_result", {
    review: entry,
    inbox: { recordSql: CHECKPOINT_ENTRY_SQL, workOrderOf: recordWorkOrder },
  }),
  checkpoint_result: defineTableAdapter("checkpoint_result", {
    pull: {
      guest: {
        where: `x.site_id = $1 AND x.work_order_id IN ${GUEST_ASSIGNED}`,
        // Which stops are done shows; who did them, only for the guest's own.
        row: `CASE WHEN x.created_by = $5::text THEN '{}'::jsonb
      ELSE jsonb_build_object('created_by', '', 'recorded_by_name', '') END`,
      },
    },
    access: { guestWorkOrder: guestCreatesOn },
    review: entry,
    inbox: { recordSql: CHECKPOINT_ENTRY_SQL, workOrderOf: recordWorkOrder },
  }),
  checklist_signoff: defineTableAdapter("checklist_signoff", {
    review: entry,
    inbox: { recordSql: ENTRY_WORK_ORDER_SQL, workOrderOf: recordWorkOrder },
  }),
  // An answer to a finding (#1701) is late only when its author's access
  // ended: it is decided after the inspection is finished, and never reopens it.
  checklist_finding_response: defineTableAdapter("checklist_finding_response", {
    pull: {
      more: () => ` || jsonb_build_object('accepted_at',(SELECT sc.resolved_at FROM sync_conflict sc
       WHERE sc.table_name='checklist_finding_response' AND sc.record_id=x.id AND sc.resolution='accepted' AND sc.undo_until IS NULL LIMIT 1))`,
    },
    review: { late: true },
    inbox: findingInbox,
  }),
  // A recheck of an abnormal reading (#1703), late only for the same reason.
  // A phone may not hold a follow-up raised from the step, so each reading says
  // whether Hum knew of no repair when it was sent, and nothing of any repair.
  // One linked since reaches the phone as its own row, which then decides.
  checklist_finding_recheck: defineTableAdapter("checklist_finding_recheck", {
    pull: {
      more: () => ` || jsonb_build_object('no_repair', NOT EXISTS (
        SELECT 1 FROM hum_checklist_finding_links(x.step_id)))`,
    },
    push: { exactReplay: () => true },
    review: { late: true },
    inbox: findingInbox,
  }),
  // What a phone said about a temporary fix (#1726). `syncTemporaryFix` asks
  // more of whether it is late. It is judged by, and shows on, the work order
  // whose work it speaks of: the repair, for a link or an answer. A
  // supervisor's resolution is about none, so only its author's access makes
  // it late.
  temporary_fix_record: defineTableAdapter("temporary_fix_record", {
    review: {
      late: true,
      reviewOrder: async (_tx, change) => {
        const command = temporaryFixOf(change);
        return command && temporaryFixJudgedBy(command);
      },
      lockBeforeAccept: async (tx, _conflict, sent) => {
        const command = temporaryFixOf(sent);
        if (command) await lockTemporaryFixOrders(tx, sent.site_id, command);
      },
    },
    inbox: {
      // With the code of the job the fix was made on. Removed work is none
      // anyone can open, as in `temporary-fixes.ts`.
      recordSql: `(
    SELECT shown.record || jsonb_build_object('temporary_fix_code', (
      SELECT f.code FROM sync_change said
      JOIN work_order f ON f.id::text = lower(said.payload -> 'fields' ->> 'work_order_id')
      WHERE said.change_id = c.change_id AND f.site_id = c.site_id
        AND f.undone_at IS NULL AND f.deleted_at IS NULL))
    FROM (SELECT ${entryWorkOrderSql("repair_id", "work_order_id")} AS record) shown
    JOIN work_order own ON own.id::text = shown.record ->> 'id'
      AND own.undone_at IS NULL AND own.deleted_at IS NULL)`,
      detailFields: ["temporary_fix_code"],
      workOrderOf: recordWorkOrder,
    },
  }),
  work_order_other_cost: defineTableAdapter("work_order_other_cost", {
    pull: { more: () => " || jsonb_build_object('amount', x.amount::text)" },
    review: entry,
    inbox: { workOrderOf: recordWorkOrder },
  }),
  work_order_event: defineTableAdapter("work_order_event"),
  // A new file for a Closed or Cancelled work order, one on a Retired asset,
  // or one queued before its author's access ended (#177, WO rule 18). The
  // bytes of a file already attached and marked Missing are not an entry:
  // they attach over the parts route (WO rule 20).
  media: defineTableAdapter("media", {
    pull: {
      where: (
        sql,
      ) => ` AND NOT EXISTS (SELECT 1 FROM comment c WHERE c.id = x.comment_id
                         AND c.purchase_order_id IS NOT NULL
                         AND NOT (c.purchase_order_id = ANY(${sql.purchaseOrders}::uuid[])))`,
      guest: {
        where: `x.site_id = $1 AND x.work_order_id IN ${GUEST_ASSIGNED}`,
      },
      requester: {
        where:
          "x.site_id = $1 AND EXISTS (SELECT 1 FROM request r WHERE r.id = x.request_id AND r.created_by = $5::text)",
      },
    },
    access: { guestWorkOrder: guestCreatesOn },
    push: {
      // A comment's photo (#415, Comments rule 4).
      needs: (change) =>
        change.op === "create" && change.fields.comment_id != null
          ? "commentOnRecords"
          : undefined,
    },
    review: {
      late: true,
      // A comment's photo belongs to its comment, not to a work order.
      entryWorkOrder: (change) =>
        change.fields.comment_id != null ? null : createdForWorkOrder(change),
    },
    inbox: { recordSql: ENTRY_WORK_ORDER_SQL, workOrderOf: recordWorkOrder },
  }),
} satisfies Partial<TableAdapterMap>;
