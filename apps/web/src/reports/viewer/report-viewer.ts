import {
  applyReportView,
  type ConnectedReportChart,
  completeReportResult,
  connectReportCharts,
  filterReportChart,
  type HomeFilterChanges,
  openLinkedReport,
  type ReportChart,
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
  reportEvidencePage,
  resolveReportDefinition,
  returnToReport,
  type SavedReport,
  type SavedReportView,
  selectReportGroup,
  startReportPages,
} from "@hum/session";
import type { createReportBuilderApi } from "../../report-builder-api.ts";
import type { DeliverableReport } from "../delivery/delivery-session.ts";
import {
  type Answer,
  createFollower,
  followRun,
  type RunApi,
  type RunProgress,
  type Wait,
} from "../delivery/follow.ts";
import {
  type CurrentReport,
  isSignedOut,
} from "../library/report-library-model.ts";
import {
  createRecordsReader,
  isRefused,
  type RecordsAsk,
} from "./records-reader.ts";

export type ViewerApi = RunApi &
  Pick<ReturnType<typeof createReportBuilderApi>, "open" | "evidence">;

export type ViewerProblem =
  /** Hum is already preparing something else for this person. */
  "busy" | "cancelled" | "expired" | "failed" | "server_error";

export type ViewerNotice =
  | "view_outdated"
  | "filters_outdated"
  | "link_outdated"
  | "link_gone"
  | "link_failed"
  | "selection_failed";

export interface OpenViewer {
  readonly kind: "open";
  readonly report: SavedReport;
  readonly savedView: SavedReportView | null;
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
  /** The ready run its results are from. */
  readonly run: ReportRun | null;
  readonly results: readonly ReportResult[] | null;
  readonly running: boolean;
  readonly progress: RunProgress | null;
  readonly cancelling: boolean;
  readonly offline: boolean;
  readonly problem: ViewerProblem | null;
  readonly notice: ViewerNotice | null;
  /** The report a link was followed from. */
  readonly back: string | null;
}

export type ViewerState =
  | { readonly kind: "closed" }
  | { readonly kind: "opening" }
  | { readonly kind: "failed"; readonly offline: boolean }
  /** Missing, or not open to this person now. Nothing of it is kept. */
  | { readonly kind: "gone" }
  | OpenViewer;

/** A chart on Home, with the filters its pin sets over the published ones. */
export interface PinnedChart {
  readonly chart: string;
  readonly filters: HomeFilterChanges;
}

interface Wanted {
  id: string;
  view: SavedReportView | null;
  pinned?: PinnedChart | null;
  /** What was on show, to come back to. */
  held: OpenViewer | null;
  records: RecordsAsk | null;
}

const RUN_TRIES = 6;
const RUN_AGAIN_MS = 500;
const LONG_MS = 4000;

const IDLE = {
  running: false,
  progress: null,
  cancelling: false,
  offline: false,
} as const;

const refusal = (error: string) => ({ ok: false, error: { error } }) as const;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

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
}: Pick<OpenViewer, "report" | "definition">): ReportReaderFilters {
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

/** The reader's own chart settings, to save as a view; null when nothing differs. */
export function viewerChanges(
  shown: Pick<OpenViewer, "report" | "definition">,
): ReportViewDefinition | null {
  const { view, dates } = readerFilters(shown);
  return dates === null && view.charts.length > 0 ? view : null;
}

export function viewerSource(state: OpenViewer): ReportRunSource {
  const { report, savedView, opened, definition, linked } = state;
  const report_id = report.id;
  if (!linked && same(opened, definition))
    return { kind: "report", report_id, view_id: savedView?.id ?? null };
  const filters = readerFilters(state);
  return filters.dates === null && filters.view.charts.length === 0
    ? { kind: "report", report_id, view_id: null }
    : { kind: "filtered", report_id, filters };
}

export const viewerDeliverable = (
  state: ViewerState,
): DeliverableReport | null =>
  state.kind === "open"
    ? {
        name: state.report.name,
        source: viewerSource(state),
        run: state.run,
        saved: { id: state.report.id, access: state.report.access },
        ...(state.definition.combined && {
          combined: state.definition.combined.length,
        }),
      }
    : null;

export function viewerCurrent(state: ViewerState): CurrentReport | null {
  if (state.kind !== "open") return null;
  const source = viewerSource(state);
  const published = source.kind === "report" && source.view_id === null;
  return {
    kind: "report",
    report: state.report,
    view: viewerChanges(state),
    run_id: published ? (state.run?.id ?? null) : null,
  };
}

/** Each chart as the reader's selection leaves it. */
export const viewerCharts = ({
  pages,
  results,
  selection,
  arrived,
}: Pick<
  OpenViewer,
  "pages" | "results" | "selection" | "arrived"
>): ConnectedReportChart[] =>
  connectReportCharts(pages, results ?? [], selection ?? arrived);

const tabOf = ({ tabs }: ReportPages, chart: string) =>
  tabs.find(({ groups }) =>
    groups.some(({ blocks }) =>
      blocks.some((block) => block.kind === "chart" && block.chart === chart),
    ),
  );

function opening(
  report: SavedReport,
  view: SavedReportView | null,
  newId: () => string,
  pinned: PinnedChart | null = null,
): OpenViewer {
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

/**
 * One reader's open report at one site. It lives above the pages, so a long
 * run goes on while the person works elsewhere. Access is checked again each
 * time they come back, and a refusal drops everything.
 */
export function createReportViewer({
  site,
  api,
  onSignedOut,
  announce,
  newId = () => crypto.randomUUID(),
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  site: string;
  api: ViewerApi;
  onSignedOut: () => void;
  /** A long run is ready: the person may be anywhere in Hum by now. */
  announce: (report: string) => void;
  newId?: () => string;
  now?: () => number;
  wait?: Wait;
}) {
  const follower = createFollower(wait);
  const listeners = new Set<() => void>();
  let state: ViewerState = { kind: "closed" };
  let wanted: Wanted | null = null;
  let trail: OpenViewer[] = [];
  let active: string | null = null;

  function set(next: ViewerState) {
    state = next;
    for (const listener of listeners) listener();
  }
  function patch(change: Partial<OpenViewer>) {
    if (state.kind === "open") set({ ...state, ...change });
  }

  /** The server can't narrow a chart to another's group, so its rows are read again first. */
  async function pickedRecords(
    run: string,
    chart: string,
    { field, key }: ReportPick,
    ask: ReportEvidenceAsk,
  ): Answer<ReportEvidencePage> {
    const read = await api.run(site, run);
    if (!read.ok) return read;
    const result = read.value.results?.find((each) => each.chart.id === chart);
    if (!result) return refusal("not_found");
    const whole = await completeReportResult(result, async (page) => {
      const answer = await api.evidence(site, run, chart, page);
      return answer.ok ? answer.value : { error: answer.error.error };
    }).catch(() => ({ error: "server_error" }));
    if ("error" in whole) return refusal(whole.error);
    const [part] = connectReportCharts({ connections: [] }, [whole], {
      field,
      key,
    });
    return part?.effect === "filter"
      ? { ok: true, value: reportEvidencePage(part.result, ask) }
      : refusal("server_error");
  }

  const records = createRecordsReader({
    read: async (chart, ask) => {
      if (state.kind !== "open" || !state.run) return refusal("not_found");
      const shown = viewerCharts(state).find(
        ({ result }) => result.chart.id === chart,
      );
      const pick = state.selection ?? state.arrived;
      return shown?.effect === "filter" && pick
        ? pickedRecords(state.run.id, chart, pick, ask)
        : api.evidence(site, state.run.id, chart, ask);
    },
    refused: (error) => {
      if (isSignedOut(error)) onSignedOut();
      else void recheck();
    },
  });

  function refuse(error: string) {
    records.close();
    void stopRun();
    if (isSignedOut(error)) onSignedOut();
    if (isRefused(error)) {
      trail = [];
      wanted = null;
      set({ kind: "gone" });
    } else set({ kind: "failed", offline: error === "no_connection" });
  }

  async function stopRun() {
    const id = active;
    active = null;
    if (id) await api.cancel(site, id);
  }

  async function load(want: Wanted): Promise<void> {
    const mine = follower.begin();
    wanted = want;
    records.close();
    set({ kind: "opening" });
    const answer = await api.open(site, want.id);
    if (!follower.live(mine)) return;
    if (!answer.ok) {
      refuse(answer.error.error);
      return;
    }
    const report = answer.value;
    const { held } = want;
    const kept = held?.report.revision === report.revision ? held : null;
    if (kept)
      set({
        ...kept,
        report,
        run: null,
        results: null,
        ...IDLE,
        running: true,
        problem: null,
      });
    else {
      const fresh = opening(report, want.view, newId, want.pinned);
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
    if (kept?.run) {
      const again = await api.run(site, kept.run.id);
      if (!follower.live(mine)) return;
      if (again.ok && again.value.state === "ready" && again.value.results) {
        patch({ ...IDLE, run: again.value, results: again.value.results });
        await complete();
        if (want.records && follower.live(mine))
          await records.open(want.records);
        return;
      }
    }
    await run();
  }

  async function run(): Promise<void> {
    if (state.kind !== "open") return;
    const mine = follower.begin();
    const source = viewerSource(state);
    const { name } = state.report;
    const startedAt = now();
    records.close();
    patch({
      ...IDLE,
      running: true,
      run: null,
      results: null,
      problem: null,
    });
    await stopRun();
    for (let tries = 0; follower.live(mine); tries += 1) {
      const id = newId();
      active = id;
      const outcome = await followRun(follower, mine, {
        api,
        site,
        id,
        source,
        seen: (progress, offline) => {
          if (state.kind === "open")
            patch({ progress: progress ?? state.progress, offline });
        },
      });
      if (outcome.kind === "dropped") return;
      if (active === id) active = null;
      if (outcome.kind === "cancelled") {
        patch({ ...IDLE, problem: "cancelled" });
        return;
      }
      if (outcome.kind === "refused") {
        const { error } = outcome;
        if (error === "run_active" && tries < RUN_TRIES) {
          await wait(RUN_AGAIN_MS);
          continue;
        }
        if (isSignedOut(error)) onSignedOut();
        if (isRefused(error) || error === "view_outdated")
          await explainRefusal(mine, error);
        else
          patch({
            ...IDLE,
            problem: error === "run_active" ? "busy" : "server_error",
          });
        return;
      }
      const { value } = outcome;
      if (value.state === "ready" && value.results) {
        patch({ ...IDLE, run: value, results: value.results });
        if (now() - startedAt >= LONG_MS) announce(name);
        await complete();
      } else
        patch({
          ...IDLE,
          problem:
            value.state === "cancelled" || value.state === "expired"
              ? value.state
              : "failed",
        });
      return;
    }
  }

  /** The report, or only the view or filters it ran with, may be what is gone. */
  async function explainRefusal(mine: number, error: string) {
    if (state.kind !== "open") return;
    const { report, savedView, back } = state;
    const filtered = viewerSource(state).kind === "filtered";
    const answer = await api.open(site, report.id);
    if (!follower.live(mine)) return;
    if (!answer.ok) {
      refuse(answer.error.error);
      return;
    }
    if (error === "view_outdated" || (savedView && !filtered)) {
      set({
        ...opening(answer.value, null, newId),
        notice: filtered ? "filters_outdated" : "view_outdated",
        back,
      });
      await run();
      return;
    }
    patch({ ...IDLE, problem: "server_error" });
  }

  /** Reads the rest of any chart the selection reaches but only starts to show. */
  async function complete(): Promise<void> {
    if (state.kind !== "open" || !state.run) return;
    const { run: ready } = state;
    const mine = follower.current();
    const current = () =>
      follower.live(mine) && state.kind === "open" && state.run?.id === ready.id
        ? state
        : null;
    const short = viewerCharts(state).filter(
      ({ effect }) => effect === "incomplete",
    );
    for (const { result } of short) {
      const { id } = result.chart;
      const whole = await completeReportResult(result, async (ask) => {
        const answer = await api.evidence(site, ready.id, id, ask);
        return answer.ok ? answer.value : { error: answer.error.error };
      }).catch(() => ({ error: "server_error" }));
      const open = current();
      if (!open) return;
      if ("error" in whole) {
        if (isSignedOut(whole.error)) onSignedOut();
        if (isRefused(whole.error)) await recheck();
        else
          patch({
            selection: null,
            arrived: null,
            origin: null,
            notice: "selection_failed",
          });
        return;
      }
      patch({
        results: (open.results ?? []).map((each) =>
          each.chart.id === id ? whole : each,
        ),
      });
    }
  }

  /** A run still going checks access itself, so it isn't started over. */
  async function recheck(): Promise<void> {
    if (state.kind === "open" && !state.running) await reauthorize();
  }

  async function reauthorize(): Promise<void> {
    if (state.kind === "open")
      await load({
        id: state.report.id,
        view: state.savedView,
        held: state,
        records: records.current()?.ask ?? null,
      });
    else if (wanted && state.kind !== "closed") await load(wanted);
  }

  return {
    current: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    records,

    open(
      id: string,
      view: SavedReportView | null = null,
      pinned: PinnedChart | null = null,
    ) {
      trail = [];
      return load({ id, view, pinned, held: null, records: null });
    },
    /** Asks again whether the person may read it, and keeps their place. */
    recheck,
    /** The person's roles changed: hides every figure at once, even mid-run, and reads again. */
    reauthorize,
    async retry() {
      if (state.kind === "failed" && wanted) await load(wanted);
    },
    /** Reads the report as it is now, with new figures. */
    async refresh() {
      if (state.kind === "open")
        await load({
          id: state.report.id,
          view: state.savedView,
          held: { ...state, run: null },
          records: null,
        });
    },
    async change(update: (chart: ReportChart) => ReportChart | null) {
      if (state.kind !== "open") return;
      const definition = {
        ...state.definition,
        charts: state.definition.charts.map((chart) => update(chart) ?? chart),
      };
      if (same(definition, state.definition)) return;
      patch({ definition, notice: null });
      await run();
    },
    async clearChanges() {
      if (state.kind !== "open" || same(state.opened, state.definition)) return;
      patch({ definition: state.opened, notice: null });
      await run();
    },
    cancel() {
      if (state.kind !== "open" || !state.running) return;
      patch({ cancelling: true });
      follower.cancel();
    },
    showTab: (tab: string) => patch({ tab }),
    /** Opens the records behind a chart's figure, on the page that shows it. */
    async openRecords(ask: RecordsAsk) {
      if (state.kind !== "open" || !state.run) return;
      const tab = tabOf(state.pages, ask.chart);
      if (!tab) return;
      patch({ tab: tab.id });
      await records.open(ask);
    },
    /** Null, or a group its chart doesn't show, goes back to the whole report. */
    async select(chart: string, group: { key: string | null } | null) {
      if (state.kind !== "open") return;
      const result = state.results?.find((each) => each.chart.id === chart);
      const selection =
        group && result ? selectReportGroup(result, group.key) : null;
      patch({ selection, arrived: null, origin: null, notice: null });
      await complete();
    },
    async followLink() {
      if (state.kind !== "open" || !state.selection) return;
      const from = state;
      const mine = follower.current();
      const { selection } = state;
      const next = await openLinkedReport(
        from.definition,
        selection,
        async (id) => {
          const answer = await api.open(site, id);
          return answer.ok ? answer.value : { error: answer.error.error };
        },
      );
      if (!follower.live(mine) || state.kind !== "open") return;
      if ("error" in next) {
        if (isSignedOut(next.error)) onSignedOut();
        patch({
          notice:
            next.error === "link_outdated"
              ? "link_outdated"
              : isRefused(next.error)
                ? "link_gone"
                : "link_failed",
        });
        return;
      }
      trail = [...trail, from];
      const fresh = opening(next.report, null, newId);
      set({
        ...fresh,
        opened: next.definition,
        definition: next.definition,
        linked: true,
        arrived: next.arrived,
        origin: from.run && { chart: selection.chart, run: from.run.id },
        back: from.report.name,
      });
      await run();
    },
    async goBack() {
      const held = trail.at(-1);
      if (!held) return;
      trail = trail.slice(0, -1);
      await stopRun();
      await load({
        id: held.report.id,
        view: held.savedView,
        held,
        records: null,
      });
    },
    close() {
      follower.stop();
      records.close();
      void stopRun();
      trail = [];
      wanted = null;
      set({ kind: "closed" });
    },
  };
}

export type ReportViewer = ReturnType<typeof createReportViewer>;
