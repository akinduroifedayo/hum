import {
  applyReportView,
  type ChartInsightAnswer,
  type ConnectedReportChart,
  completeReportResult,
  connectReportCharts,
  explainReportChart,
  filterReportChart,
  type HomeFilterChanges,
  openLinkedReport,
  REPORT_PAGE_ROWS,
  type ReportChart,
  type ReportChartChoice,
  type ReportDefinition,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
  type ReportOrigin,
  type ReportPages,
  type ReportPick,
  type ReportReaderFilters,
  type ReportResult,
  type ReportRun,
  type ReportRunSource,
  type ReportSelection,
  type ReportViewDefinition,
  reportChartChoice,
  reportEvidencePage,
  resolveReportDefinition,
  returnToReport,
  type SavedReport,
  type SavedReportView,
  selectReportGroup,
  startReportPages,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { HomePinsApi } from "../home/pins-api.ts";
import type {
  CustomReportApi,
  RecordField,
  RecordOption,
} from "./custom-report-api.ts";
import { runFollower, type Wait } from "./report-follower.ts";

type Lost = "signed_out" | "session_ended";

export type RunProblem =
  /** Hum is already preparing something else for this person. */
  "busy" | "cancelled" | "expired" | "failed" | "server_error";

export type ReportNotice =
  | "view_outdated"
  | "filters_outdated"
  | "link_outdated"
  | "link_gone"
  | "link_failed"
  | "selection_failed";

/** A chart on Home, with the filters its pin sets over the published ones. */
export interface PinnedChart {
  readonly chart: string;
  readonly filters: HomeFilterChanges;
}

export interface OpenReport {
  readonly kind: "open";
  readonly report: SavedReport;
  readonly savedView: SavedReportView | null;
  /** The Home pin it opened from, until the reader clears its filters. */
  readonly pinned: PinnedChart | null;
  /** As opened, with the saved view and any passed filters. */
  readonly opened: ReportDefinition;
  /** On show now, with the reader's own changes. */
  readonly definition: ReportDefinition;
  readonly pages: ReportPages;
  /** Opened from another report's chart, with what that link passed. */
  readonly linked: boolean;
  readonly arrived: ReportPick | null;
  /** The chart that link was in. */
  readonly origin: ReportOrigin | null;
  readonly tab: string | null;
  readonly selection: ReportSelection | null;
  readonly run: ReportRun | null;
  readonly results: readonly ReportResult[] | null;
  readonly running: boolean;
  readonly progress: ReportRun["progress"] | null;
  readonly cancelling: boolean;
  readonly offline: boolean;
  /** Hum couldn't be reached to check it again, so it shows as last read. */
  readonly unchecked: boolean;
  readonly problem: RunProblem | null;
  readonly notice: ReportNotice | null;
  /** The report a link was followed from. */
  readonly back: string | null;
}

export type ReaderState =
  | { readonly kind: "closed" }
  | { readonly kind: "opening" }
  | { readonly kind: "failed"; readonly offline: boolean }
  /** Missing, or not open to this person now. Nothing of it is kept. */
  | { readonly kind: "gone" }
  | OpenReport;

/** The chart, or the one group of it, whose records are asked for. */
export interface RecordsAsk {
  readonly chart: string;
  readonly group: { readonly key: string | null } | null;
}

export interface RecordsState {
  readonly ask: RecordsAsk;
  readonly pages: readonly ReportEvidencePage[];
  /** Where the next page begins; null after the last row. */
  readonly next: number | null;
  readonly loading: boolean;
  readonly problem: "offline" | "server" | null;
}

export type Listed<T> =
  | { readonly state: "loading" | "failed" }
  | { readonly state: "ready"; readonly rows: readonly T[] };

export type PinState = "checking" | "off" | "saving" | "on" | "failed";

/** What Hum says about one chart, for the figures on show and no others. */
export interface InsightState {
  readonly status: "loading" | "ready" | "failed";
  readonly answer: ChartInsightAnswer | null;
  readonly dismissal: "saving" | "failed" | null;
}

/**
 * One reader's open report at one site. It outlives the page, so a long run
 * goes on while the person works elsewhere. A refusal drops everything.
 */
export interface CustomReportStore {
  state(): ReaderState;
  records(): RecordsState | null;
  views(): Listed<SavedReportView>;
  options(field: RecordField): Listed<RecordOption>;
  pin(chart: string): PinState;
  /** Null until it is read for these figures, and again after each check. */
  insight(chart: string): InsightState | null;
  /**
   * Names the part of the chart on show, so another choice is read afresh.
   * Null while it can't be explained.
   */
  insightKey(chart: string): string | null;
  /** A report whose long run is ready, until `told`. */
  ready(): string | null;
  told(): void;

  open(
    id: string,
    view?: SavedReportView | null,
    pinned?: PinnedChart | null,
  ): Promise<void>;
  retry(): Promise<void>;
  /** Asks again whether the person may read it, and keeps their place. */
  recheck(): Promise<void>;
  /** Reads the report as it is now, with new figures. */
  refresh(): Promise<void>;
  change(update: (chart: ReportChart) => ReportChart | null): Promise<void>;
  clearChanges(): Promise<void>;
  cancel(): void;
  showTab(tab: string): void;
  select(chart: string, group: RecordsAsk["group"]): Promise<void>;
  openRecords(ask: RecordsAsk): Promise<void>;
  moreRecords(): Promise<void>;
  closeRecords(): void;
  /** Hides record rows while another page covers the report, until `recheck`. */
  cover(online: boolean): void;
  followLink(): Promise<void>;
  goBack(): Promise<void>;
  loadViews(): Promise<void>;
  loadOptions(field: RecordField): Promise<void>;
  /** Pins the published chart, not the reader's own filters. */
  addPin(chart: string): Promise<boolean>;
  loadInsight(chart: string): Promise<void>;
  dismissInsight(chart: string): Promise<void>;
  /** Leaves the page. A run still going goes on. */
  leave(): void;

  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

/** What one chart shows now, and the choice Hum needs to explain just that. */
interface InsightAsk {
  readonly key: string;
  readonly result: ReportResult;
  readonly choice: ReportChartChoice | null;
}

interface Wanted {
  id: string;
  view: SavedReportView | null;
  pinned?: PinnedChart | null;
  /** What was on show, to come back to. */
  held: OpenReport | null;
}

const RUN_TRIES = 6;
const RUN_AGAIN_MS = 500;
const LONG_MS = 4000;

const IDLE = {
  running: false,
  progress: null,
  cancelling: false,
  offline: false,
  unchecked: false,
} as const;

const LOADING = { state: "loading" } as const;
const FAILED = { state: "failed" } as const;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const pinKey = (report: string, chart: string) => `${report}/${chart}`;

const isLost = (error: string): error is Lost =>
  error === "signed_out" || error === "session_ended";

export const isRefused = (error: string) =>
  error === "not_found" ||
  error === "access_refused" ||
  error === "role_refused";

function settingsOf(
  chart: ReportChart,
): ReportViewDefinition["charts"][number] {
  const {
    title: _title,
    presentation: _presentation,
    group: _group,
    options: _options,
    pivot: _pivot,
    calculation: _calculation,
    ...settings
  } = chart;
  return settings;
}

/** What the report on show changes in the published one. */
function readerFilters({
  report,
  definition,
}: Pick<OpenReport, "report" | "definition">): ReportReaderFilters {
  const base = resolveReportDefinition(report.definition);
  const charts = definition.charts.map(settingsOf).filter((shown) => {
    const was = base.charts.find(({ id }) => id === shown.id);
    return !was || !same(settingsOf(was), shown);
  });
  return {
    view: { charts },
    dates: same(base.dates, definition.dates)
      ? null
      : (definition.dates ?? null),
  };
}

export const hasChanges = ({ opened, definition }: OpenReport): boolean =>
  !same(opened, definition);

export function readerSource(state: OpenReport): ReportRunSource {
  const report_id = state.report.id;
  if (!state.linked && !hasChanges(state))
    return { kind: "report", report_id, view_id: state.savedView?.id ?? null };
  const filters = readerFilters(state);
  return filters.dates === null && filters.view.charts.length === 0
    ? { kind: "report", report_id, view_id: null }
    : { kind: "filtered", report_id, filters };
}

/** Each chart as the reader's selection leaves it. */
export const shownCharts = ({
  pages,
  results,
  selection,
  arrived,
}: Pick<
  OpenReport,
  "pages" | "results" | "selection" | "arrived"
>): ConnectedReportChart[] =>
  connectReportCharts(pages, results ?? [], selection ?? arrived);

/** False once the person may see more or less than the figures on show. */
function sameReading(
  { explanation }: ChartInsightAnswer,
  result: ReportResult,
): boolean {
  const shown = explainReportChart(result);
  return (
    explanation.total.value === shown.total.value &&
    explanation.restricted.length === shown.restricted.length
  );
}

const tabOf = ({ tabs }: ReportPages, chart: string) =>
  tabs.find(({ groups }) =>
    groups.some(({ blocks }) =>
      blocks.some((block) => block.kind === "chart" && block.chart === chart),
    ),
  );

const hasGroup = (
  results: readonly ReportResult[] | null,
  chart: string,
  key: string | null,
): boolean => {
  const result = results?.find((each) => each.chart.id === chart);
  return result !== undefined && selectReportGroup(result, key) !== null;
};

function opening(
  report: SavedReport,
  view: SavedReportView | null,
  newId: () => string,
  pinned: PinnedChart | null = null,
): OpenReport {
  const base = resolveReportDefinition(report.definition);
  const viewed = view && applyReportView(base, view.definition);
  const opened = viewed ?? base;
  const pages = opened.pages ?? startReportPages(opened.charts, newId);
  const pin =
    pinned && opened.charts.some(({ id }) => id === pinned.chart)
      ? pinned
      : null;
  const definition = pin
    ? {
        ...opened,
        charts: opened.charts.map((chart) =>
          chart.id === pin.chart
            ? filterReportChart(chart, pin.filters)
            : chart,
        ),
      }
    : opened;
  const tab = (pin && tabOf(pages, pin.chart)) ?? pages.tabs[0];
  return {
    kind: "open",
    report,
    savedView: viewed ? view : null,
    pinned: pin,
    opened,
    definition,
    pages,
    linked: false,
    arrived: null,
    origin: null,
    tab: tab?.id ?? null,
    selection: null,
    run: null,
    results: null,
    ...IDLE,
    problem: null,
    notice:
      view && !viewed
        ? "view_outdated"
        : pinned && !pin
          ? "filters_outdated"
          : null,
    back: null,
  };
}

export function customReportStore({
  api,
  pins,
  newId,
  onLost,
  now = Date.now,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  api: CustomReportApi;
  pins: Pick<HomePinsApi, "reportPins" | "addReportPin">;
  newId: () => string;
  onLost: (error: Lost) => void;
  now?: () => number;
  wait?: Wait;
}): CustomReportStore {
  const follower = runFollower(api, wait);
  const listeners = new Set<() => void>();
  const options = new Map<RecordField, Listed<RecordOption>>();
  const pinIds = new Map<string, string>();
  const pinSaves = new Map<string, "saving" | "failed">();
  /** By `InsightAsk.key`. */
  const insights = new Map<string, InsightState>();
  /** `shownCharts` of one state, which every chart on the page asks for. */
  let connected: { open: OpenReport; charts: ConnectedReportChart[] } | null =
    null;
  /** The reading `insights` are about: the same run read again is another. */
  let insightRun: ReportRun | null = null;
  /** Charts whose refusal already led to a check, so none can loop. */
  const insightChecks = new Set<string>();
  let onHome: { report: string; charts: Set<string> } | null = null;
  let state: ReaderState = { kind: "closed" };
  let records: RecordsState | null = null;
  let recordsTurn = 0;
  /** How many pages were shown before they were hidden, to read as far again. */
  let pagesRead = 0;
  let views: Listed<SavedReportView> = LOADING;
  let viewsTurn = 0;
  let pinsTurn = 0;
  let wanted: Wanted | null = null;
  let trail: OpenReport[] = [];
  let active: string | null = null;
  let ready: string | null = null;
  let version = 0;
  let closed = false;

  function changed() {
    version += 1;
    for (const listener of listeners) listener();
  }
  function set(next: ReaderState) {
    if (closed) return;
    state = next;
    changed();
  }
  function patch(change: Partial<OpenReport>) {
    if (state.kind === "open") set({ ...state, ...change });
  }
  function setRecords(next: RecordsState | null) {
    if (closed || records === next) return;
    records = next;
    changed();
  }

  async function stopRun() {
    const id = active;
    active = null;
    if (id) await api.cancel(id);
  }
  function closeRecords() {
    recordsTurn += 1;
    setRecords(null);
  }
  /** Keeps what was asked for but none of its rows. */
  function hideRecords(problem: RecordsState["problem"]) {
    recordsTurn += 1;
    if (records) pagesRead = Math.max(pagesRead, records.pages.length);
    if (records)
      setRecords({
        ask: records.ask,
        pages: [],
        next: 0,
        loading: problem === null,
        problem,
      });
  }
  /** Drops all that was read, so nothing outlives the access to it. */
  function drop(next: ReaderState) {
    follower.stop();
    void stopRun();
    closeRecords();
    viewsTurn += 1;
    pinsTurn += 1;
    views = LOADING;
    onHome = null;
    options.clear();
    insights.clear();
    insightRun = null;
    connected = null;
    insightChecks.clear();
    trail = [];
    wanted = null;
    ready = null;
    set(next);
  }
  /** Ends the session's hold on it. True when the error was that. */
  function lost(error: string): boolean {
    if (closed || !isLost(error)) return false;
    drop({ kind: "closed" });
    onLost(error);
    return true;
  }
  function refuse(error: string) {
    if (lost(error)) return;
    if (isRefused(error)) drop({ kind: "gone" });
    else {
      closeRecords();
      void stopRun();
      set({ kind: "failed", offline: false });
    }
  }

  /** `read`: the report as a check just read it, so what changed goes at once. */
  async function load(
    want: Wanted,
    read: { kind: "ok"; value: SavedReport } | null = null,
  ): Promise<void> {
    if (closed) return;
    const mine = follower.begin();
    wanted = want;
    closeRecords();
    // A report read again stays up meanwhile, where the reader left it.
    const stays =
      state.kind === "open" && state.report.id === want.held?.report.id;
    if (!stays) set({ kind: "opening" });
    const answer = read ?? (await api.open(want.id));
    if (!follower.live(mine)) return;
    if (answer.kind === "unreachable") {
      if (stays) return patch({ ...IDLE, unchecked: true });
      void stopRun();
      set({ kind: "failed", offline: true });
      return;
    }
    if (answer.kind === "refused") return refuse(answer.error.error);
    const report = answer.value;
    const { held } = want;
    void loadViews(report.id);
    void loadPins(report.id);
    if (held?.report.revision === report.revision) {
      set({
        ...held,
        report,
        run: null,
        results: null,
        ...IDLE,
        running: true,
        problem: null,
      });
      if (held.run && (await showAgain(mine, held.run.id))) return;
      if (!follower.live(mine)) return;
    } else {
      const pinned = held ? held.pinned : want.pinned;
      const fresh = opening(report, want.view, newId, pinned);
      const place =
        held &&
        returnToReport(
          { report: report.id, tab: held.tab, selection: held.selection },
          report,
        );
      set({
        ...fresh,
        ...(place && {
          tab: place.tab ?? fresh.tab,
          selection: place.selection,
          back: held.back,
        }),
      });
    }
    await run();
  }

  /** Replaces the figures, and drops a choice they no longer have. */
  function show(run: ReportRun, results: readonly ReportResult[]) {
    if (state.kind !== "open") return;
    const { selection } = state;
    patch({
      ...IDLE,
      run,
      results,
      selection:
        selection && hasGroup(results, selection.chart, selection.key)
          ? selection
          : null,
    });
  }

  /** Shows a run already made, if Hum still lets the person read it. */
  async function showAgain(mine: number, id: string): Promise<boolean> {
    const answer = await api.run(id);
    if (!follower.live(mine)) return true;
    if (answer.kind === "refused" && lost(answer.error.error)) return true;
    if (
      answer.kind !== "ok" ||
      answer.value.state !== "ready" ||
      !answer.value.results
    )
      return false;
    show(answer.value, answer.value.results);
    await complete();
    return true;
  }

  async function run(): Promise<void> {
    if (closed || state.kind !== "open") return;
    const mine = follower.begin();
    const source = readerSource(state);
    const { name } = state.report;
    const startedAt = now();
    ready = null;
    closeRecords();
    patch({ ...IDLE, running: true, run: null, results: null, problem: null });
    await stopRun();
    for (let tries = 0; follower.live(mine); tries += 1) {
      const id = newId();
      active = id;
      const outcome = await follower.follow(mine, id, source, (progress) => {
        if (state.kind === "open")
          patch({
            progress: progress ?? state.progress,
            offline: progress === null,
          });
      });
      if (outcome.kind === "dropped") return;
      if (active === id) active = null;
      if (outcome.kind === "cancelled")
        return patch({ ...IDLE, problem: "cancelled" });
      if (outcome.kind === "refused") {
        const { error } = outcome;
        if (error === "run_active" && tries < RUN_TRIES) {
          await wait(RUN_AGAIN_MS);
          continue;
        }
        if (lost(error)) return;
        if (isRefused(error) || error === "view_outdated")
          return explainRefusal(mine, error);
        return patch({
          ...IDLE,
          problem: error === "run_active" ? "busy" : "server_error",
        });
      }
      const ended = outcome.run;
      if (ended.state === "ready" && ended.results) {
        if (now() - startedAt >= LONG_MS) ready = name;
        patch({ ...IDLE, run: ended, results: ended.results });
        return complete();
      }
      return patch({
        ...IDLE,
        problem:
          ended.state === "cancelled" || ended.state === "expired"
            ? ended.state
            : "failed",
      });
    }
  }

  /** The report, or only the view or filters it ran with, may be what is gone. */
  async function explainRefusal(mine: number, error: string): Promise<void> {
    if (state.kind !== "open") return;
    const { report, savedView, back } = state;
    const filtered = readerSource(state).kind === "filtered";
    const answer = await api.open(report.id);
    if (!follower.live(mine)) return;
    if (answer.kind === "refused") return refuse(answer.error.error);
    if (
      answer.kind === "ok" &&
      (error === "view_outdated" || (savedView && !filtered))
    ) {
      set({
        ...opening(answer.value, null, newId),
        notice: filtered ? "filters_outdated" : "view_outdated",
        back,
      });
      return run();
    }
    patch({ ...IDLE, problem: "server_error" });
  }

  function readWhole(
    runId: string,
    result: ReportResult,
  ): Promise<ReportResult | { error: string }> {
    return completeReportResult<string>(result, async (ask) => {
      const answer = await api.evidence(runId, result.chart.id, ask);
      if (answer.kind === "ok") return answer.value;
      return {
        error: answer.kind === "refused" ? answer.error.error : "unreachable",
      };
    }).catch(() => ({ error: "server_error" }));
  }

  /** Reads the rest of any chart the selection reaches but only starts to show. */
  async function complete(): Promise<void> {
    if (state.kind !== "open") return;
    const { run, selection } = state;
    if (!run) return;
    const short = shownCharts(state).filter(
      ({ effect }) => effect === "incomplete",
    );
    for (const { result } of short) {
      const { id } = result.chart;
      const whole = await readWhole(run.id, result);
      const open: ReaderState = state;
      // The same run read again may hold less, so its id alone isn't enough.
      if (
        open.kind !== "open" ||
        open.run !== run ||
        !same(open.selection, selection)
      )
        return;
      if ("error" in whole) {
        if (lost(whole.error)) return;
        if (isRefused(whole.error)) return recheck();
        return patch({
          selection: null,
          arrived: null,
          origin: null,
          notice: "selection_failed",
        });
      }
      patch({
        results: (open.results ?? []).map((each) =>
          each.chart.id === id ? whole : each,
        ),
      });
    }
  }

  function uncheck(problem: "offline" | "server") {
    hideRecords(problem);
    patch({ unchecked: true });
  }

  /**
   * Keeps the page up while Hum answers, so coming back from a record doesn't
   * lose the reader's place. Record rows and insights stay hidden until Hum
   * allows them again. A run still going checks access itself.
   */
  async function recheck(): Promise<void> {
    if (state.kind !== "open" || state.running) return;
    const held = state;
    const mine = follower.begin();
    hideRecords(null);
    if (insightRun !== null) {
      insightRun = null;
      changed();
    }
    const answer = await api.open(held.report.id);
    if (!follower.live(mine)) return;
    if (answer.kind === "unreachable") return uncheck("offline");
    if (answer.kind === "refused") {
      const { error } = answer.error;
      if (isLost(error) || isRefused(error)) return refuse(error);
      return uncheck("server");
    }
    const shown: ReaderState = state;
    if (shown.kind !== "open") return;
    if (answer.value.revision !== held.report.revision)
      return load(
        { id: held.report.id, view: held.savedView, held: shown },
        answer,
      );
    patch({ report: answer.value });
    void loadPins(held.report.id);
    if (!held.run) return patch({ unchecked: false });
    const again = await api.run(held.run.id);
    if (!follower.live(mine)) return;
    if (again.kind === "unreachable") return uncheck("offline");
    if (again.kind === "refused") {
      if (lost(again.error.error)) return;
      if (!isRefused(again.error.error)) return uncheck("server");
    }
    if (
      again.kind !== "ok" ||
      again.value.state !== "ready" ||
      !again.value.results
    )
      return run();
    const before: ReaderState = state;
    if (before.kind !== "open") return;
    show(again.value, again.value.results);
    await complete();
    if (follower.live(mine)) await restoreRecords(before);
  }

  /** Reads the hidden rows again, unless what they were asked for is gone. */
  async function restoreRecords(before: OpenReport): Promise<void> {
    if (!records || state.kind !== "open") return;
    const { ask } = records;
    const { results, selection, arrived } = state;
    const stands =
      same(selection, before.selection) &&
      same(arrived, before.arrived) &&
      (ask.group === null || hasGroup(results, ask.chart, ask.group.key));
    if (stands) await startRecords(ask);
    else closeRecords();
  }

  async function readNarrowed(
    open: OpenReport,
    run: ReportRun,
    chart: string,
    page: ReportEvidenceAsk,
  ): Promise<Answer<ReportEvidencePage, { error: string }>> {
    const missing = {
      kind: "refused",
      error: { error: "not_found" },
    } as const;
    const first = run.results?.find((each) => each.chart.id === chart);
    if (!first) return missing;
    const whole = await readWhole(run.id, first);
    if ("error" in whole)
      return whole.error === "unreachable"
        ? { kind: "unreachable" }
        : { kind: "refused", error: whole };
    const results = (open.results ?? []).map((each) =>
      each.chart.id === chart ? whole : each,
    );
    const shown = shownCharts({ ...open, results }).find(
      ({ result }) => result.chart.id === chart,
    );
    return shown
      ? { kind: "ok", value: reportEvidencePage(shown.result, page) }
      : missing;
  }

  async function startRecords(ask: RecordsAsk): Promise<void> {
    recordsTurn += 1;
    setRecords({ ask, pages: [], next: 0, loading: false, problem: null });
    await readRecords();
  }

  async function moreRecords(): Promise<void> {
    if (!records?.loading) await readRecords();
  }

  /** The next page, and after a return all those that were read before. */
  async function readRecords(): Promise<void> {
    if (!records || records.next === null) return;
    const open = state;
    if (open.kind !== "open" || !open.run) return closeRecords();
    const from = records.next;
    const asked: RecordsState = { ...records, loading: true, problem: null };
    const { ask } = asked;
    const shown = shownCharts(open).find(
      ({ result }) => result.chart.id === ask.chart,
    );
    if (!shown) return closeRecords();
    const mine = recordsTurn;
    setRecords(asked);
    const page = {
      from,
      limit: REPORT_PAGE_ROWS,
      ...(ask.group && { group: ask.group }),
    };
    const evidence =
      shown.effect === "filter"
        ? null
        : api.evidence(open.run.id, ask.chart, page);
    const run = await api.run(open.run.id);
    if (mine !== recordsTurn) return;
    // The person may see less now, so the figures and earlier pages go too.
    if (run.kind === "ok" && !same(run.value.results, open.run.results))
      return recheck();
    const answer =
      run.kind === "ok"
        ? await (evidence ?? readNarrowed(open, run.value, ask.chart, page))
        : run;
    if (mine !== recordsTurn) return;
    if (answer.kind === "ok") {
      const pages = [...asked.pages, answer.value];
      const { next } = answer.value;
      const loading = next !== null && pages.length < pagesRead;
      setRecords({ ...asked, pages, next, loading });
      return loading ? readRecords() : undefined;
    }
    if (answer.kind === "refused") {
      const { error } = answer.error;
      if (lost(error)) return;
      if (error !== "server_error") {
        closeRecords();
        return recheck();
      }
    }
    setRecords({
      ...asked,
      loading: false,
      problem: answer.kind === "unreachable" ? "offline" : "server",
    });
  }

  async function loadViews(report: string): Promise<void> {
    viewsTurn += 1;
    const mine = viewsTurn;
    views = LOADING;
    changed();
    const answer = await api.views(report);
    if (closed || mine !== viewsTurn) return;
    if (answer.kind === "refused" && lost(answer.error.error)) return;
    views =
      answer.kind === "ok" ? { state: "ready", rows: answer.value } : FAILED;
    changed();
  }

  async function loadPins(report: string): Promise<void> {
    pinsTurn += 1;
    const mine = pinsTurn;
    onHome = null;
    for (const [key, save] of pinSaves)
      if (save === "failed") pinSaves.delete(key);
    changed();
    const answer = await pins.reportPins();
    if (closed || mine !== pinsTurn) return;
    if (answer.kind === "refused" && lost(answer.error.error)) return;
    if (answer.kind !== "ok") return;
    const charts = new Set(
      answer.value
        .filter(({ report_id }) => report_id === report)
        .map(({ chart_id }) => chart_id),
    );
    for (const chart of charts) {
      const key = pinKey(report, chart);
      if (pinSaves.get(key) !== "saving") pinIds.delete(key);
    }
    onHome = { report, charts };
    changed();
  }

  function pinOf(chart: string): PinState {
    if (state.kind !== "open") return "checking";
    const report = state.report.id;
    const save = pinSaves.get(pinKey(report, chart));
    if (save === "saving") return save;
    if (onHome?.report !== report) return "checking";
    return onHome.charts.has(chart) ? "on" : (save ?? "off");
  }

  const readsInsightsOf = (run: ReportRun) =>
    !closed && insightRun === run && state.kind === "open" && state.run === run;

  function insightAsk(chart: string): InsightAsk | null {
    if (state.kind !== "open") return null;
    if (connected?.open !== state)
      connected = { open: state, charts: shownCharts(state) };
    const shown = connected.charts.find(
      ({ result }) => result.chart.id === chart,
    );
    const choice = shown && reportChartChoice(shown.effect, state);
    return shown && choice !== undefined
      ? {
          key: choice ? JSON.stringify([chart, choice]) : chart,
          result: shown.result,
          choice,
        }
      : null;
  }

  function insightOf(chart: string): InsightState | null {
    if (insightRun === null || !readsInsightsOf(insightRun)) return null;
    const ask = insightAsk(chart);
    return (ask && insights.get(ask.key)) ?? null;
  }

  function setInsight(key: string, next: InsightState) {
    insights.set(key, next);
    changed();
  }

  /** Forgets what was read, or is on its way, for the choice being left. */
  function dropNarrowed() {
    const whole = new Set(
      state.kind === "open" ? state.definition.charts.map(({ id }) => id) : [],
    );
    for (const key of insights.keys())
      if (!whole.has(key)) insights.delete(key);
  }

  async function loadInsight(chart: string): Promise<void> {
    if (closed || state.kind !== "open" || state.unchecked) return;
    const { run } = state;
    const ask = insightAsk(chart);
    if (!run || !ask) return;
    const { key, result, choice } = ask;
    if (insightRun !== run) {
      insights.clear();
      insightRun = run;
    }
    const had = insights.get(key);
    if (had && had.status !== "failed") return;
    const loading: InsightState = {
      status: "loading",
      answer: null,
      dismissal: null,
    };
    setInsight(key, loading);
    const answer = await api.explanation(run.id, chart, choice);
    if (!readsInsightsOf(run)) return;
    if (answer.kind === "refused" && lost(answer.error.error)) return;
    if (insights.get(key) !== loading) return;
    if (answer.kind === "ok" && sameReading(answer.value, result))
      return setInsight(key, {
        status: "ready",
        answer: answer.value,
        dismissal: null,
      });
    setInsight(key, { status: "failed", answer: null, dismissal: null });
    const accessMoved =
      answer.kind === "ok" ||
      (answer.kind === "refused" && isRefused(answer.error.error));
    const check = `${run.id}/${key}`;
    if (!accessMoved || insightChecks.has(check)) return;
    insightChecks.add(check);
    await recheck();
  }

  async function dismissInsight(chart: string): Promise<void> {
    const run = insightRun;
    const ask = insightAsk(chart);
    const had = insightOf(chart);
    if (
      !run ||
      !ask ||
      !had?.answer?.insight.observation ||
      had.dismissal === "saving"
    )
      return;
    const { key, choice } = ask;
    const answer = had.answer;
    const saving: InsightState = { ...had, dismissal: "saving" };
    setInsight(key, saving);
    const saved = await api.dismissInsight(run.id, chart, choice);
    if (!readsInsightsOf(run)) return;
    if (insights.get(key) !== saving) {
      if (saved.kind === "refused") lost(saved.error.error);
      return;
    }
    if (saved.kind === "ok")
      return setInsight(key, {
        ...had,
        dismissal: null,
        answer: {
          ...answer,
          insight: { ...answer.insight, observation: null },
        },
      });
    if (saved.kind === "refused") {
      const { error } = saved.error;
      if (lost(error)) return;
      if (error === "changed") {
        insights.delete(key);
        return loadInsight(chart);
      }
      if (isRefused(error)) {
        setInsight(key, { status: "failed", answer: null, dismissal: null });
        return recheck();
      }
    }
    setInsight(key, { ...had, dismissal: "failed" });
  }

  return {
    state: () => state,
    records: () => records,
    views: () => views,
    options: (field) => options.get(field) ?? LOADING,
    pin: pinOf,
    insight: insightOf,
    insightKey: (chart) => insightAsk(chart)?.key ?? null,
    loadInsight,
    dismissInsight,
    ready: () => ready,
    told: () => {
      if (ready === null) return;
      ready = null;
      changed();
    },

    open: (id, view = null, pinned = null) => {
      trail = [];
      return load({ id, view, pinned, held: null });
    },
    retry: async () => {
      if (state.kind === "failed" && wanted) await load(wanted);
    },
    recheck,
    refresh: async () => {
      if (state.kind === "open")
        await load({
          id: state.report.id,
          view: state.savedView,
          held: { ...state, run: null },
        });
    },
    change: async (update) => {
      if (state.kind !== "open") return;
      const definition = {
        ...state.definition,
        charts: state.definition.charts.map((chart) => update(chart) ?? chart),
      };
      if (same(definition, state.definition)) return;
      patch({ definition, notice: null });
      await run();
    },
    clearChanges: async () => {
      if (state.kind !== "open" || !hasChanges(state)) return;
      patch({ definition: state.opened, pinned: null, notice: null });
      await run();
    },
    cancel: () => {
      if (state.kind !== "open" || !state.running) return;
      patch({ cancelling: true });
      follower.cancel();
    },
    showTab: (tab) => patch({ tab }),
    select: async (chart, group) => {
      if (state.kind !== "open") return;
      const result = state.results?.find((each) => each.chart.id === chart);
      const selection =
        group && result ? selectReportGroup(result, group.key) : null;
      if (state.arrived || !same(selection, state.selection)) dropNarrowed();
      patch({ selection, arrived: null, origin: null, notice: null });
      await complete();
    },
    openRecords: async (ask) => {
      pagesRead = 0;
      if (state.kind === "open" && state.run) await startRecords(ask);
    },
    moreRecords,
    closeRecords,
    cover: (online) => {
      if (!records) return;
      follower.stop();
      hideRecords(online ? null : "offline");
    },
    followLink: async () => {
      if (state.kind !== "open" || !state.selection) return;
      const from = state;
      const { selection } = state;
      const mine = follower.current();
      const next = await openLinkedReport(
        from.definition,
        selection,
        async (id) => {
          const answer = await api.open(id);
          return answer.kind === "ok"
            ? answer.value
            : {
                error:
                  answer.kind === "refused"
                    ? answer.error.error
                    : "unreachable",
              };
        },
      );
      if (!follower.live(mine) || state.kind !== "open") return;
      if ("error" in next) {
        if (lost(next.error)) return;
        return patch({
          notice:
            next.error === "link_outdated"
              ? "link_outdated"
              : isRefused(next.error)
                ? "link_gone"
                : "link_failed",
        });
      }
      trail = [...trail, from];
      set({
        ...opening(next.report, null, newId),
        opened: next.definition,
        definition: next.definition,
        linked: true,
        arrived: next.arrived,
        origin: from.run && { chart: selection.chart, run: from.run.id },
        back: from.report.name,
      });
      void loadPins(next.report.id);
      await run();
    },
    goBack: async () => {
      const held = trail.at(-1);
      if (!held) return;
      trail = trail.slice(0, -1);
      const stopped = stopRun();
      await load({ id: held.report.id, view: held.savedView, held });
      await stopped;
    },
    loadViews: async () => {
      if (state.kind === "open") await loadViews(state.report.id);
    },
    loadOptions: async (field) => {
      const known = options.get(field);
      if (closed || (known && known.state !== "failed")) return;
      const asked: Listed<RecordOption> = { state: "loading" };
      options.set(field, asked);
      changed();
      const answer = await api.options(field);
      if (closed || options.get(field) !== asked) return;
      if (answer.kind === "refused" && lost(answer.error.error)) return;
      options.set(
        field,
        answer.kind === "ok" ? { state: "ready", rows: answer.value } : FAILED,
      );
      changed();
    },
    addPin: async (chart) => {
      if (state.kind !== "open") return false;
      const was = pinOf(chart);
      if (was !== "off" && was !== "failed") return false;
      const report_id = state.report.id;
      const key = pinKey(report_id, chart);
      // The same id again, so a lost answer never pins it twice.
      const id = pinIds.get(key) ?? newId();
      pinIds.set(key, id);
      pinSaves.set(key, "saving");
      changed();
      const answer = await pins.addReportPin(id, {
        report_id,
        chart_id: chart,
      });
      if (closed) return false;
      const done = answer.kind === "ok";
      if (done) {
        pinIds.delete(key);
        pinSaves.delete(key);
        if (onHome?.report === report_id) onHome.charts.add(chart);
        else if (state.kind === "open" && state.report.id === report_id)
          void loadPins(report_id);
      } else pinSaves.set(key, "failed");
      if (answer.kind === "refused" && lost(answer.error.error)) return false;
      changed();
      if (answer.kind === "refused" && isRefused(answer.error.error))
        void recheck();
      return done;
    },
    leave: () => {
      closeRecords();
      if (state.kind !== "open" || !state.running) drop({ kind: "closed" });
    },

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      if (closed) return;
      listeners.clear();
      drop({ kind: "closed" });
      closed = true;
    },
  };
}
