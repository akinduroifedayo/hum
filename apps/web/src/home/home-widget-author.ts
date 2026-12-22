import {
  copyHomeWidgetToReport,
  type HomeFilterField,
  type HomeFilters,
  type HomeWidget,
  type HomeWidgetSettings,
  homeWidgetFilters,
  monitorRefusal,
  newReportChart,
  type ReportChart,
  type ReportContent,
  type ReportResult,
  resolveHomeWidget,
} from "@hum/session";
import type { createHomePinsApi } from "../home-pins-api.ts";
import type { createHomeWidgetsApi } from "../home-widgets-api.ts";
import type { createReportBuilderApi } from "../report-builder-api.ts";
import {
  findChart,
  type ReportEdit,
} from "../reports/builder/builder-edits.ts";
import { chartName } from "../reports/builder/builder-words.ts";
import {
  previewProblemOf,
  type ReportPreviewProblem,
} from "../reports/builder/report-author.ts";
import type { NewReport } from "../reports/library/report-library-model.ts";

type RunsApi = ReturnType<typeof createReportBuilderApi>;

export interface WidgetAuthorApi {
  save: ReturnType<typeof createHomeWidgetsApi>["save"];
  remove: ReturnType<typeof createHomePinsApi>["remove"];
  start: RunsApi["start"];
  run: RunsApi["run"];
  cancel: RunsApi["cancel"];
}

/** A widget to edit; revision 0 is one nobody has saved. */
export interface WidgetStart {
  readonly id: string;
  readonly revision: number;
  readonly chart: ReportChart;
  readonly home: readonly HomeFilterField[];
}

/** Unsaved settings of a widget; never its figures. */
export type WidgetDraft = Pick<WidgetStart, "chart" | "home">;

/** Which widget is open for editing, and what Home was filtered by then. */
export interface HomeWidgetAsk {
  readonly start: WidgetStart;
  /** Null while Home's filters are unread, so none can be followed yet. */
  readonly filters: HomeFilters | null;
  readonly draft?: WidgetDraft;
}

/** An edit left open, and the access it was made under. */
export interface WidgetLeft {
  readonly access: string;
  readonly ask: HomeWidgetAsk;
}

export type WidgetProblem =
  /** It was saved somewhere else since it was opened here. */
  "changed" | "record_not_here" | "no_connection" | "failed";

export interface WidgetAuthorState {
  /** The chart alone in a report's shape, as the builder's settings edit it. */
  readonly content: ReportContent;
  readonly chart: ReportChart;
  /** The filters it takes from Home. */
  readonly home: readonly HomeFilterField[];
  /** The filters it could take from Home. */
  readonly fields: readonly HomeFilterField[];
  readonly isNew: boolean;
  readonly changed: boolean;
  readonly busy: boolean;
  readonly problem: WidgetProblem | null;
  readonly preview: {
    readonly running: boolean;
    /** The last finished figures, kept while newer ones are on the way. */
    readonly result: ReportResult | null;
    readonly problem: ReportPreviewProblem | null;
  };
  /** The person can't open the widget any more: its figures are gone. */
  readonly closed: boolean;
}

const PREVIEW_AFTER_MS = 800;
const POLL_MS = 500;
const RUN_TRIES = 6;

export const newHomeWidget = (id: string): WidgetStart => ({
  id,
  revision: 0,
  chart: newReportChart(id, "backlog_count"),
  home: [],
});

/** A new report with its own copy of the widget, as Home shows it now. */
export const reportFromHomeWidget = (
  widget: HomeWidget,
  home: HomeFilters,
  newId: () => string,
): NewReport => ({
  name: widget.chart.title,
  definition: copyHomeWidgetToReport(widget, home, null, newId),
});

/** Whether closing would lose work, a formula written but not used yet included. */
export const asksBeforeClosing = (
  { changed, closed }: Pick<WidgetAuthorState, "changed" | "closed">,
  formulaUnused: boolean,
): boolean => !closed && (changed || formulaUnused);

const settingsOf = (
  chart: ReportChart,
  home: readonly HomeFilterField[],
): HomeWidgetSettings => ({
  chart: { ...chart, title: chartName(chart) },
  home,
});

const fieldsOf = (chart: ReportChart): HomeFilterField[] =>
  homeWidgetFilters(settingsOf(chart, []), {}).map(({ field }) => field);

const contentOf = (chart: ReportChart): ReportContent => ({
  name: "",
  definition: { charts: [chart] },
});

const mayHaveLanded = (error: string) =>
  error === "no_connection" || error === "server_error";

const problemOf = (error: string): WidgetProblem =>
  error === "changed" ||
  error === "record_not_here" ||
  error === "no_connection"
    ? error
    : "failed";

/**
 * One person's edit of one Home widget. Nothing is kept until `save`. The
 * preview runs the unsaved chart under the person's own access.
 */
export function createHomeWidgetAuthor({
  site,
  start,
  draft = start,
  filters,
  api,
  newId = () => crypto.randomUUID(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  site: string;
  start: WidgetStart;
  /** Unsaved settings to go on with. */
  draft?: WidgetDraft;
  /** What Home is filtered by, for the filters the widget takes from it. */
  filters: HomeFilters;
  api: WidgetAuthorApi;
  newId?: () => string;
  wait?: (ms: number) => Promise<void>;
}) {
  const listeners = new Set<() => void>();
  let revision = start.revision;
  /** Sent, but no answer came back: it goes again before anything newer. */
  let unanswered: HomeWidgetSettings | null = null;
  let disposed = false;
  let turn = 0;
  let running: string | null = null;
  let ranKey: string | null = null;

  const isChanged = (chart: ReportChart, home: readonly HomeFilterField[]) =>
    JSON.stringify(settingsOf(chart, home)) !==
    JSON.stringify(settingsOf(start.chart, start.home));

  let state: WidgetAuthorState = {
    content: contentOf(draft.chart),
    chart: draft.chart,
    home: draft.home,
    fields: fieldsOf(draft.chart),
    isNew: start.revision === 0,
    changed: isChanged(draft.chart, draft.home),
    busy: false,
    problem: null,
    preview: { running: false, result: null, problem: null },
    closed: false,
  };

  function set(change: Partial<WidgetAuthorState>) {
    if (disposed) return;
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }
  const setPreview = (change: Partial<WidgetAuthorState["preview"]>) =>
    set({ preview: { ...state.preview, ...change } });

  const settings = () => settingsOf(state.chart, state.home);
  const resolved = () => resolveHomeWidget(settings(), filters);
  const previewKey = () => JSON.stringify({ ...resolved(), title: null });
  let wantedKey = previewKey();

  function stopRun() {
    turn += 1;
    if (running) void api.cancel(site, running);
    running = null;
  }

  function close() {
    stopRun();
    set({
      closed: true,
      busy: false,
      problem: null,
      preview: { running: false, result: null, problem: null },
    });
  }

  async function preview(): Promise<void> {
    if (state.closed || disposed) return;
    stopRun();
    const mine = turn;
    const live = () => mine === turn && !disposed;
    const key = previewKey();
    if (key === ranKey) {
      setPreview({ running: false, problem: null });
      return;
    }
    setPreview({ running: true, problem: null });
    const id = newId();
    running = id;
    const chart = resolved();
    const ask = () =>
      api.start(site, id, {
        kind: "definition",
        name: chartName(chart),
        definition: { charts: [chart] },
      });
    let answer = await ask();
    for (
      let tries = 0;
      tries < RUN_TRIES &&
      live() &&
      !answer.ok &&
      answer.error.error === "run_active";
      tries += 1
    ) {
      await wait(POLL_MS);
      if (live()) answer = await ask();
    }
    while (live() && answer.ok && answer.value.state === "running") {
      await wait(POLL_MS);
      if (live()) answer = await api.run(site, id);
    }
    if (!live()) {
      if (
        answer.ok
          ? answer.value.state === "running"
          : mayHaveLanded(answer.error.error)
      )
        await api.cancel(site, id);
      return;
    }
    if (answer.ok || !mayHaveLanded(answer.error.error)) running = null;
    if (!answer.ok) {
      const { error } = answer.error;
      if (monitorRefusal(error).kind === "lost") close();
      else
        setPreview({
          running: false,
          problem: previewProblemOf(error),
          ...(error === "access_refused" && { result: null }),
        });
      return;
    }
    const { state: ended, results } = answer.value;
    const result = results?.[0];
    if (ended === "ready" && result) {
      ranKey = key;
      setPreview({ running: false, result, problem: null });
      return;
    }
    setPreview({
      running: false,
      problem: ended === "cancelled" || ended === "expired" ? ended : "failed",
    });
  }

  function change(chart: ReportChart, wanted: readonly HomeFilterField[]) {
    if (state.closed || state.busy) return;
    const fields = fieldsOf(chart);
    const home = fields.filter((field) => wanted.includes(field));
    set({
      content: contentOf(chart),
      chart,
      home,
      fields,
      changed: isChanged(chart, home),
      problem: state.problem === "changed" ? "changed" : null,
    });
    const key = previewKey();
    if (key === wantedKey) return;
    wantedKey = key;
    stopRun();
    const mine = turn;
    setPreview({ running: true, problem: null });
    void wait(PREVIEW_AFTER_MS).then(() => {
      if (mine === turn) void preview();
    });
  }

  const edit: ReportEdit = (make) => {
    const next = make(state.content);
    const chart = next && findChart(next, start.id);
    if (chart && chart !== state.chart) change(chart, state.home);
  };

  async function send(sent: HomeWidgetSettings) {
    const answer = await api.save(site, start.id, { revision, ...sent });
    if (answer.ok) revision = answer.value.revision;
    unanswered = !answer.ok && mayHaveLanded(answer.error.error) ? sent : null;
    return answer;
  }

  function refuse(error: string): null {
    if (monitorRefusal(error).kind === "lost") close();
    else set({ busy: false, problem: problemOf(error) });
    return null;
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Home may show the widget as it was, so it needs reading again. */
    stale: (): boolean =>
      state.closed || state.problem !== null || unanswered !== null,
    edit,
    follow(field: HomeFilterField, follows: boolean) {
      change(
        state.chart,
        follows
          ? [...state.home, field]
          : state.home.filter((each) => each !== field),
      );
    },
    preview,
    cancelPreview() {
      if (!state.preview.running) return;
      stopRun();
      setPreview({ running: false, problem: "cancelled" });
    },

    /** The widget as saved; null when it couldn't be, with the problem shown. */
    async save(): Promise<HomeWidget | null> {
      if (state.busy || state.closed) return null;
      set({ busy: true, problem: null });
      if (unanswered) {
        const again = await send(unanswered);
        // A record that has left the site says only that the earlier save never landed.
        if (!again.ok && again.error.error !== "record_not_here")
          return refuse(again.error.error);
      }
      const answer = await send(settings());
      if (!answer.ok) return refuse(answer.error.error);
      set({ busy: false });
      return answer.value;
    },

    /** Takes the widget off Home. Reports it was copied to stay as they are. */
    async remove(): Promise<boolean> {
      if (state.busy || state.closed) return false;
      set({ busy: true, problem: null });
      const answer = await api.remove(site, start.id);
      if (!answer.ok && answer.error.error !== "not_found") {
        refuse(answer.error.error);
        return false;
      }
      set({ busy: false });
      return true;
    },

    close() {
      stopRun();
      disposed = true;
      listeners.clear();
    },
  };
}

export type HomeWidgetAuthor = ReturnType<typeof createHomeWidgetAuthor>;

/** Keeps the unsaved settings in `visit` as they change, until the returned function is called. */
export function keepWidgetDraft(
  author: Pick<HomeWidgetAuthor, "current" | "subscribe">,
  visit: { widget: WidgetLeft | null },
  access: string,
  ask: HomeWidgetAsk,
): () => void {
  const keep = () => {
    const { chart, home, changed, closed } = author.current();
    visit.widget =
      changed && !closed
        ? { access, ask: { ...ask, draft: { chart, home } } }
        : null;
  };
  keep();
  return author.subscribe(keep);
}

/** The edit a change of access interrupted; null for one the person walked away from. */
export const interruptedWidget = (
  { widget }: { readonly widget: WidgetLeft | null },
  access: string,
): HomeWidgetAsk | null =>
  widget && widget.access !== access ? widget.ask : null;
