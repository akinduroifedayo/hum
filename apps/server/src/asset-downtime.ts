import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AnsweredDowntime,
  type AnswerStamp,
  type AnswerStamps,
  type AssetStop,
  answerFields,
  answerOpen,
  answerStampsOf,
  assetDowntimeOf,
  type DowntimeCommand,
  type DowntimeTimes,
  downtimeCommandAction,
  type FailedAnswer,
  type FailedComponent,
  type FailedEvidence,
  failedRevision,
  mayLinkDowntimeTo,
  mayRecordDowntimeOn,
  type NewAssetDowntime,
  newAssetDowntimeOf,
  type PickValue,
  type Planned,
  type Role,
  type StopAccount,
  type StopAnswers,
  sameAnswer,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  openStopOrder,
  rolesAt,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import { crewsOf } from "./schedule.ts";
import { failuresReceived, interruptionOf } from "./stop-interruption.ts";
import { checkedAnswers } from "./stop-reasons.ts";

export type DowntimeError = {
  error:
    | "not_found"
    | "wrong_site"
    | "role_refused"
    | "downtime_not_assigned"
    | "downtime_asset_retired"
    | "downtime_restart_before_stop"
    | "downtime_already_restarted"
    | "downtime_already_stopped"
    | "downtime_already_linked"
    | "downtime_already_answered"
    | "downtime_reason_invalid"
    | "downtime_component_invalid"
    | "downtime_id_taken"
    | "downtime_changed";
};

// i18n-ignore: SQL syntax
const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

interface StopFields {
  site_id: string;
  asset_id: string;
  work_order_id: string | null;
  stopped_at: Date;
  planned: Planned;
  start_uncertain: boolean;
}

/** Why it stopped and whether the machine failed, with who said so (#1736). */
interface AnswerFields {
  stop_reason: PickValue | null;
  failed: FailedAnswer;
  component: FailedComponent | null;
  answered: AnswerStamps;
}

interface DowntimeRow extends RecordFields, StopFields, AnswerFields {
  restarted_at: Date | null;
}

/** A second person's account of a stop Hum already held (`stop_observation`). */
interface Observation extends RecordFields, StopFields, AnswerFields {
  downtime_id: string;
}

/**
 * SQL: what others who reported stop `d` said, without the work order any of
 * them named. An account that became a stop of its own counts there instead. What
 * a person answered later, under their own report, is part of it (#1736).
 */
export const ACCOUNTS =
  // i18n-ignore: SQL syntax
  `(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'stopped_at', to_char(t.stopped_at AT TIME ZONE 'UTC', '${ISO}'),
      'planned', t.planned, 'start_uncertain', t.start_uncertain,
      'stop_reason', said.v -> 'stop_reason', 'failed', said.v -> 'failed',
      'component', said.v -> 'component',
      'recorded_by_id', t.created_by,
      'recorded_by', (SELECT tp.name FROM person tp WHERE tp.id::text = t.created_by),
      'reached_at', to_char(t.created_at AT TIME ZONE 'UTC', '${ISO}'))
      ORDER BY t.created_at, t.id), '[]')
    FROM stop_observation t CROSS JOIN LATERAL (SELECT hum_stop_shown(t.id) AS v) said
    WHERE t.downtime_id = d.id AND t.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM asset_downtime o WHERE o.id = t.id))`;

type OrderPlan = ReturnType<typeof workOrderPlanOf>;

/** What a person holds at the stop's site, once its machine is known to take a stop. */
interface AtMachine {
  held: HeldRoles;
  roles: Role[];
  crews: Awaited<ReturnType<typeof crewsOf>>;
}

/** Stops on one machine are judged one at a time. Take it before any row of a stop, its work order or the machine. */
export const lockStopsOn = (tx: ActorTx, asset: string) =>
  tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('stops:' || $1::text, 0))",
    [asset],
  );

/**
 * What the person holds at a machine that can take a stop, or why it can't:
 * they can't see it, or it is Retired. Holds the machine and the work orders
 * the change may name as they are, in the order other writers lock them.
 */
async function atMachine(
  tx: ActorTx,
  person: string,
  { site, asset, orders }: { site: string; asset: string; orders: string[] },
): Promise<AtMachine | DowntimeError> {
  await tx.client.query(
    "SELECT 1 FROM work_order WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE",
    [orders],
  );
  const found = await tx.client.query<{ state: string }>(
    `SELECT a.state FROM asset a JOIN site s ON s.id = a.site_id
     WHERE a.id = $2 AND a.site_id = $3 AND a.deleted_at IS NULL
       AND a.undone_at IS NULL AND ${siteVisibleTo("$1")}
     FOR SHARE OF a`,
    [person, asset, site],
  );
  const machine = found.rows[0];
  if (!machine) return { error: "not_found" };
  const held = await rolesAt(tx.client, person, site);
  if (machine.state === "retired") return { error: "downtime_asset_retired" };
  return {
    held,
    roles: heldList(held),
    crews: await crewsOf(tx.client, site),
  };
}

/**
 * The plan of a work order on this machine that the person may open. One that
 * is missing, on another machine or hidden all read the same: nothing.
 */
async function openOrder(
  tx: ActorTx,
  person: string,
  { site, asset, order }: { site: string; asset: string; order: string },
): Promise<OrderPlan | null> {
  const { rows } = await tx.client.query(
    `SELECT w.lead_id, w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.asset_id = $3 AND w.site_id = $4
       AND w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}`,
    [person, order, asset, site],
  );
  return rows[0] ? workOrderPlanOf(rows[0]) : null;
}

/** The person's work on this machine that isn't finished: what lets them restart a stop with no work order. */
async function assignedHere(
  tx: ActorTx,
  person: string,
  site: string,
  asset: string,
  { roles, crews }: AtMachine,
): Promise<boolean> {
  const { rows } = await tx.client.query(
    `SELECT lead_id, assignee_ids, crew_id FROM work_order
     WHERE site_id = $1 AND asset_id = $2 AND undone_at IS NULL
       AND deleted_at IS NULL AND status NOT IN ('closed', 'cancelled')`,
    [site, asset],
  );
  return rows.some((row) =>
    mayRecordDowntimeOn(roles, workOrderPlanOf(row), person, crews),
  );
}

/** Under which right a person records this stop (WO rule 14), or why they can't. */
async function recordingRight(
  tx: ActorTx,
  person: string,
  { site_id: site, asset_id: asset, work_order_id: order }: StopFields,
  at: AtMachine,
): Promise<
  "recordAssetDowntime" | "recordStopWithoutWorkOrder" | DowntimeError
> {
  const { held, roles, crews } = at;
  const own = mayDo(held, "recordStopWithoutWorkOrder");
  if (!order)
    return own ? "recordStopWithoutWorkOrder" : { error: "role_refused" };
  const plan = await openOrder(tx, person, { site, asset, order });
  if (!plan) return { error: "not_found" };
  if (mayRecordDowntimeOn(roles, plan, person, crews))
    return "recordAssetDowntime";
  if (own && mayLinkDowntimeTo(roles, plan, person, crews))
    return "recordStopWithoutWorkOrder";
  return {
    error: mayDo(held, ["recordAssetDowntime", "recordStopWithoutWorkOrder"])
      ? "downtime_not_assigned"
      : "role_refused",
  };
}

const lockStop = (tx: ActorTx, id: string) =>
  tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('downtime:' || $1::text, 0))",
    [id],
  );

/** A retry of the same stop finds what it made; the same ID with other facts is refused. */
async function madeBefore(
  tx: ActorTx,
  person: string,
  site: string,
  id: string,
  input: NewAssetDowntime,
): Promise<{ row: DowntimeRow } | DowntimeError | null> {
  const stored = (
    await tx.client.query<DowntimeRow>(
      "SELECT * FROM asset_downtime WHERE id = $1",
      [id],
    )
  ).rows[0];
  const told = (
    await tx.client.query<Observation>(
      "SELECT * FROM stop_observation WHERE id = $1",
      [id],
    )
  ).rows[0];
  const first = told ?? stored;
  if (!first) return null;
  if (first.site_id !== site || first.created_by !== person)
    return { error: "downtime_id_taken" };
  const created = await tx.client.query<{ after_value: unknown }>(
    `SELECT after_value FROM audit_entry
     WHERE table_name = $2 AND record_id = $1 AND action = 'create'`,
    [id, told ? "stop_observation" : "asset_downtime"],
  );
  const original = newAssetDowntimeOf(created.rows[0]?.after_value);
  const same =
    original?.asset_id === input.asset_id &&
    original.work_order_id === input.work_order_id &&
    original.stopped_at === input.stopped_at &&
    original.restarted_at === input.restarted_at &&
    original.planned === input.planned &&
    original.start_uncertain === input.start_uncertain &&
    answerFields.every((field) => sameAnswer(original, input, field));
  if (!same) return { error: "downtime_id_taken" };
  if (stored) return { row: stored };
  const shared = await tx.client.query<DowntimeRow>(
    "SELECT * FROM asset_downtime WHERE id = $1",
    [told?.downtime_id],
  );
  return shared.rows[0] ? { row: shared.rows[0] } : { error: "not_found" };
}

/**
 * The answers as the row stores them, each stamped with when it was given. The
 * database adds who gave it: the transaction's actor, whatever a client sent.
 */
function answerValues(
  answers: StopAnswers,
  at: Date | null,
  {
    corrected = false,
    fields = answerFields,
  }: {
    corrected?: boolean;
    fields?: readonly (keyof AnswerStamps)[];
  } = {},
) {
  const stamp: Pick<AnswerStamp, "at" | "corrected"> = {
    at: (at ?? new Date()).toISOString(),
    corrected,
  };
  const given = fields.filter(
    (field) => field === "planned" || answers[field] !== undefined,
  );
  return {
    ...answers,
    ...(given.length > 0 && {
      answered: Object.fromEntries(given.map((field) => [field, stamp])),
    }),
  };
}

/** What a report answers: a default Unknown for planned is no answer. */
const answersGiven = (planned: Planned): readonly (keyof AnswerStamps)[] =>
  planned === "unknown" ? answerFields : ["planned", ...answerFields];

/**
 * What a new stop's answers need a stamp for. The database stamps one that says
 * something by itself, as given now. Sent a stamp, it first looks for where the
 * answer came from, which a stop saved online for the first time never has.
 */
const stampsToSend = (
  planned: Planned,
  answers: StopAnswers,
  madeAt: Date | null,
) =>
  answersGiven(planned).filter(
    (field) =>
      madeAt !== null ||
      (field !== "planned" && (answers[field] ?? "unknown") === "unknown"),
  );

/** What these answers put on a stop that holds `row`: the ones that say something new. */
const newAnswers = (row: AnswerFields, answers: StopAnswers) =>
  answerFields.filter(
    (field) =>
      answers[field] !== undefined &&
      answerOpen(row, field) &&
      !(row.answered[field] && sameAnswer(row, answers, field)),
  );

/** These answers as another row stores them, with the stamps they have there. */
const answersFrom = (
  row: AnswerFields,
  fields: readonly (keyof StopAnswers)[],
) => ({
  ...Object.fromEntries(fields.map((field) => [field, row[field]])),
  answered: Object.fromEntries(
    fields.map((field) => [field, row.answered[field]]),
  ),
});

/** What was said under this one ID, without the reports filed with it. */
const shownOn = async (tx: ActorTx, id: string): Promise<AnswerFields> =>
  (
    await tx.client.query<{ shown: AnswerFields }>(
      "SELECT hum_stop_shown($1, false) AS shown",
      [id],
    )
  ).rows[0]?.shown as AnswerFields;

/** Keeps answers under the report they were given under, which may not be the stop that shows them. */
async function keepAnswers(
  tx: ActorTx,
  { site_id, asset_id }: { site_id: string; asset_id: string },
  report: string,
  answers: StopAnswers,
  madeAt: Date | null,
): Promise<AnswerFields> {
  const values: Record<string, unknown> = {
    site_id,
    asset_id,
    report_id: report,
    ...answerValues(answers, madeAt),
  };
  const keys = Object.keys(values);
  const { rows } = await tx.client.query<AnswerFields>(
    `INSERT INTO stop_answer (${keys.join(", ")})
     VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    Object.values(values),
  );
  return rows[0] as AnswerFields;
}

/**
 * Keeps a second report of a stop Hum already holds: that person's own account
 * under the ID their phone gave it, with the machine's one stop unchanged. The
 * stop takes the reported work order when it has none, which adds no time, and
 * the answers nobody had given (#1736). One that differs stays on the account.
 */
export async function shareStop(
  tx: ActorTx,
  stop: { id: string; work_order_id: string | null },
  id: string,
  site: string,
  {
    asset_id,
    work_order_id,
    stopped_at,
    planned,
    start_uncertain,
    restarted_at: _,
    ...answers
  }: NewAssetDowntime,
  madeAt: Date | null = null,
): Promise<DowntimeRow> {
  const told = await createRecord<Observation>(tx, "stop_observation", {
    id,
    site_id: site,
    downtime_id: stop.id,
    asset_id,
    work_order_id,
    stopped_at,
    planned,
    start_uncertain,
    ...answerValues(answers, madeAt, { fields: answersGiven(planned) }),
  });
  const { rows } = await tx.client.query<DowntimeRow & { open: string | null }>(
    `SELECT d.*, ${openStopOrder("d")} AS open FROM asset_downtime d
     WHERE d.id = $1 FOR NO KEY UPDATE OF d`,
    [stop.id],
  );
  const row = rows[0];
  if (!row) throw new Error("The shared stop is gone");
  const linked =
    work_order_id && !row.open
      ? await updateRecord<DowntimeRow>(tx, "asset_downtime", stop.id, {
          work_order_id,
        })
      : row;
  // Saved apart from the link: the history never shows when one was linked.
  const said = answerFields.filter(
    (field) =>
      answers[field] != null &&
      answers[field] !== "unknown" &&
      answerOpen(linked, field) &&
      !sameAnswer(linked, answers, field),
  );
  return said.length > 0
    ? updateRecord<DowntimeRow>(
        tx,
        "asset_downtime",
        stop.id,
        answersFrom(told, said),
      )
    : linked;
}

export async function insertAssetDowntime(
  tx: ActorTx,
  person: string,
  site: string,
  id: string,
  input: NewAssetDowntime,
  {
    madeAt = null,
    share,
  }: {
    madeAt?: Date | null;
    /**
     * The sender can follow a report into a stop Hum already held: one still
     * `open`, or also one that was `over` by the time the report arrived.
     */
    share?: "open" | "over";
  } = {},
): Promise<{ row: DowntimeRow } | DowntimeError> {
  await lockStopsOn(tx, input.asset_id);
  const at = await atMachine(tx, person, {
    site,
    asset: input.asset_id,
    orders: input.work_order_id ? [input.work_order_id] : [],
  });
  if ("error" in at) return at;
  const right = await recordingRight(
    tx,
    person,
    { ...input, site_id: site, stopped_at: new Date(input.stopped_at) },
    at,
  );
  if (typeof right !== "string") return right;
  await actAs(tx, at.held, right, { siteId: site, madeAt });
  await lockStop(tx, id);
  const before = await madeBefore(tx, person, site, id, input);
  if (before) return before;
  const {
    stop_reason: _reason,
    failed: _failed,
    component: _part,
    ...facts
  } = input;
  const checked = await checkedAnswers(
    tx,
    { site, asset: input.asset_id },
    input,
  );
  if ("error" in checked) return checked;
  const { answers } = checked;
  if (input.restarted_at === null) {
    const held = await tx.client.query<DowntimeRow>(
      `SELECT * FROM asset_downtime
       WHERE asset_id = $1 AND deleted_at IS NULL
         AND (restarted_at IS NULL
              OR ($3 AND stopped_at <= $2 AND restarted_at > $2))
       ORDER BY (restarted_at IS NULL) DESC, stopped_at DESC LIMIT 1`,
      [input.asset_id, input.stopped_at, share === "over"],
    );
    const stop = held.rows[0];
    if (stop && !share) return { error: "downtime_already_stopped" };
    if (stop)
      return {
        row: await shareStop(
          tx,
          stop,
          id,
          site,
          { ...facts, ...answers },
          madeAt,
        ),
      };
  }
  return {
    row: await createRecord<DowntimeRow>(tx, "asset_downtime", {
      id,
      site_id: site,
      ...facts,
      ...answerValues(answers, madeAt, {
        fields: stampsToSend(facts.planned, answers, madeAt),
      }),
    }),
  };
}

/**
 * The stop an ID names: its own row, or the one this person's report was
 * filed under. An on-the-spot start from before #1734 left only its receipt.
 */
async function stopNamed(
  tx: ActorTx,
  person: string,
  id: string,
): Promise<{ stopId: string; told: Observation | null; spot: boolean }> {
  const own = await tx.client.query(
    "SELECT 1 FROM asset_downtime WHERE id = $1",
    [id],
  );
  if (own.rowCount) return { stopId: id, told: null, spot: false };
  const told = (
    await tx.client.query<Observation>(
      "SELECT * FROM stop_observation WHERE id = $1 AND created_by = $2",
      [id, person],
    )
  ).rows[0];
  const spot = await tx.client.query<{ id: string }>(
    `SELECT response->>'downtime_id' AS id FROM sync_change
     WHERE table_name='work_order' AND record_id=$1 AND person_id=$2
       AND outcome='applied' AND payload->>'op'='create'
       AND payload#>>'{on_the_spot,machine_stopped}'='true' AND response ? 'downtime_id'`,
    [id, person],
  );
  return {
    stopId: told?.downtime_id ?? spot.rows[0]?.id ?? id,
    told: told ?? null,
    spot: spot.rows[0] !== undefined,
  };
}

type StopRight = "recordAssetDowntime" | "recordStopWithoutWorkOrder";

/** Under which right a person adds to a stop Hum holds: its restart, or an answer nobody gave. */
async function addingRight(
  tx: ActorTx,
  person: string,
  id: string,
  row: DowntimeRow & { open_order: string | null },
  { told, spot }: { told: Observation | null; spot: boolean },
  at: AtMachine,
): Promise<StopRight | DowntimeError> {
  const { site_id: site, asset_id: asset } = row;
  // The work order their own report of it named, or the stop's own.
  const order = told?.work_order_id ?? (spot ? id : row.open_order);
  const plan = order && (await openOrder(tx, person, { site, asset, order }));
  const assigned = plan
    ? mayRecordDowntimeOn(at.roles, plan, person, at.crews)
    : !row.open_order && (await assignedHere(tx, person, site, asset, at));
  if (assigned) return "recordAssetDowntime";
  if (mayDo(at.held, "recordStopWithoutWorkOrder"))
    return "recordStopWithoutWorkOrder";
  return {
    error: mayDo(at.held, "recordAssetDowntime")
      ? "downtime_not_assigned"
      : "role_refused",
  };
}

async function restart(
  tx: ActorTx,
  id: string,
  restarted_at: string,
  row: DowntimeRow,
  { told, spot }: { told: Observation | null; spot: boolean },
  right: StopRight,
): Promise<
  | {
      row: DowntimeRow;
      right: StopRight;
      write?: () => Promise<DowntimeRow>;
    }
  | DowntimeError
> {
  if (row.restarted_at?.toISOString() === restarted_at) return { row, right };
  if (!row.restarted_at && new Date(restarted_at) > row.stopped_at)
    return {
      row,
      right,
      write: () =>
        updateRecord<DowntimeRow>(tx, "asset_downtime", row.id, {
          restarted_at,
        }),
    };
  // The stop they were filed under can't take this end: it began later, or
  // someone else ended it at another time. Their account is a whole interval
  // now, so it stands as its own stop and neither person's times are lost.
  if (told && !spot && new Date(restarted_at) > told.stopped_at)
    return {
      row,
      right,
      write: async () => {
        const { answered, ...said } = await shownOn(tx, id);
        const own = await createRecord<DowntimeRow>(tx, "asset_downtime", {
          id,
          site_id: row.site_id,
          asset_id: row.asset_id,
          work_order_id: told.work_order_id,
          stopped_at: told.stopped_at,
          restarted_at,
          planned: told.planned,
          start_uncertain: told.start_uncertain,
          ...said,
          answered: { ...told.answered, ...answered },
        });
        // What only this report said leaves the stop it was filed under.
        await tx.client.query("SELECT hum_stop_report_left($1)", [row.id]);
        return own;
      },
    };
  return {
    error: row.restarted_at
      ? "downtime_already_restarted"
      : "downtime_restart_before_stop",
  };
}

export async function applyDowntimeCommand(
  tx: ActorTx,
  person: string,
  id: string,
  command: DowntimeCommand,
  site?: string,
  madeAt: Date | null = null,
): Promise<{ row: DowntimeRow } | DowntimeError> {
  const find = async () => {
    const named = await stopNamed(tx, person, id);
    const place = await tx.client.query<{ site_id: string; asset_id: string }>(
      `SELECT d.site_id, d.asset_id FROM asset_downtime d
       JOIN site s ON s.id = d.site_id WHERE d.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, named.stopId],
    );
    return { named, where: place.rows[0] };
  };
  const first = (await find()).where;
  if (!first) return { error: "not_found" };
  await lockStopsOn(tx, first.asset_id);
  // While this waited, their report may have become a stop of its own. Only the
  // lock's holder does that, and it stays on the same machine: no stop and no
  // report ever changes its asset. So what it names now is what it names.
  const { named, where } = await find();
  if (where?.asset_id !== first.asset_id) return { error: "not_found" };
  if (site && site !== where.site_id) return { error: "wrong_site" };
  const locked = await tx.client.query<
    DowntimeRow & { open_order: string | null }
  >(
    `SELECT d.*, ${openStopOrder("d")} AS open_order FROM asset_downtime d
     WHERE d.id = $1 FOR NO KEY UPDATE OF d`,
    [named.stopId],
  );
  const row = locked.rows[0];
  if (!row) return { error: "not_found" };
  const { asset_id: asset } = row;
  const at = await atMachine(tx, person, {
    site: row.site_id,
    asset,
    orders: [
      row.open_order,
      named.told?.work_order_id,
      named.spot ? id : null,
      command.kind === "downtime_link" ? command.work_order_id : null,
    ].filter((order) => order != null),
  });
  if ("error" in at) return at;
  const act = (right: Parameters<typeof actAs>[2]) =>
    actAs(tx, at.held, right, { siteId: row.site_id, madeAt });

  if (
    command.kind === "downtime_restart" ||
    command.kind === "downtime_classify"
  ) {
    const right = await addingRight(tx, person, id, row, named, at);
    if (typeof right !== "string") return right;
    if (command.kind === "downtime_classify") {
      const checked = await checkedAnswers(
        tx,
        { site: row.site_id, asset },
        command,
      );
      if ("error" in checked) return checked;
      const { answers } = checked;
      // All of it or none, so a person never has half of what they sent kept.
      if (
        answerFields.some(
          (field) =>
            answers[field] !== undefined &&
            !answerOpen(row, field) &&
            !sameAnswer(row, answers, field),
        )
      )
        return { error: "downtime_already_answered" };
      // The answer belongs to this report, and to the stop while it is filed
      // there. So one the stop already shows is kept too, if it is this
      // report's first to say so.
      const report = named.told?.id ?? row.id;
      const given = newAnswers(row, answers);
      const account = await shownOn(tx, report);
      const own = answerFields.filter(
        (field) =>
          answers[field] !== undefined &&
          !(account.answered[field] && sameAnswer(account, answers, field)),
      );
      const said = answerFields.filter(
        (field) => given.includes(field) || own.includes(field),
      );
      if (said.length === 0) return { row };
      await act(right);
      const kept = await keepAnswers(
        tx,
        row,
        report,
        Object.fromEntries(said.map((field) => [field, answers[field]])),
        madeAt,
      );
      return {
        row:
          given.length > 0
            ? await updateRecord<DowntimeRow>(
                tx,
                "asset_downtime",
                row.id,
                answersFrom(kept, given),
              )
            : row,
      };
    }
    const ended = await restart(
      tx,
      id,
      command.restarted_at,
      row,
      named,
      right,
    );
    if ("error" in ended) return ended;
    await act(ended.right);
    return { row: ended.write ? await ended.write() : ended.row };
  }
  const needs = downtimeCommandAction[command.kind];
  if (!mayDo(at.held, needs)) return { error: "role_refused" };
  if (command.kind === "downtime_link") {
    const order = command.work_order_id;
    const plan = await openOrder(tx, person, {
      site: row.site_id,
      asset,
      order,
    });
    if (!plan) return { error: "not_found" };
    if (!mayLinkDowntimeTo(at.roles, plan, person, at.crews))
      return { error: "downtime_not_assigned" };
    if (row.open_order === order) return { row };
    if (row.open_order) return { error: "downtime_already_linked" };
    await act(needs);
    return {
      row: await updateRecord<DowntimeRow>(tx, "asset_downtime", row.id, {
        work_order_id: order,
      }),
    };
  }
  if (row.version !== command.from_version)
    return { error: "downtime_changed" };
  if (command.kind === "downtime_correct" && command.restarted_at === null) {
    // A machine has one running stop, so this one can't run again beside it.
    const running = await tx.client.query(
      `SELECT 1 FROM asset_downtime WHERE asset_id = $1 AND id <> $2
         AND restarted_at IS NULL AND deleted_at IS NULL`,
      [asset, row.id],
    );
    if (running.rowCount) return { error: "downtime_already_stopped" };
  }
  const checked =
    command.kind === "downtime_correct"
      ? await checkedAnswers(tx, { site: row.site_id, asset }, command)
      : { answers: {} };
  if ("error" in checked) return checked;
  if (
    command.kind === "downtime_correct" &&
    command.evidence &&
    !(await evidenceStands(tx, row, command, command.evidence))
  )
    return { error: "downtime_changed" };
  await act(needs);
  if (command.kind === "downtime_unlink")
    return row.open_order
      ? {
          row: await updateRecord<DowntimeRow>(tx, "asset_downtime", row.id, {
            work_order_id: null,
            correction_reason: command.reason,
          }),
        }
      : { row };
  return {
    row: await updateRecord<DowntimeRow>(tx, "asset_downtime", row.id, {
      stopped_at: command.stopped_at,
      restarted_at: command.restarted_at,
      ...(command.planned && { planned: command.planned }),
      ...(command.start_uncertain !== undefined && {
        start_uncertain: command.start_uncertain,
      }),
      // An answer sent is one the Supervisor settles, even one that stays the
      // same: two people's accounts can differ on it.
      ...answerValues(checked.answers, madeAt, {
        corrected: true,
        fields: [
          ...answerFields,
          ...(command.planned && command.planned !== row.planned
            ? (["planned"] as const)
            : []),
        ],
      }),
      // What it was made knowing goes with the answer, and never outlives it.
      ...(command.failed && {
        // The locked row advances once. Even an identical answer from the
        // same phone at the same instant is a new ruling on a new command.
        failed_correction_version: row.version + 1,
        failed_evidence: command.evidence
          ? JSON.stringify(command.evidence)
          : null,
      }),
      correction_reason: command.reason,
    }),
  };
}

/**
 * Whether each answer a correction names is still as Hum showed it, on a stop or
 * report in the interruption this stop is in with its new times. Every stop at
 * a site reads to whoever may correct one there. A stop anywhere else is simply
 * not in it, so the answer never says that one exists.
 */
async function evidenceStands(
  tx: ActorTx,
  row: DowntimeRow,
  { stopped_at, restarted_at }: DowntimeTimes,
  evidence: FailedEvidence[],
): Promise<boolean> {
  const { rows } = await tx.client.query<{ id: string }>(
    `WITH stops AS (${interruptionOf(
      "SELECT $1::uuid AS id, $2::uuid AS asset_id, $3::timestamptz AS stopped_at, $4::timestamptz AS restarted_at",
      "$1",
    )})
     SELECT id FROM stops WHERE id = ANY ($5::uuid[])
     UNION
     SELECT o.id FROM stop_observation o JOIN stops s ON s.id = o.downtime_id
     WHERE o.id = ANY ($5::uuid[])
       AND NOT EXISTS (SELECT 1 FROM asset_downtime own WHERE own.id = o.id)`,
    [
      row.id,
      row.asset_id,
      stopped_at,
      restarted_at,
      evidence.map(({ id }) => id),
    ],
  );
  const now = await failuresReceived(
    tx.client,
    rows.map(({ id }) => id),
  );
  return evidence.every(({ id, revision }) => {
    const answer = now.get(id);
    return answer !== undefined && failedRevision(answer) === revision;
  });
}

/** The stop as its reader may see it: a work order they can't open is left out. */
async function asAnswer(
  tx: ActorTx,
  result: { row: DowntimeRow } | DowntimeError,
): Promise<AnsweredDowntime | DowntimeError> {
  if ("error" in result) return result;
  const { row } = result;
  const { rows } = await tx.client.query<{ open: string | null }>(
    `SELECT ${openStopOrder("d")} AS open FROM asset_downtime d WHERE d.id = $1`,
    [row.id],
  );
  const view = assetDowntimeOf({
    ...row,
    work_order_id: rows[0]?.open ?? null,
    stopped_at: row.stopped_at.toISOString(),
    restarted_at: row.restarted_at?.toISOString() ?? null,
  });
  if (!view) throw new Error("Downtime writer returned an invalid record");
  return view;
}

export function createDowntimeService(pool: Pool) {
  return {
    record(
      person: string,
      site: string,
      id: string,
      input: NewAssetDowntime,
    ): Promise<AnsweredDowntime | DowntimeError> {
      return withActor(pool, person, async (tx) =>
        asAnswer(tx, await insertAssetDowntime(tx, person, site, id, input)),
      );
    },
    command(
      person: string,
      id: string,
      command: DowntimeCommand,
    ): Promise<AnsweredDowntime | DowntimeError> {
      return withActor(pool, person, async (tx) =>
        asAnswer(tx, await applyDowntimeCommand(tx, person, id, command)),
      );
    },
    /** Every stop of a machine, latest first, for anyone who reads its site. */
    async history(
      person: string,
      asset: string,
    ): Promise<{ stops: AssetStop[] } | DowntimeError> {
      const place = await pool.query<{ site_id: string }>(
        `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
         WHERE a.id = $2 AND a.deleted_at IS NULL AND a.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [person, asset],
      );
      const site = place.rows[0]?.site_id;
      if (!site || !mayDo(await rolesAt(pool, person, site), "readSiteRecords"))
        return { error: "not_found" };
      const { rows } = await pool.query<
        DowntimeRow & {
          also_reported: StopAccount[];
          recorded_by: string | null;
          order_id: string | null;
          order_code: string | null;
          order_title: string | null;
        }
      >(
        `SELECT d.*, ${ACCOUNTS} AS also_reported, p.name AS recorded_by, w.id AS order_id,
           w.code AS order_code, w.title AS order_title
         FROM asset_downtime d
           LEFT JOIN person p ON p.id::text = d.created_by
           LEFT JOIN work_order w ON w.id = ${openStopOrder("d")}
         WHERE d.asset_id = $1 AND d.site_id = $2 AND d.deleted_at IS NULL
         ORDER BY d.stopped_at DESC, d.id`,
        [asset, site],
      );
      return {
        stops: rows.map((row) => ({
          id: row.id,
          site_id: row.site_id,
          asset_id: row.asset_id,
          work_order_id: row.order_id,
          stopped_at: row.stopped_at.toISOString(),
          restarted_at: row.restarted_at?.toISOString() ?? null,
          planned: row.planned,
          start_uncertain: row.start_uncertain,
          stop_reason: row.stop_reason,
          failed: row.failed,
          component: row.component,
          answered: answerStampsOf(row.answered),
          also_reported: row.also_reported,
          version: row.version,
          work_order: row.order_id
            ? {
                id: row.order_id,
                code: row.order_code,
                title: row.order_title ?? "",
              }
            : null,
          recorded_by: row.recorded_by,
          reached_at: row.created_at.toISOString(),
        })),
      };
    },
  };
}
