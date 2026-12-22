import {
  changeReport,
  fitReportPages,
  isUnresolvedReportChart,
  MAX_DRAFT_TURNS,
  MAX_REPORT_CHARTS,
  parseReportCalculation,
  placedReportChart,
  type ReportChart,
  type ReportContent,
  type ReportDraftAsk,
  type ReportDraftAssumption,
  type ReportDraftNone,
  type ReportDraftPick,
  type ReportDraftReply,
  type ReportEdits,
  type ReportFormulaProposal,
  ReportProblem,
  type ReportRun,
  redoReport,
  resolveReportDefinition,
  startReportEdits,
  undoReport,
} from "@hum/session";
import type { createReportBuilderApi } from "./report-builder-api.ts";

export type ReportDraftApi = Pick<
  ReturnType<typeof createReportBuilderApi>,
  "ask" | "start" | "run"
>;

export type ReportDraftProblem =
  | ReportDraftNone
  /** The author changed the report first, so the answer was dropped. */
  | "edited"
  /** The report has no place for another chart. */
  | "no_room"
  | "record_not_here"
  | "run_active"
  | "no_connection"
  | "server_error";

type Question = Extract<ReportDraftReply, { kind: "ask" }>;

export interface ReportDraftState {
  readonly edits: ReportEdits;
  /** The chart the next words refine; null, or one Hum can't read, starts a new one. */
  readonly selected: string | null;
  readonly asking: boolean;
  readonly question: (Question & { readonly ask: ReportDraftAsk }) | null;
  /** A formula to accept, edit or reject. The report doesn't have it yet. */
  readonly proposal: ReportFormulaProposal | null;
  readonly previewing: boolean;
  readonly preview: ReportRun | null;
  readonly problem: ReportDraftProblem | null;
  /** The person can't read the site any more: everything here is gone. */
  readonly closed: boolean;
}

/** What was said and assumed about a chart exactly as it stands. */
interface Told {
  turns: readonly string[];
  assumptions: readonly ReportDraftAssumption[];
}

const NOTHING: Told = { turns: [], assumptions: [] };
const NO_PICK: ReportDraftPick = { measure: null, asset_type: null };
const PREVIEW_POLL_MS = 500;

function withoutRefusedPick(
  question: ReportDraftState["question"],
): ReportDraftPick {
  const picked = question?.ask.picked ?? NO_PICK;
  return question?.about === "measure"
    ? { ...picked, measure: null }
    : { ...picked, asset_type: null };
}

const opened = (start: ReportContent): ReportDraftState => ({
  edits: startReportEdits(start),
  selected: null,
  asking: false,
  question: null,
  proposal: null,
  previewing: false,
  preview: null,
  problem: null,
  closed: false,
});

const problemOf = (error: string): ReportDraftProblem =>
  error === "no_connection" ||
  error === "record_not_here" ||
  error === "run_active"
    ? error
    : "server_error";

function chartIn(
  { definition }: ReportContent,
  id: string | null,
): ReportChart | null {
  const chart = definition.charts.find((each) => each.id === id);
  return chart && !isUnresolvedReportChart(chart) ? chart : null;
}

/** A chart as it stands, with the shared period it follows. */
const standing = (chart: ReportChart, { definition }: ReportContent) =>
  JSON.stringify([
    chart,
    chart.dates === null || chart.dates.kind === "inherit"
      ? (definition.dates ?? null)
      : null,
  ]);

/** The report with this chart in place of its own, or added; null without room. */
function withChart(
  content: ReportContent,
  chart: ReportChart,
): ReportContent | null {
  const { charts, pages } = content.definition;
  const next = charts.some(({ id }) => id === chart.id)
    ? charts.map((each) => (each.id === chart.id ? chart : each))
    : [...charts, chart];
  if (next.length > MAX_REPORT_CHARTS) return null;
  try {
    return {
      ...content,
      definition: {
        ...content.definition,
        charts: next,
        ...(pages && {
          pages: fitReportPages(pages, next.map(placedReportChart)),
        }),
      },
    };
  } catch (err) {
    if (err instanceof ReportProblem) return null;
    throw err;
  }
}

/**
 * One author's conversation about a report they are editing. An answer changes
 * only this unsaved report, as one step to undo. Saving is never done here, and
 * a run starts only from `previewFormula`. Make a new session for another site.
 */
export function createReportDraftSession({
  site,
  start,
  api,
  newId = () => crypto.randomUUID(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  site: string;
  start: ReportContent;
  api: ReportDraftApi;
  newId?: () => string;
  wait?: (ms: number) => Promise<void>;
}) {
  let state = opened(start);
  const told = new Map<string, Told>();
  const listeners = new Set<() => void>();
  let asked = new AbortController();
  let previewed = 0;

  function set(change: Partial<ReportDraftState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }
  const toldOf = (chart: ReportChart | null): Told =>
    (chart && told.get(standing(chart, state.edits.present))) ?? NOTHING;
  const tell = (chart: ReportChart, what: Told) =>
    told.set(standing(chart, state.edits.present), what);
  const selectedChart = () => chartIn(state.edits.present, state.selected);
  const askNow = (
    words: Pick<ReportDraftAsk, "request" | "earlier" | "picked">,
    pending: number,
  ): ReportDraftAsk => {
    const { dates } = state.edits.present.definition;
    const chart = selectedChart();
    return {
      ...words,
      chart,
      ...(chart && pending > 0 && { pending }),
      ...(dates && { dates }),
    };
  };

  function stop() {
    asked.abort();
    asked = new AbortController();
    previewed += 1;
  }

  function close() {
    stop();
    told.clear();
    state = opened({ name: "", definition: { charts: [] } });
    set({ closed: true });
  }

  /** Moves to these edits, keeping a proposal only while its chart takes it. */
  function moveTo(edits: ReportEdits, change: Partial<ReportDraftState> = {}) {
    const overtaken = state.asking;
    stop();
    const { proposal } = state;
    const fits =
      proposal !== null &&
      chartIn(edits.present, proposal.chart)?.measure === proposal.measure;
    set({
      edits,
      asking: false,
      proposal: fits ? proposal : null,
      previewing: false,
      preview: null,
      problem: overtaken ? "edited" : null,
      ...change,
    });
  }

  /** Only an answer Hum can use replaces the question or proposal on screen. */
  function takeReply(ask: ReportDraftAsk, reply: ReportDraftReply) {
    const answered = {
      asking: false,
      question: null,
      proposal: null,
      preview: null,
    };
    switch (reply.kind) {
      case "none":
        set({ asking: false, problem: reply.reason });
        return;
      case "ask":
        set({ ...answered, question: { ...reply, ask } });
        return;
      case "formula":
        if (
          reply.chart !== ask.chart?.id ||
          reply.measure !== ask.chart.measure
        )
          set({ asking: false, problem: "unavailable" });
        else {
          tell(ask.chart, {
            ...toldOf(ask.chart),
            turns: [...ask.earlier, ask.request],
          });
          set({ ...answered, proposal: reply });
        }
        return;
      case "draft": {
        const { present } = state.edits;
        const next =
          ask.chart && reply.chart.id !== ask.chart.id
            ? null
            : withChart(present, reply.chart);
        if (!next) {
          const problem = ask.chart ? "unavailable" : "no_room";
          set({ asking: false, problem });
          return;
        }
        tell(reply.chart, {
          turns: [...ask.earlier, ask.request],
          assumptions: reply.assumptions,
        });
        set(answered);
        moveTo(changeReport(state.edits, next), { selected: reply.chart.id });
      }
    }
  }

  async function send(ask: ReportDraftAsk) {
    stop();
    const { signal } = asked;
    set({ asking: true, previewing: false, problem: null });
    const answer = await api.ask(site, ask, signal);
    if (signal.aborted) return;
    if (answer.ok) takeReply(ask, answer.value);
    else if (answer.error.error === "not_found") close();
    else set({ asking: false, problem: problemOf(answer.error.error) });
  }

  /** The proposal's chart with its formula; null once it no longer applies. */
  function proposedChart(): ReportChart | null {
    const { proposal, edits } = state;
    if (!proposal) return null;
    const chart = chartIn(edits.present, proposal.chart);
    return chart && { ...chart, calculation: proposal.calculation };
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** What Hum assumed in the selected chart; none once it is changed by hand. */
    assumptions: () => toldOf(selectedChart()).assumptions,

    select(chart: string | null) {
      if (state.closed || chart === state.selected) return;
      moveTo(state.edits, { selected: chart, question: null });
    },

    async ask(request: string): Promise<void> {
      const words = request.trim();
      if (state.closed || words === "") return;
      const { question } = state;
      const earlier = question
        ? [...question.ask.earlier, question.ask.request]
        : toldOf(selectedChart()).turns;
      const pending = question ? (question.ask.pending ?? 0) + 1 : 0;
      await send(
        askNow(
          {
            request: words,
            earlier: earlier.slice(-MAX_DRAFT_TURNS),
            picked: withoutRefusedPick(question),
          },
          Math.min(pending, MAX_DRAFT_TURNS),
        ),
      );
    },

    /** Answers Hum's question; the request it was about stays the same. */
    async pick(choice: Partial<ReportDraftPick>): Promise<void> {
      const { question } = state;
      if (!question) return;
      const { request, earlier, picked, pending = 0 } = question.ask;
      await send(
        askNow({ request, earlier, picked: { ...picked, ...choice } }, pending),
      );
    },

    /** Drops the request in flight and the question, and leaves the report. */
    stop() {
      if (state.closed) return;
      stop();
      set({ asking: false, question: null, previewing: false });
    },

    /** The author's own change, with AI on or off. */
    change(next: ReportContent) {
      if (state.closed) return;
      const edits = changeReport(state.edits, next);
      if (edits === state.edits) return;
      for (const chart of next.definition.charts) {
        if (isUnresolvedReportChart(chart)) continue;
        const before = chartIn(state.edits.present, chart.id);
        const { turns } = toldOf(before);
        const at = standing(chart, next);
        if (turns.length > 0 && !told.has(at))
          told.set(at, { turns, assumptions: [] });
      }
      moveTo(edits);
    },

    undo() {
      if (!state.closed) moveTo(undoReport(state.edits));
    },
    redo() {
      if (!state.closed) moveTo(redoReport(state.edits));
    },

    /** False when the edit can't be worked out; the proposal stays as it was. */
    editFormula(calculation: unknown): boolean {
      const { proposal } = state;
      if (!proposal) return false;
      try {
        const edited = parseReportCalculation(calculation, proposal.measure);
        previewed += 1;
        set({
          proposal: { ...proposal, calculation: edited },
          previewing: false,
          preview: null,
          problem: null,
        });
        return true;
      } catch (err) {
        if (err instanceof ReportProblem) return false;
        throw err;
      }
    },

    /** Runs the chart with the proposed formula, under the author's own access. */
    async previewFormula(): Promise<void> {
      const chart = proposedChart();
      const { proposal } = state;
      if (!chart || !proposal || state.previewing) return;
      const { definition } = state.edits.present;
      const { charts } = resolveReportDefinition({
        ...definition,
        charts: [chart],
      });
      const { dates } = definition;
      previewed += 1;
      const mine = previewed;
      set({ previewing: true, preview: null, problem: null });
      let answer = await api.start(site, newId(), {
        kind: "definition",
        name: proposal.calculation.name,
        definition: { charts, ...(dates && { dates }) },
      });
      while (mine === previewed && answer.ok) {
        const run = answer.value;
        if (run.state !== "running") {
          set({ previewing: false, preview: run });
          return;
        }
        await wait(PREVIEW_POLL_MS);
        if (mine === previewed) answer = await api.run(site, run.id);
      }
      if (mine !== previewed || answer.ok) return;
      if (answer.error.error === "not_found") close();
      else set({ previewing: false, problem: problemOf(answer.error.error) });
    },

    /** Puts the formula in the unsaved report, as one step to undo. */
    acceptFormula() {
      const chart = proposedChart();
      if (!chart) return;
      const next = withChart(state.edits.present, chart);
      if (!next) return;
      tell(chart, toldOf(chartIn(state.edits.present, chart.id)));
      moveTo(changeReport(state.edits, next), { proposal: null });
    },

    rejectFormula() {
      if (!state.proposal) return;
      previewed += 1;
      set({ proposal: null, previewing: false, preview: null });
    },

    /** Forgets everything, for a sign-out or a change of site. */
    close,
  };
}
