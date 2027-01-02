import { createHash } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  askForHandover,
  checkReportHandover,
  currentHandoverRun,
  parseReportReaderFilters,
  parseSavedReportHandover,
  type ReportHandoverDecision,
  type ReportHandoverDraft,
  type ReportHandoverEntry,
  type ReportHandoverFigure,
  type ReportHandoverRun,
  type ReportHandoverStatement,
  readHandoverAnswer,
  type SavedReportHandover,
  type SaveReportHandover,
} from "@hum/session";
import { parseReportDates } from "@hum/session/report-period";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import {
  type AiGateway,
  type AiSendResult,
  aiSwitchedOffSql,
  stillUsable,
} from "./ai.ts";
import { pmShared } from "./pms.ts";
import { shareReports } from "./report-access.ts";
import {
  brokenConstraint,
  currentHomeDefinition,
  currentReportDefinitions,
} from "./report-builder.ts";
import type { ReportRunsService } from "./report-runs.ts";

const { readablePmSite } = pmShared;

/** A handover asks which figures to cite, a question with linked sources. */
const FEATURE = "ask_hum";

type Db = Pool | PoolClient;

export interface ReportHandoverRefusal {
  error:
    | "not_found"
    | "changed"
    | "run_not_ready"
    /** The run isn't evidence for a line to confirm or edit. */
    | "unsupported_figure";
}

const NOT_FOUND: ReportHandoverRefusal = { error: "not_found" };
const CHANGED: ReportHandoverRefusal = { error: "changed" };
const RUN_NOT_READY: ReportHandoverRefusal = { error: "run_not_ready" };
const UNSUPPORTED: ReportHandoverRefusal = { error: "unsupported_figure" };

export type ReportHandoversService = ReturnType<typeof createReportHandovers>;

type NoDraft = Extract<ReportHandoverDraft, { handover: null }>;
const none = (reason: NoDraft["reason"]): NoDraft => ({
  handover: null,
  reason,
});

const unsent = (answer: Exclude<AiSendResult, { sent: true }>) =>
  none(
    answer.reason === "site_off" || answer.reason === "feature_off"
      ? "ai_off"
      : "unavailable",
  );

function chosenFrom(
  answer: AiSendResult,
  run: ReportHandoverRun,
): ReportHandoverFigure[] | NoDraft {
  if (!answer.sent) return unsent(answer);
  const chosen =
    answer.status >= 200 && answer.status < 300
      ? readHandoverAnswer(answer.body, run)
      : null;
  if (!chosen) return none("unavailable");
  return chosen.length > 0 ? chosen : none("no_figures");
}

interface Row {
  id: string;
  report_id: string | null;
  commentary: string | null;
  version: number;
  removed: boolean;
}

interface LineRow {
  id: string;
  place: number;
  run: string;
  figure: Omit<ReportHandoverFigure, "run">;
  decision: "drafted" | ReportHandoverDecision["decision"];
  note: string | null;
  /** AI is switched off here, and nobody decided this line while it was on. */
  hidden: boolean;
}

/** Whether the person may open this site's report now; one never saved is their own. */
async function reportOpen(
  db: Db,
  person: string,
  site: string,
  report: string | null,
): Promise<boolean> {
  if (report === null) return true;
  const found = await db.query(
    `SELECT 1 FROM report WHERE id = $1 AND site_id = $2
       AND hum_report_access(id, $3) IS NOT NULL`,
    [report, site, person],
  );
  return found.rowCount === 1;
}

async function ownRow(
  db: Db,
  person: string,
  site: string,
  id: string,
): Promise<Row | null> {
  const { rows } = await db.query<Row>(
    `SELECT id, report_id, commentary, version, deleted_at IS NOT NULL AS removed
     FROM report_handover
     WHERE id = $1 AND site_id = $2 AND person_id = $3`,
    [id, site, person],
  );
  const row = rows[0];
  return row && (await reportOpen(db, person, site, row.report_id))
    ? row
    : null;
}

type LineWithDraftedGroup = LineRow & { drafted_group: string | null };

function restoreMissingWholeFigureGrouping({
  drafted_group,
  ...line
}: LineWithDraftedGroup): LineRow {
  const { figure } = line;
  if (figure.group !== null || figure.evidence.grouping !== null) return line;
  const evidence = { ...figure.evidence, grouping: drafted_group };
  return { ...line, figure: { ...figure, evidence } };
}

async function linesOf(db: Db, handover: string): Promise<LineRow[]> {
  const { rows } = await db.query<LineWithDraftedGroup>(
    `SELECT l.id, l.place, l.run_id AS run, l.figure, l.decision, l.note,
       l.decision = 'drafted' AND ${aiSwitchedOffSql("l.site_id", FEATURE)} AS hidden,
       (SELECT c.chart ->> 'group'
        FROM report_run r,
          jsonb_array_elements(r.definition -> 'charts') AS c(chart)
        WHERE r.id = l.run_id AND c.chart ->> 'id' = l.figure ->> 'chart'
       ) AS drafted_group
     FROM report_handover_line l WHERE l.handover_id = $1 ORDER BY l.place`,
    [handover],
  );
  return rows.map(restoreMissingWholeFigureGrouping);
}

const statementsOf = (lines: readonly LineRow[]): ReportHandoverStatement[] =>
  lines.flatMap(({ id, run, figure, decision, note }) =>
    decision === "rejected" ? [] : [{ id, ...figure, run, decision, note }],
  );

/** The lines that show now: one only the AI chose waits, kept, while AI is off. */
const shown = (lines: readonly LineRow[]) =>
  lines.filter(({ hidden }) => !hidden);

const savedOf = (
  row: Row,
  lines: readonly LineRow[],
  run: ReportHandoverRun | null,
): SavedReportHandover =>
  parseSavedReportHandover({
    id: row.id,
    revision: row.version,
    ...checkReportHandover(
      {
        report_id: row.report_id,
        summary: statementsOf(shown(lines)),
        withheld: [],
        commentary: row.commentary,
      },
      run,
    ),
  });

/**
 * The run as evidence for the report, or the person's Home, as it is now. A
 * definition never saved has only its run.
 */
async function asReportNow(
  db: Db,
  person: string,
  site: string,
  report: string | null,
  run: ReportHandoverRun,
): Promise<ReportHandoverRun> {
  const { rows } = await db.query<{
    from_home: boolean;
    dates: unknown;
    reader_filters: unknown;
  }>(
    `SELECT from_home, definition -> 'dates' AS dates, reader_filters
     FROM report_run WHERE id = $1`,
    [run.id],
  );
  if (report === null)
    return rows[0]?.from_home
      ? currentHandoverRun(run, null, [
          await currentHomeDefinition(db, person, site),
        ])
      : run;
  const dates = rows[0]?.dates ?? null;
  const filters = rows[0]?.reader_filters ?? null;
  return currentHandoverRun(
    run,
    dates === null ? null : parseReportDates(dates),
    await currentReportDefinitions(
      db,
      person,
      site,
      report,
      filters === null ? null : parseReportReaderFilters(filters),
    ),
  );
}

/** Whether the person's handover, and its report, are open to them now. */
export async function handoverOpen(
  db: Db,
  person: string,
  site: string,
  id: string,
): Promise<boolean> {
  const row = await ownRow(db, person, site, id);
  return row !== null && !row.removed;
}

export interface CheckedHandover {
  handover: SavedReportHandover;
  /** The run without the charts its report no longer asks for. */
  run: ReportHandoverRun;
  /** Differs once a line, a decision, the words or what a line may show does. */
  digest: string;
}

/**
 * The person's handover as this run of its report supports it now; null when
 * it isn't open to them. The caller checks they may read the site and the run.
 */
export async function checkedHandover(
  db: Db,
  person: string,
  site: string,
  id: string,
  found: ReportHandoverRun,
): Promise<CheckedHandover | null> {
  const row = await ownRow(db, person, site, id);
  if (!row || row.removed || row.report_id !== found.report_id) return null;
  const run = await asReportNow(db, person, site, row.report_id, found);
  const handover = savedOf(row, await linesOf(db, id), run);
  const digest = createHash("sha256")
    .update(JSON.stringify(handover))
    .digest("hex");
  return { handover, run, digest };
}

/** Holds the person's run as it is until this transaction ends, if its results are still theirs to use. */
async function holdRun(
  client: PoolClient,
  person: string,
  site: string,
  run: string,
): Promise<boolean> {
  const held = await client.query(
    `SELECT 1 FROM report_run
     WHERE id = $1 AND site_id = $2 AND person_id = $3 AND state = 'ready'
       AND expires_at > statement_timestamp()
     FOR SHARE`,
    [run, site, person],
  );
  return held.rowCount === 1;
}

/**
 * A person's own handovers. Every call checks they may read the site, and the
 * handover's report, now; every line is checked against a run they can open.
 */
export function createReportHandovers({
  pool,
  runs,
  gateway,
}: {
  pool: Pool;
  runs: Pick<ReportRunsService, "read">;
  gateway: AiGateway;
}) {
  /** A finished run open to the person; one row each is enough, as figures count every row. */
  async function readyRun(
    person: string,
    site: string,
    id: string,
  ): Promise<ReportHandoverRun | ReportHandoverRefusal> {
    const read = await runs.read(person, site, id, 1);
    if ("error" in read) return NOT_FOUND;
    const { report_id, results } = read;
    return results ? { id, report_id, results } : RUN_NOT_READY;
  }

  async function checkedAgainst(
    person: string,
    site: string,
    id: string | null,
  ): Promise<{ run: ReportHandoverRun | null } | ReportHandoverRefusal> {
    if (id === null) return { run: null };
    const run = await readyRun(person, site, id);
    return "error" in run ? run : { run };
  }

  /** The person's handover and a run of the same report, both open to them now. */
  async function draftable(
    person: string,
    site: string,
    id: string,
    which: string,
  ) {
    const run = await readyRun(person, site, which);
    if ("error" in run) return run;
    const row = await ownRow(pool, person, site, id);
    if (!row || row.removed || row.report_id !== run.report_id)
      return NOT_FOUND;
    return {
      row,
      lines: await linesOf(pool, id),
      run: await asReportNow(pool, person, site, row.report_id, run),
    };
  }

  /** Changes the person's handover, holding it and every report behind it or the run it's checked against. */
  const change = <T>(
    person: string,
    site: string,
    id: string,
    report: string | null | undefined,
    against: string | null,
    use: (
      tx: ActorTx,
      held: HeldRoles,
      row: Row | null,
    ) => Promise<T | ReportHandoverRefusal>,
    /** Asked before anything is locked: an answer here changes nothing. */
    stop?: (client: PoolClient) => Promise<T | null>,
  ): Promise<T | ReportHandoverRefusal> =>
    withActor(pool, person, async (tx) => {
      const { client } = tx;
      const stopped = await stop?.(client);
      if (stopped) return stopped;
      const { rows } = await client.query<{ report_id: string | null }>(
        "SELECT report_id FROM report_handover WHERE id = $1 FOR UPDATE",
        [id],
      );
      const about = rows[0] ? rows[0].report_id : report;
      const pinned = await client.query<{ id: string }>(
        `SELECT unnest(home_report_ids) AS id FROM report_run
         WHERE id = $1 AND site_id = $2 AND person_id = $3`,
        [against, site, person],
      );
      const behind = pinned.rows.map((each) => each.id);
      await shareReports(client, about ? [about, ...behind] : behind);
      const held = await readablePmSite(client, person, site);
      if (!held) return NOT_FOUND;
      const row = await ownRow(client, person, site, id);
      if (rows[0] && !row) return NOT_FOUND;
      return use(tx, held, row);
    });

  return {
    /** Handovers to recover, on any device. */
    async list(
      person: string,
      site: string,
    ): Promise<{ handovers: ReportHandoverEntry[] } | ReportHandoverRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<{
        id: string;
        report_id: string | null;
        updated_at: Date;
      }>(
        `SELECT id, report_id, updated_at FROM report_handover
         WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
           AND (report_id IS NULL
             OR hum_report_access(report_id, $2) IS NOT NULL)
         ORDER BY updated_at DESC, id`,
        [site, person],
      );
      return {
        handovers: rows.map((row) => ({
          ...row,
          updated_at: row.updated_at.toISOString(),
        })),
      };
    },

    /** The handover as this run supports it; without one, no line shows. */
    async open(
      person: string,
      site: string,
      id: string,
      which: string | null,
    ): Promise<SavedReportHandover | ReportHandoverRefusal> {
      const checked = await checkedAgainst(person, site, which);
      if ("error" in checked) return checked;
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const row = await ownRow(pool, person, site, id);
      if (!row || row.removed) return NOT_FOUND;
      const run =
        checked.run &&
        (await asReportNow(pool, person, site, row.report_id, checked.run));
      return savedOf(row, await linesOf(pool, id), run);
    },

    /** Saves commentary and decisions; a repeat that already landed answers the same. */
    async save(
      person: string,
      site: string,
      id: string,
      input: SaveReportHandover,
    ): Promise<SavedReportHandover | ReportHandoverRefusal> {
      const checked = await checkedAgainst(person, site, input.run);
      if ("error" in checked) return checked;
      const { report_id, revision, commentary } = input;
      try {
        return await change<SavedReportHandover>(
          person,
          site,
          id,
          report_id,
          input.run,
          async (tx, held, row) => {
            const { client } = tx;
            if (row ? row.removed || row.report_id !== report_id : revision > 0)
              return NOT_FOUND;
            if (!row && !(await reportOpen(client, person, site, report_id)))
              return NOT_FOUND;
            const run =
              checked.run &&
              (await asReportNow(client, person, site, report_id, checked.run));
            const lines = row ? await linesOf(client, id) : [];
            const pending: ReportHandoverDecision[] = [];
            for (const made of input.decisions) {
              const line = lines.find((each) => each.id === made.line);
              if (!line) return NOT_FOUND;
              if (line.decision === made.decision && line.note === made.note)
                continue;
              if (line.decision === "rejected") return CHANGED;
              pending.push(made);
            }
            if (row && row.commentary === commentary && pending.length === 0)
              return savedOf(row, lines, run);
            if ((row?.version ?? 0) !== revision) return CHANGED;

            const kept = pending.filter((each) => each.decision !== "rejected");
            if (kept.length > 0) {
              if (!run || !(await holdRun(client, person, site, run.id)))
                return RUN_NOT_READY;
              const { withheld } = checkReportHandover(
                {
                  report_id,
                  summary: statementsOf(lines).filter(({ id }) =>
                    kept.some(({ line }) => line === id),
                  ),
                  withheld: [],
                  commentary: null,
                },
                run,
              );
              if (withheld.length > 0) return UNSUPPORTED;
            }

            await actAs(tx, held, "readSiteRecords");
            if (row)
              await updateRecord(tx, "report_handover", id, { commentary });
            else
              await createRecord(tx, "report_handover", {
                id,
                site_id: site,
                person_id: person,
                report_id,
                commentary,
              });
            for (const { line, decision, note } of pending)
              await updateRecord(tx, "report_handover_line", line, {
                decision,
                note,
                decided_run_id: decision === "rejected" ? null : run?.id,
              });
            const now = await ownRow(client, person, site, id);
            return now
              ? savedOf(now, await linesOf(client, id), run)
              : NOT_FOUND;
          },
        );
      } catch (err) {
        if (brokenConstraint(err) === "report_handover_pkey") return CHANGED;
        throw err;
      }
    },

    /** Removes it for good; a line nobody decided counts as rejected. */
    discard: (
      person: string,
      site: string,
      id: string,
    ): Promise<{ removed: true } | ReportHandoverRefusal> =>
      change<{ removed: true }>(
        person,
        site,
        id,
        undefined,
        null,
        async (tx, held, row) => {
          if (!row) return NOT_FOUND;
          if (row.removed) return { removed: true };
          await actAs(tx, held, "readSiteRecords");
          for (const { id: line, decision } of await linesOf(tx.client, id))
            if (decision === "drafted")
              await updateRecord(tx, "report_handover_line", line, {
                decision: "rejected",
              });
          await removeRecord(tx, "report_handover", id);
          return { removed: true };
        },
      ),

    /**
     * Has the AI choose the summary's figures and saves them as undecided
     * lines. While any line is left, it answers with those and asks nothing.
     */
    async draft(
      person: string,
      site: string,
      id: string,
      which: string,
    ): Promise<ReportHandoverDraft | ReportHandoverRefusal> {
      const asked = await draftable(person, site, id, which);
      if ("error" in asked) return asked;
      if (statementsOf(shown(asked.lines)).length > 0)
        return { handover: savedOf(asked.row, asked.lines, asked.run) };
      if (!(await gateway.ready(site, FEATURE))) return none("ai_off");
      const ask = askForHandover(asked.run.results ?? []);
      if (!ask) return none("no_figures");
      const answer = await gateway.send(site, FEATURE, ask);
      // The person may have lost the site or the report while the AI answered.
      const current = await draftable(person, site, id, which);
      if ("error" in current) return current;
      // Refs number the figures that were sent, whatever the report asks now.
      const chosen = chosenFrom(answer, asked.run);
      if ("handover" in chosen) return chosen;
      return change<ReportHandoverDraft>(
        person,
        site,
        id,
        undefined,
        which,
        async (tx, held, row) => {
          if (!row || row.removed) return NOT_FOUND;
          const run = await asReportNow(
            tx.client,
            person,
            site,
            row.report_id,
            current.run,
          );
          const lines = await linesOf(tx.client, id);
          if (statementsOf(lines).length === 0) {
            const still = chosen.filter((figure) =>
              run.results?.some(({ chart }) => chart.id === figure.chart),
            );
            if (still.length === 0) return none("no_figures");
            if (!(await holdRun(tx.client, person, site, run.id)))
              return RUN_NOT_READY;
            await actAs(tx, held, "readSiteRecords");
            const last = lines.at(-1)?.place ?? 0;
            for (const [at, { run: run_id, ...figure }] of still.entries())
              await createRecord(tx, "report_handover_line", {
                site_id: site,
                person_id: person,
                handover_id: id,
                place: last + at + 1,
                run_id,
                figure: JSON.stringify(figure),
              });
          }
          return {
            handover: savedOf(row, await linesOf(tx.client, id), run),
          };
        },
        async (client) => {
          const usable = await stillUsable(answer, client);
          return usable.sent ? null : unsent(usable);
        },
      );
    },
  };
}
