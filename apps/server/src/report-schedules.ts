import { randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  nextReportRun,
  parseReportCadence,
  type ReportDeliveries,
  type ReportDelivery,
  type ReportDeliverySkip,
  type ReportDeliveryState,
  type ReportDependent,
  type ReportRecipientPreview,
  type ReportRefusal,
  type ReportResult,
  type ReportSchedule,
  type ReportSchedulePause,
  type ReportSchedulePreview,
  type ReportScheduleSettings,
  reportEvidenceText,
  reportLink,
  reportScheduleText,
  type SaveReportSchedule,
  sharedReportResults,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import type { AccountMail } from "./account-mail.ts";
import {
  enqueueMail,
  lockSiteMail,
  type MailMessage,
  REQUEUEABLE_MAIL,
  requeueFailedMail,
} from "./mail-delivery.ts";
import type { DueMail } from "./mail-dispatch.ts";
import { reportEmail } from "./mail-templates.ts";
import { pmShared } from "./pms.ts";
import { siteHasMail } from "./push-rules.ts";
import { openReport, shareReports } from "./report-access.ts";
import {
  ACCESS_REFUSED,
  CHANGED,
  type Db,
  lockReport,
  NOT_FOUND,
  reportToRun,
} from "./report-builder.ts";
import type { ReportRunsService } from "./report-runs.ts";
import type { ReportDependentSource } from "./report-trash.ts";

const { readablePmSite } = pmShared;

const REPORTS_ACTOR = "system:reports";
const MAX_SUMMARY = 1000;
const SUMMARY_TIMEOUT_MS = 20_000;

const PERSON_NOT_HERE: ReportRefusal = { error: "person_not_here" };
const PAUSED: ReportRefusal = { error: "schedule_paused" };
const NOT_RETRYABLE: ReportRefusal = { error: "not_retryable" };

/**
 * Writes a short summary of these results, and of nothing else; null for none.
 * It must end when `signal` aborts: waiting mail goes out after it.
 */
export type ReportSummariser = (
  ask: { siteId: string; name: string; results: ReportResult[] },
  signal: AbortSignal,
) => Promise<string | null>;

export type ReportSchedulesService = ReturnType<typeof createReportSchedules>;

interface Row {
  id: string;
  report_id: string;
  version: number;
  cadence: unknown;
  run_time: string;
  recipient_ids: string[];
  ai_summary: boolean;
  next_run_at: Date | null;
  paused: ReportSchedulePause | null;
  time_zone: string;
}

const SCHEDULES = `SELECT s.id, s.report_id, s.version, s.cadence, s.run_time,
    s.recipient_ids, s.ai_summary, s.next_run_at, s.paused, t.time_zone
  FROM report_schedule s JOIN site t ON t.id = s.site_id
  WHERE s.deleted_at IS NULL`;

const scheduleOf = (row: Row): ReportSchedule => ({
  id: row.id,
  report_id: row.report_id,
  revision: row.version,
  cadence: parseReportCadence(row.cadence),
  time: row.run_time,
  recipient_ids: row.recipient_ids,
  ai_summary: row.ai_summary,
  time_zone: row.time_zone,
  next_run_at: row.next_run_at?.toISOString() ?? null,
  paused: row.paused,
});

const settingsText = (settings: ReportScheduleSettings) =>
  JSON.stringify([
    settings.cadence,
    settings.time,
    settings.recipient_ids,
    settings.ai_summary,
  ]);

async function lockedSchedule(
  client: PoolClient,
  id: string,
): Promise<ReportSchedule | null> {
  const { rows } = await client.query<Row>(
    `${SCHEDULES} AND s.id = $1 FOR UPDATE OF s`,
    [id],
  );
  return rows[0] ? scheduleOf(rows[0]) : null;
}

async function schedulesOfReport(
  db: Db,
  report: string,
): Promise<ReportSchedule[]> {
  const { rows } = await db.query<Row>(
    `${SCHEDULES} AND s.report_id = $1 ORDER BY s.created_at, s.id`,
    [report],
  );
  return rows.map(scheduleOf);
}

/** Every schedule of a report. Deleting the report pauses those left alone. */
export const scheduledReports: ReportDependentSource = {
  kind: "schedule",
  find: async (db, { report }) =>
    (await schedulesOfReport(db, report.id)).map(
      (schedule): Omit<ReportDependent, "kind"> => ({
        id: schedule.id,
        name: reportScheduleText(schedule),
        actions: ["leave", "remove"],
      }),
    ),
  async settle(tx, _use, choices) {
    for (const { id } of choices) {
      const schedule = await lockedSchedule(tx.client, id);
      if (!schedule) return CHANGED;
      await removeRecord(tx, "report_schedule", id, {
        paused: schedule.paused ?? "report_deleted",
        next_run_at: null,
      });
    }
    return null;
  },
};

interface Recipient {
  id: string;
  name: string;
  email: string | null;
  reads: boolean;
}

/** Who these people are, and whether each may open the report now. */
async function recipientsOf(
  db: Db,
  site: string,
  report: string,
  people: readonly string[],
): Promise<Map<string, Recipient>> {
  const { rows } = await db.query<Recipient>(
    `SELECT p.id, p.name, l.email,
       hum_reads_site($1, p.id) AND hum_report_access($2, p.id) IS NOT NULL AS reads
     FROM person p
     LEFT JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
     WHERE p.id = ANY($3::uuid[])`,
    [site, report, people],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

interface Letter {
  site_id: string;
  report_id: string;
  sender_id: string;
  sender_name: string;
  report_name: string;
  site_name: string;
  organisation_name: string;
  ai_summary: boolean;
  settings: string;
  /** Why the schedule may no longer run. */
  lost: Extract<ReportSchedulePause, "report_deleted" | "owner_lost"> | null;
}

type SummaryScope = Pick<Letter, "site_id" | "report_id" | "sender_id">;

const LETTER = `s.site_id, s.report_id, s.sender_id, s.ai_summary,
  jsonb_build_array(s.sender_id, s.cadence, s.run_time, s.recipient_ids,
    s.ai_summary)::text AS settings,
  p.name AS sender_name, r.name AS report_name, t.name AS site_name,
  o.name AS organisation_name,
  CASE WHEN r.deleted_at IS NOT NULL THEN 'report_deleted'
       WHEN r.person_id <> s.sender_id
         OR NOT hum_reads_site(s.site_id, s.sender_id) THEN 'owner_lost'
  END AS lost`;
const LETTER_JOINS = `JOIN report r ON r.id = s.report_id
  JOIN person p ON p.id = s.sender_id
  JOIN site t ON t.id = s.site_id
  JOIN organisation o ON o.id = t.organisation_id`;

async function letterOf(db: Db, schedule: string): Promise<Letter | null> {
  const { rows } = await db.query<Letter>(
    `SELECT ${LETTER} FROM report_schedule s ${LETTER_JOINS} WHERE s.id = $1`,
    [schedule],
  );
  return rows[0] ?? null;
}

const summaryAuthoritySql = (sender: string, recipient: string) =>
  `CASE WHEN r.deleted_at IS NULL
      AND hum_reads_site(r.site_id, ${sender})
      AND hum_reads_site(r.site_id, ${recipient})
    THEN jsonb_build_array(r.version,
      (SELECT jsonb_build_array(a.id, a.version) FROM site_ai_setting a
       WHERE a.site_id = r.site_id AND a.deleted_at IS NULL),
      (SELECT c.labour_cost_open FROM site_labour_setting c
       WHERE c.site_id = r.site_id AND c.deleted_at IS NULL),
      hum_person_roles_at(${sender}, r.site_id),
      hum_person_roles_at(${recipient}, r.site_id))::text END`;

async function summaryAuthority(
  db: Db,
  { report_id: report, sender_id: sender }: SummaryScope,
  recipient: string,
): Promise<string | null> {
  const { rows } = await db.query<{ authority: string | null }>(
    `SELECT ${summaryAuthoritySql("$2::uuid", "$3::uuid")} AS authority
     FROM report r WHERE r.id = $1`,
    [report, sender, recipient],
  );
  return rows[0]?.authority ?? null;
}

const messageOf = (
  letter: Letter,
  publicUrl: string,
  aiSummary: string | null,
): MailMessage =>
  reportEmail({
    organisationName: letter.organisation_name,
    siteName: letter.site_name,
    reportName: letter.report_name,
    senderName: letter.sender_name,
    reportUrl: reportLink(publicUrl, letter.site_id, letter.report_id),
    aiSummary,
  });

const MAY_STILL_SEND = `NOT m.may_have_left
  AND s.paused IS NULL AND s.deleted_at IS NULL
  AND r.deleted_at IS NULL AND r.person_id = s.sender_id
  AND hum_reads_site(s.site_id, s.sender_id)
  AND d.person_id = ANY(s.recipient_ids)
  AND hum_reads_site(s.site_id, d.person_id)
  AND hum_report_access(r.id, d.person_id) IS NOT NULL
  AND EXISTS (SELECT 1 FROM login l WHERE l.person_id = d.person_id
    AND l.deleted_at IS NULL AND l.email = m.recipient_address)`;

/**
 * Asked before a retry and just before each send: the schedule still runs for
 * its owner, and this person is still on it, may still open the report and
 * signs in with the address it was queued for. An email that may have arrived
 * never goes again.
 */
export async function reportMailLive(
  db: Db,
  mail: Pick<DueMail, "id" | "record_id">,
): Promise<boolean> {
  await db.query(
    `SELECT 1 FROM report r JOIN report_schedule s ON s.report_id = r.id
     WHERE s.id = $1 FOR SHARE OF r`,
    [mail.record_id],
  );
  const live = await db.query(
    `SELECT 1 FROM report_delivery d
     JOIN mail_delivery m ON m.id = d.id
     JOIN report_schedule s ON s.id = d.schedule_id
     JOIN report r ON r.id = s.report_id
     WHERE d.id = $1 AND ${MAY_STILL_SEND}`,
    [mail.id],
  );
  return (live.rowCount ?? 0) > 0;
}

// One statement, so a change committed between two checks can't slip past both.
// It locks no account: account mail locks a person before the site's mail.
async function letterAtClaim(
  db: PoolClient,
  delivery: string,
): Promise<(Letter & { authority: string | null }) | null> {
  const { rows } = await db.query<Letter & { authority: string | null }>(
    `SELECT ${LETTER},
       ${summaryAuthoritySql("s.sender_id", "d.person_id")} AS authority
     FROM report_delivery d
     JOIN mail_delivery m ON m.id = d.id
     JOIN report_schedule s ON s.id = d.schedule_id
     ${LETTER_JOINS}
     WHERE d.id = $1 AND ${MAY_STILL_SEND}`,
    [delivery],
  );
  return rows[0] ?? null;
}

function usableSummary(text: string | null): string | null {
  const summary = text?.replace(/\s+/g, " ").trim() ?? "";
  return summary.length > 0 && summary.length <= MAX_SUMMARY ? summary : null;
}

/**
 * Emails a live report's link on a schedule. Only the report's owner sets one
 * up; each run and each send checks everyone's rights again.
 */
export function createReportSchedules({
  pool,
  live,
  mail,
  summarise = null,
  now = Date.now,
}: {
  pool: Pool;
  live: ReportRunsService["live"];
  /** Without it, runs are recorded and nothing is queued. */
  mail: AccountMail | null;
  /** Without it, emails and previews carry no summary. */
  summarise?: ReportSummariser | null;
  now?: () => number;
}) {
  /**
   * Holds the person's account first, as an account email does, then the site's
   * mail and the report, as a run does. Access is read once all are held.
   */
  function asOwner<T extends object>(
    person: string,
    site: string,
    report: string,
    use: (tx: ActorTx, held: HeldRoles) => Promise<T | ReportRefusal>,
  ): Promise<T | ReportRefusal> {
    return withActor(pool, person, async (tx) => {
      const { client } = tx;
      await client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
        person,
      ]);
      await lockSiteMail(client, site);
      await lockReport(client, report);
      const held = await readablePmSite(client, person, site);
      if (!held) return NOT_FOUND;
      const open = await openReport(client, person, site, report);
      if (!open) return NOT_FOUND;
      return open.access === "owner" ? use(tx, held) : ACCESS_REFUSED;
    });
  }

  const nextRun = (settings: ReportScheduleSettings, timeZone: string) =>
    nextReportRun(settings, timeZone, new Date(now()));

  async function siteZone(db: Db, site: string): Promise<string> {
    const { rows } = await db.query<{ time_zone: string }>(
      "SELECT time_zone FROM site WHERE id = $1",
      [site],
    );
    if (!rows[0]) throw new Error("A readable site has a time zone.");
    return rows[0].time_zone;
  }

  async function sharedNow(
    { site_id: site, report_id: report, sender_id: sender }: SummaryScope,
    recipient: string,
  ): Promise<{ name: string; results: ReportResult[] } | null> {
    const plan = await withActor(pool, recipient, async ({ client }) =>
      (await readablePmSite(client, recipient, site))
        ? reportToRun(client, recipient, site, {
            kind: "report",
            report_id: report,
            view_id: null,
          })
        : NOT_FOUND,
    );
    if ("error" in plan) return null;
    const mine = await live(sender, site, plan.definition);
    const theirs = await live(recipient, site, plan.definition);
    return (
      mine &&
      theirs && { name: plan.name, results: sharedReportResults(mine, theirs) }
    );
  }

  /**
   * A summary of only what both people see now. Left out when there is none,
   * when it fails, or when that data changed while it was written. `written`
   * keeps one preview from asking twice about the same data.
   */
  async function summaryFor(
    scope: SummaryScope,
    recipient: string,
    written = new Map<string, Promise<string | null>>(),
  ): Promise<string | null> {
    if (!summarise) return null;
    try {
      const shared = await sharedNow(scope, recipient);
      if (!shared || shared.results.length === 0) return null;
      const evidence = reportEvidenceText(shared.results);
      const writing =
        written.get(evidence) ??
        summarise(
          { siteId: scope.site_id, ...shared },
          AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
        );
      written.set(evidence, writing);
      const summary = usableSummary(await writing);
      if (summary === null) return null;
      const after = await sharedNow(scope, recipient);
      return after && reportEvidenceText(after.results) === evidence
        ? summary
        : null;
    } catch (err) {
      console.error(
        "could not summarise a scheduled report:",
        err instanceof Error ? err.message : err,
      );
      return null;
    }
  }

  async function deliveriesOf(
    db: Db,
    schedule: string,
  ): Promise<ReportDeliveries> {
    const { rows } = await db.query<
      Omit<ReportDelivery, "run_at" | "last_attempt_at"> & {
        run_at: Date;
        last_attempt_at: Date | null;
        state: ReportDeliveryState;
      }
    >(
      `SELECT d.id, d.person_id, p.name, d.run_at, m.last_attempt_at, d.skipped,
         $2 AND EXISTS (SELECT FROM (${REQUEUEABLE_MAIL}) f WHERE f.id = m.id)
           AND ${MAY_STILL_SEND} AS retryable,
         CASE WHEN m.outcome = 'delivered' THEN 'delivered'
              WHEN m.outcome IN ('failed', 'not_sent') THEN 'failed'
              WHEN m.outcome = 'sent' OR q.next_attempt_at IS NOT NULL THEN 'waiting'
              ELSE 'skipped' END AS state
       FROM report_delivery d
       JOIN report_schedule s ON s.id = d.schedule_id
       JOIN report r ON r.id = s.report_id
       JOIN person p ON p.id = d.person_id
       LEFT JOIN mail_delivery m ON m.id = d.id
       LEFT JOIN mail_queue q ON q.delivery_id = d.id
       WHERE d.schedule_id = $1 AND d.created_at >= now() - interval '90 days'
       ORDER BY d.run_at DESC, lower(p.name), d.id LIMIT 500`,
      [schedule, mail !== null],
    );
    const found: ReportDeliveries = {
      delivered: [],
      failed: [],
      waiting: [],
      skipped: [],
    };
    for (const { state, run_at, last_attempt_at, ...row } of rows)
      found[state].push({
        ...row,
        run_at: run_at.toISOString(),
        last_attempt_at: last_attempt_at?.toISOString() ?? null,
      });
    return found;
  }

  /** Changes one schedule of the person's report; `change` null leaves it as it is. */
  const changeSchedule = (
    person: string,
    site: string,
    report: string,
    id: string,
    change: (schedule: ReportSchedule) => Record<string, unknown> | null,
  ) =>
    asOwner(person, site, report, async (tx, held) => {
      const schedule = await lockedSchedule(tx.client, id);
      if (schedule?.report_id !== report) return NOT_FOUND;
      const fields = change(schedule);
      if (!fields) return schedule;
      await actAs(tx, held, "readSiteRecords");
      await updateRecord(tx, "report_schedule", id, fields);
      return (await lockedSchedule(tx.client, id)) ?? NOT_FOUND;
    });

  /** One due run: queues each person's email once, then sets the next run. */
  async function run(due: { id: string; site_id: string; report_id: string }) {
    await withActor(pool, REPORTS_ACTOR, async (tx) => {
      const { client } = tx;
      await client.query("SELECT set_config('hum.source', 'hum', true)");
      await lockSiteMail(client, due.site_id);
      await shareReports(client, [due.report_id]);
      const schedule = await lockedSchedule(client, due.id);
      const at = schedule?.next_run_at;
      if (!schedule || !at || Date.parse(at) > now()) return;
      const letter = await letterOf(client, due.id);
      if (!letter) return;
      if (letter.lost) {
        await updateRecord(tx, "report_schedule", due.id, {
          paused: letter.lost,
          next_run_at: null,
        });
        return;
      }
      const sending = (await siteHasMail(client, due.site_id)) ? mail : null;
      const people = await recipientsOf(
        client,
        due.site_id,
        due.report_id,
        schedule.recipient_ids,
      );
      for (const person of schedule.recipient_ids) {
        const to = people.get(person);
        const skipped: ReportDeliverySkip | null = !to?.reads
          ? "no_access"
          : !to.email
            ? "no_email"
            : sending
              ? null
              : "no_mail";
        const id = randomUUID();
        await createRecord(tx, "report_delivery", {
          id,
          site_id: due.site_id,
          schedule_id: due.id,
          person_id: person,
          run_at: at,
          skipped,
        });
        if (skipped === null && sending && to?.email)
          await enqueueMail(client, sending.secretKey, {
            id,
            siteId: due.site_id,
            event: "report_schedule",
            record: { table: "report_schedule", id: due.id },
            recipientPersonId: person,
            recipientAddress: to.email,
            message: messageOf(letter, sending.publicUrl, null),
          });
      }
      await updateRecord(tx, "report_schedule", due.id, {
        next_run_at: nextRun(schedule, schedule.time_zone),
      });
    });
  }

  return {
    list: (person: string, site: string, report: string) =>
      asOwner(person, site, report, async ({ client }) => ({
        schedules: await schedulesOfReport(client, report),
      })),

    /** What these settings would send now. Saves and sends nothing. */
    async preview(
      person: string,
      site: string,
      report: string,
      settings: ReportScheduleSettings,
    ): Promise<ReportSchedulePreview | ReportRefusal> {
      const scope = { site_id: site, report_id: report, sender_id: person };
      const look = () =>
        asOwner(person, site, report, async ({ client }) => {
          const people = await recipientsOf(
            client,
            site,
            report,
            settings.recipient_ids,
          );
          const authority = new Map<string, string>();
          if (settings.ai_summary)
            for (const { id, reads, email } of people.values()) {
              if (!reads || !email) continue;
              const held = await summaryAuthority(client, scope, id);
              if (held !== null) authority.set(id, held);
            }
          return {
            people,
            authority,
            time_zone: await siteZone(client, site),
            mail_ready: mail !== null && (await siteHasMail(client, site)),
          };
        });
      const before = await look();
      if ("error" in before) return before;
      const written = new Map<string, Promise<string | null>>();
      const summaries = new Map<string, string | null>();
      for (const id of before.authority.keys())
        summaries.set(id, await summaryFor(scope, id, written));
      const found = summaries.size > 0 ? await look() : before;
      if ("error" in found) return found;
      const { people, authority, time_zone, mail_ready } = found;
      const recipients = settings.recipient_ids.map(
        (id): ReportRecipientPreview => {
          const to = people.get(id);
          if (!to?.reads)
            return {
              person_id: id,
              name: null,
              state: "no_access",
              summary: null,
            };
          const held = authority.get(id);
          const stands =
            held !== undefined && held === before.authority.get(id);
          return {
            person_id: id,
            name: to.name,
            state: to.email ? "ready" : "no_email",
            summary: stands ? (summaries.get(id) ?? null) : null,
          };
        },
      );
      return {
        next_run_at: nextRun(settings, time_zone).toISOString(),
        time_zone,
        mail_ready,
        recipients,
      };
    },

    /** Creates or edits a schedule; editing a paused one leaves it paused. */
    save: (
      person: string,
      site: string,
      report: string,
      id: string,
      input: SaveReportSchedule,
    ) =>
      asOwner(person, site, report, async (tx, held) => {
        const { client } = tx;
        const current = await lockedSchedule(client, id);
        if (current ? current.report_id !== report : input.revision > 0)
          return NOT_FOUND;
        if (!current) {
          const removed = await client.query(
            "SELECT 1 FROM report_schedule WHERE id = $1",
            [id],
          );
          if (removed.rowCount) return NOT_FOUND;
        }
        if (current && settingsText(current) === settingsText(input))
          return current;
        if ((current?.revision ?? 0) !== input.revision) return CHANGED;
        const people = await recipientsOf(
          client,
          site,
          report,
          input.recipient_ids,
        );
        if (!input.recipient_ids.every((each) => people.get(each)?.reads))
          return PERSON_NOT_HERE;
        await actAs(tx, held, "readSiteRecords");
        const fields = {
          cadence: JSON.stringify(input.cadence),
          run_time: input.time,
          recipient_ids: input.recipient_ids,
          ai_summary: input.ai_summary,
          next_run_at: current?.paused
            ? null
            : nextRun(input, await siteZone(client, site)),
        };
        if (current) await updateRecord(tx, "report_schedule", id, fields);
        else
          await createRecord(tx, "report_schedule", {
            id,
            site_id: site,
            report_id: report,
            sender_id: person,
            ...fields,
          });
        return (await lockedSchedule(client, id)) ?? NOT_FOUND;
      }),

    pause: (person: string, site: string, report: string, id: string) =>
      changeSchedule(person, site, report, id, ({ paused }) =>
        paused ? null : { paused: "person", next_run_at: null },
      ),

    /** Starts it again as the report's owner now, from the next run on. */
    resume: (person: string, site: string, report: string, id: string) =>
      changeSchedule(person, site, report, id, (schedule) =>
        schedule.paused
          ? {
              paused: null,
              sender_id: person,
              next_run_at: nextRun(schedule, schedule.time_zone),
            }
          : null,
      ),

    deliveries: (person: string, site: string, report: string, id: string) =>
      asOwner(person, site, report, async ({ client }) => {
        const schedule = await lockedSchedule(client, id);
        return schedule?.report_id === report
          ? deliveriesOf(client, id)
          : NOT_FOUND;
      }),

    /**
     * Sends one failed email again, unless it may already have arrived or its
     * person may no longer get it.
     */
    retry: (
      person: string,
      site: string,
      report: string,
      id: string,
      delivery: string,
    ) =>
      asOwner(person, site, report, async (tx, held) => {
        const { client } = tx;
        const schedule = await lockedSchedule(client, id);
        const letter = await letterOf(client, id);
        const known = await client.query(
          "SELECT 1 FROM report_delivery WHERE id = $1 AND schedule_id = $2",
          [delivery, id],
        );
        if (schedule?.report_id !== report || !letter || !known.rowCount)
          return NOT_FOUND;
        if (schedule.paused) return PAUSED;
        if (!(await reportMailLive(client, { id: delivery, record_id: id })))
          return NOT_RETRYABLE;
        const queued =
          mail &&
          (await requeueFailedMail(client, mail.secretKey, {
            id: delivery,
            siteId: site,
            message: messageOf(letter, mail.publicUrl, null),
          }));
        if (!queued) return NOT_RETRYABLE;
        await actAs(tx, held, "readSiteRecords");
        await updateRecord(tx, "report_delivery", delivery, {
          retried_at: new Date(now()),
        });
        return deliveriesOf(client, id);
      }),

    /** Runs every schedule that is due; one missed for days runs once. */
    async sweep(): Promise<void> {
      const { rows } = await pool.query<Parameters<typeof run>[0]>(
        `SELECT id, site_id, report_id FROM report_schedule
         WHERE next_run_at <= $1 AND deleted_at IS NULL
         ORDER BY next_run_at, id`,
        [new Date(now())],
      );
      for (const due of rows)
        await run(due).catch((err) =>
          console.error("could not run a report schedule:", err),
        );
    },

    /**
     * This attempt's email, from what the recipient and sender see now. The
     * claim finishes it: refused once the email may not go, and without the
     * summary if what allowed that has changed.
     */
    async compose(
      due: DueMail,
    ): Promise<((db: PoolClient) => Promise<MailMessage | "refused">) | null> {
      const { event, record_id, recipient_person_id: recipient } = due;
      if (event !== "report_schedule" || !record_id || !recipient || !mail)
        return null;
      const { publicUrl } = mail;
      const letter = (await reportMailLive(pool, due))
        ? await letterOf(pool, record_id)
        : null;
      const authority = letter?.ai_summary
        ? await summaryAuthority(pool, letter, recipient)
        : null;
      const summary =
        letter && authority !== null
          ? await summaryFor(letter, recipient)
          : null;
      return async (db) => {
        const current = await letterAtClaim(db, due.id);
        if (!current) return "refused";
        const stands =
          authority !== null &&
          current.authority === authority &&
          current.settings === letter?.settings;
        return messageOf(current, publicUrl, stands ? summary : null);
      };
    },
  };
}
