import { createHash } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type ChartExplanation,
  type ChartInsightAnswer,
  type ChartObservation,
  chartInsightSubject,
  chartObservation,
  chosenReportChart,
  type ExplainedChoice,
  explainPmCompliance,
  explainReportChart,
  parseChartChoiceQuery,
  parseChartObservation,
  parseDismissPmInsight,
  parseDismissReportInsight,
  pmInsightFilters,
  pmInsightSubject,
  type ReportChartChoice,
  type ReportMeasure,
  type ReportRefusal,
  type ReportResult,
  sameChartObservation,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs } from "./access.ts";
import type { AiGateway } from "./ai.ts";
import {
  FEATURE,
  hidesInsights,
  lockInsights,
  readSnapshot,
} from "./backlog.ts";
import type { PmComplianceService } from "./pm-compliance.ts";
import { pmShared } from "./pms.ts";
import {
  answer,
  idAt,
  notFound,
  withBody,
  withParsed,
} from "./report-routes.ts";
import type { ReportRunsService } from "./report-runs.ts";
import type { RouteGate } from "./route-gate.ts";

const { readablePmSite } = pmShared;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };
const SAVED = { saved: true } as const;
type Saved = typeof SAVED;

type Query = Record<string, string | undefined>;
type BadQuery = { error: "bad_request"; field: string; problem: string };

export type ChartInsightsService = ReturnType<typeof createChartInsights>;

interface Reading {
  subject: string;
  explanation: ChartExplanation;
  observation: ChartObservation | null;
}

interface Dismissal {
  id: string;
  as_of: Date;
  observation: unknown;
}

const digest = (subject: string) =>
  createHash("sha256").update(subject).digest("hex");

function runReading(
  result: ReportResult,
  choice: ExplainedChoice | null = null,
): Reading {
  const explanation = explainReportChart(result, choice);
  return {
    subject: digest(chartInsightSubject(result.chart, choice)),
    explanation,
    observation: chartObservation(explanation, result),
  };
}

/** Stays dismissed in any earlier reading, and until a later one differs materially. */
function isDismissed(
  measure: ReportMeasure,
  as_of: string,
  now: ChartObservation,
  last: Dismissal | null,
): boolean {
  return (
    last !== null &&
    (last.as_of >= new Date(as_of) ||
      sameChartObservation(
        measure,
        parseChartObservation(last.observation),
        now,
      ))
  );
}

async function dismissalOf(
  db: PoolClient,
  person: string,
  site: string,
  subject: string,
): Promise<Dismissal | null> {
  const { rows } = await db.query<Dismissal>(
    `SELECT id, as_of, observation FROM chart_insight_dismissal
     WHERE site_id = $1 AND person_id = $2 AND subject = $3`,
    [site, person, subject],
  );
  return rows[0] ?? null;
}

/** Explains one chart from the results its reader may see now. No provider is asked. */
export function createChartInsights({
  pool,
  gateway,
  runs,
  pmCompliance,
  now = Date.now,
}: {
  pool: Pool;
  /** Without it, Insights are off. Explanations don't need it. */
  gateway?: Pick<AiGateway, "ready">;
  runs: Pick<ReportRunsService, "chart" | "content">;
  pmCompliance: Pick<PmComplianceService, "summary">;
  now?: () => number;
}) {
  async function answerFor(
    client: PoolClient,
    person: string,
    site: string,
    { subject, explanation, observation }: Reading,
  ): Promise<ChartInsightAnswer> {
    const ai = (await gateway?.ready(site, FEATURE, client)) ?? false;
    const hidden = await hidesInsights(client, person);
    const offered =
      ai &&
      !hidden &&
      observation !== null &&
      !isDismissed(
        explanation.measure,
        explanation.as_of,
        observation,
        await dismissalOf(client, person, site, subject),
      );
    return {
      explanation,
      insight: { ai, hidden, observation: offered ? observation : null },
    };
  }

  /** `read` runs in the same transaction, after the person's access is checked. */
  function dismiss(
    person: string,
    site: string,
    read: (client: PoolClient) => Promise<Reading | ReportRefusal>,
    seen?: ChartObservation,
  ): Promise<Saved | ReportRefusal> {
    return withActor(pool, person, async (tx) => {
      const { client } = tx;
      const held = await readablePmSite(client, person, site);
      if (!held) return NOT_FOUND;
      const reading = await read(client);
      if ("error" in reading) return reading;
      const { subject, explanation, observation } = reading;
      if (
        !observation ||
        (seen && !sameChartObservation(explanation.measure, seen, observation))
      )
        return CHANGED;
      await actAs(tx, held, "readSiteRecords");
      await lockInsights(client, person);
      const as_of = new Date(explanation.as_of);
      const last = await dismissalOf(client, person, site, subject);
      if (last && last.as_of >= as_of) return SAVED;
      const fields = { as_of, observation: JSON.stringify(observation) };
      if (last)
        await updateRecord(tx, "chart_insight_dismissal", last.id, fields);
      else
        await createRecord(tx, "chart_insight_dismissal", {
          site_id: site,
          person_id: person,
          subject,
          ...fields,
        });
      return SAVED;
    });
  }

  /**
   * One chart of the person's run, or the part of it their choice leaves. A
   * choice that no longer holds is refused, never answered with the whole chart.
   */
  async function chartReading(
    client: PoolClient,
    person: string,
    site: string,
    run: string,
    chart: string,
    choice: ReportChartChoice | null,
  ): Promise<Reading | ReportRefusal> {
    if (!choice) {
      const result = await runs.chart(client, person, site, run, chart);
      return result ? runReading(result) : NOT_FOUND;
    }
    const here = await runs.content(client, person, site, run);
    if (!here?.results.some((each) => each.chart.id === chart))
      return NOT_FOUND;
    const origin =
      choice.run === null
        ? null
        : await runs.content(client, person, site, choice.run);
    const part = chosenReportChart(here, chart, choice, origin);
    return part ? runReading(part.result, part.choice) : CHANGED;
  }

  /** The page's figure now, from the same answer the page itself gets. */
  async function pmReading(
    person: string,
    site: string,
    query: Query,
  ): Promise<Reading | ReportRefusal | BadQuery> {
    const as_of = new Date(now()).toISOString();
    const found = await pmCompliance.summary(person, site, query);
    if ("error" in found) {
      const { error, field, problem } = found;
      return error === "bad_request" && field && problem
        ? { error, field, problem }
        : NOT_FOUND;
    }
    const filters = pmInsightFilters(query);
    const explanation = explainPmCompliance(found, { as_of, filters });
    return {
      subject: digest(pmInsightSubject(query, filters)),
      explanation,
      observation: chartObservation(explanation),
    };
  }

  return {
    /** A chart of the person's own run: a report, a preview, or Home. */
    explainRun(
      person: string,
      site: string,
      run: string,
      chart: string,
      choice: ReportChartChoice | null = null,
    ): Promise<ChartInsightAnswer | ReportRefusal> {
      return readSnapshot<ChartInsightAnswer | ReportRefusal>(
        pool,
        async (client) => {
          const reading = await chartReading(
            client,
            person,
            site,
            run,
            chart,
            choice,
          );
          return "error" in reading
            ? reading
            : answerFor(client, person, site, reading);
        },
      );
    },

    dismissRun(
      person: string,
      site: string,
      run: string,
      chart: string,
      choice: ReportChartChoice | null = null,
    ): Promise<Saved | ReportRefusal> {
      return dismiss(person, site, (client) =>
        chartReading(client, person, site, run, chart, choice),
      );
    },

    async explainPm(
      person: string,
      site: string,
      query: Query,
    ): Promise<ChartInsightAnswer | ReportRefusal | BadQuery> {
      const reading = await pmReading(person, site, query);
      if ("error" in reading) return reading;
      return readSnapshot<ChartInsightAnswer | ReportRefusal>(
        pool,
        async (client) =>
          (await readablePmSite(client, person, site))
            ? answerFor(client, person, site, reading)
            : NOT_FOUND,
      );
    },

    async dismissPm(
      person: string,
      site: string,
      query: Query,
      seen: ChartObservation,
    ): Promise<Saved | ReportRefusal | BadQuery> {
      const reading = await pmReading(person, site, query);
      if ("error" in reading) return reading;
      return dismiss(person, site, async () => reading, seen);
    },
  };
}

export function mountChartInsightRoutes(
  gate: RouteGate,
  insights: ChartInsightsService,
) {
  gate.get(
    "/api/sites/:siteId/report-runs/:id/explanation",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const chart = c.req.query("chart") ?? "";
      if (!UUID.test(chart))
        return c.json({ error: "bad_request", field: "chart" }, 400);
      return withParsed(
        c,
        () => parseChartChoiceQuery(c.req.query()),
        async (choice) =>
          answer(
            c,
            await insights.explainRun(
              actor,
              siteId,
              id,
              chart.toLowerCase(),
              choice,
            ),
          ),
      );
    },
  );

  gate.put(
    "/api/sites/:siteId/report-runs/:id/dismissal",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseDismissReportInsight, async ({ chart, choice }) =>
        answer(c, await insights.dismissRun(actor, siteId, id, chart, choice)),
      );
    },
  );

  gate.get(
    "/api/sites/:siteId/pm-compliance/explanation",
    async (c, { actor, siteId }) => {
      const result = await insights.explainPm(actor, siteId, c.req.query());
      return "problem" in result ? c.json(result, 400) : answer(c, result);
    },
  );

  gate.put(
    "/api/sites/:siteId/pm-compliance/dismissal",
    async (c, { actor, siteId }) =>
      withBody(c, parseDismissPmInsight, async ({ observation }) => {
        const result = await insights.dismissPm(
          actor,
          siteId,
          c.req.query(),
          observation,
        );
        return "problem" in result ? c.json(result, 400) : answer(c, result);
      }),
  );
}
