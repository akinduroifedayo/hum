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
  parseSavedReportHandover,
  type ReportHandoverDecision,
  type ReportHandoverDraft,
  type ReportHandoverEntry,
  type ReportHandoverFigure,
  type ReportHandoverStatement,
  type ReportResult,
  readHandoverAnswer,
  type SavedReportHandover,
  type SaveReportHandover,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import type { AiGateway, AiSendResult } from "./ai.ts";
import { pmShared } from "./pms.ts";
import { brokenConstraint, shareReport } from "./report-builder.ts";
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
    /** A line to confirm or edit no longer matches the run's results. */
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

function chosenFrom(
  answer: AiSendResult,
  results: readonly ReportResult[],
): ReportHandoverFigure[] | NoDraft {
  if (!answer.sent)
    return none(
      answer.reason === "site_off" || answer.reason === "feature_off"
        ? "ai_off"
        : "unavailable",
    );
  const chosen =
    answer.status >= 200 && answer.status < 300
      ? readHandoverAnswer(answer.body, results)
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
  figure: ReportHandoverFigure;
  decision: "drafted" | ReportHandoverDecision["decision"];
  words: string | null;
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

const linesOf = async (db: Db, handover: string): Promise<LineRow[]> =>
  (
    await db.query<LineRow>(
      `SELECT id, place, figure, decision, words FROM report_handover_line
       WHERE handover_id = $1 ORDER BY place`,
      [handover],
    )
  ).rows;

const statementsOf = (lines: readonly LineRow[]): ReportHandoverStatement[] =>
  lines.flatMap(({ id, figure, decision, words }) =>
    decision === "rejected" ? [] : [{ id, ...figure, decision, words }],
  );

const savedOf = (
  row: Row,
  lines: readonly LineRow[],
  results: readonly ReportResult[] | null,
): SavedReportHandover =>
  parseSavedReportHandover({
    id: row.id,
    revision: row.version,
    report_id: row.report_id,
    ...checkReportHandover(
      {
        summary: statementsOf(lines),
        withheld: [],
        commentary: row.commentary,
      },
      results,
    ),
  });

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
  /** The run's results; one row each is enough, as figures count every row. */
  async function resultsOf(person: string, site: string, run: string) {
    const read = await runs.read(person, site, run, 1);
    if ("error" in read) return NOT_FOUND;
    return read.results
      ? { report_id: read.report_id, results: read.results }
      : RUN_NOT_READY;
  }

  async function checkedAgainst(
    person: string,
    site: string,
    run: string | null,
  ): Promise<{ results: ReportResult[] | null } | ReportHandoverRefusal> {
    return run === null ? { results: null } : resultsOf(person, site, run);
  }

  /** The person's handover and a run of the same report, both open to them now. */
  async function draftable(
    person: string,
    site: string,
    id: string,
    run: string,
  ) {
    const checked = await resultsOf(person, site, run);
    if ("error" in checked) return checked;
    const row = await ownRow(pool, person, site, id);
    if (!row || row.removed || row.report_id !== checked.report_id)
      return NOT_FOUND;
    return { row, lines: await linesOf(pool, id), results: checked.results };
  }

  /** Changes the person's handover, holding it and its report's access. */
  const change = <T>(
    person: string,
    site: string,
    id: string,
    report: string | null | undefined,
    use: (
      tx: ActorTx,
      held: HeldRoles,
      row: Row | null,
    ) => Promise<T | ReportHandoverRefusal>,
  ): Promise<T | ReportHandoverRefusal> =>
    withActor(pool, person, async (tx) => {
      const { client } = tx;
      const { rows } = await client.query<{ report_id: string | null }>(
        "SELECT report_id FROM report_handover WHERE id = $1 FOR UPDATE",
        [id],
      );
      const about = rows[0] ? rows[0].report_id : report;
      if (about) await shareReport(client, about);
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
      run: string | null,
    ): Promise<SavedReportHandover | ReportHandoverRefusal> {
      const checked = await checkedAgainst(person, site, run);
      if ("error" in checked) return checked;
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const row = await ownRow(pool, person, site, id);
      return row && !row.removed
        ? savedOf(row, await linesOf(pool, id), checked.results)
        : NOT_FOUND;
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
      const { results } = checked;
      const { report_id, revision, commentary } = input;
      try {
        return await change<SavedReportHandover>(
          person,
          site,
          id,
          report_id,
          async (tx, held, row) => {
            const { client } = tx;
            if (row ? row.removed || row.report_id !== report_id : revision > 0)
              return NOT_FOUND;
            if (!row && !(await reportOpen(client, person, site, report_id)))
              return NOT_FOUND;
            const lines = row ? await linesOf(client, id) : [];
            const pending: ReportHandoverDecision[] = [];
            for (const made of input.decisions) {
              const line = lines.find((each) => each.id === made.line);
              if (!line) return NOT_FOUND;
              if (line.decision === made.decision && line.words === made.words)
                continue;
              if (line.decision === "rejected") return CHANGED;
              pending.push(made);
            }
            if (row && row.commentary === commentary && pending.length === 0)
              return savedOf(row, lines, results);
            if ((row?.version ?? 0) !== revision) return CHANGED;

            const kept = pending.filter((each) => each.decision !== "rejected");
            const supported = checkReportHandover(
              {
                summary: statementsOf(lines).filter(({ id }) =>
                  kept.some(({ line }) => line === id),
                ),
                withheld: [],
                commentary: null,
              },
              results,
            );
            // Its old wording may be what the person is putting right.
            if (supported.withheld.some(({ reason }) => reason !== "wording"))
              return UNSUPPORTED;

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
            for (const { line, decision, words } of pending)
              await updateRecord(tx, "report_handover_line", line, {
                decision,
                words,
              });
            const now = await ownRow(client, person, site, id);
            return now
              ? savedOf(now, await linesOf(client, id), results)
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
      run: string,
    ): Promise<ReportHandoverDraft | ReportHandoverRefusal> {
      const asked = await draftable(person, site, id, run);
      if ("error" in asked) return asked;
      if (statementsOf(asked.lines).length > 0)
        return { handover: savedOf(asked.row, asked.lines, asked.results) };
      if (!(await gateway.ready(site, FEATURE))) return none("ai_off");
      const ask = askForHandover(asked.results);
      if (!ask) return none("no_figures");
      const answer = await gateway.send(site, FEATURE, ask);
      // The person may have lost the site or the report while the AI answered.
      const current = await draftable(person, site, id, run);
      if ("error" in current) return current;
      const { results } = current;
      const chosen = chosenFrom(answer, results);
      if ("handover" in chosen) return chosen;
      return change<ReportHandoverDraft>(
        person,
        site,
        id,
        undefined,
        async (tx, held, row) => {
          if (!row || row.removed) return NOT_FOUND;
          const lines = await linesOf(tx.client, id);
          if (statementsOf(lines).length === 0) {
            await actAs(tx, held, "readSiteRecords");
            const last = lines.at(-1)?.place ?? 0;
            for (const [at, figure] of chosen.entries())
              await createRecord(tx, "report_handover_line", {
                site_id: site,
                person_id: person,
                handover_id: id,
                place: last + at + 1,
                figure: JSON.stringify(figure),
              });
          }
          return {
            handover: savedOf(row, await linesOf(tx.client, id), results),
          };
        },
      );
    },
  };
}
