import {
  filterReportChart,
  fitReportPages,
  groupReportChart,
  isReportBacklogChart,
  isUnresolvedReportChart,
  MAX_REPORT_BLOCK_ROWS,
  MAX_REPORT_BLOCKS,
  MAX_REPORT_CHARTS,
  MAX_REPORT_NAME,
  MAX_REPORT_TABS,
  moveReportBlock,
  newReportChart,
  newReportChartOptions,
  parseReportChart,
  parseReportDraftDefinition,
  placedReportChart,
  placeReportBlock,
  REPORT_MEASURES,
  REPORT_PAGE_COLUMNS,
  type ReportBacklogChart,
  type ReportBlock,
  type ReportBlockSize,
  type ReportChart,
  type ReportChartOptions,
  type ReportChartView,
  type ReportConnection,
  type ReportContent,
  type ReportDates,
  type ReportDraftChart,
  type ReportDraftDefinition,
  type ReportFilterField,
  type ReportGroup,
  type ReportLink,
  type ReportMeasure,
  type ReportPages,
  type ReportPivotField,
  type ReportPresentation,
  ReportProblem,
  type ReportTab,
  reportChartPeriod,
  reportChartViewChoices,
  reportChartViews,
  reportPresentations,
  resizeReportBlock,
  resolvedReportDefinition,
  resolveReportDefinition,
  showReportChartAs,
  showReportChartOptionsAs,
  startReportPages,
} from "@hum/session";

export type BuilderView = ReportPresentation | ReportChartView;
export type ReportContentProblem =
  | "needs_name"
  | "needs_chart"
  | "too_many_charts"
  | "invalid";
export type SharedDates = NonNullable<ReportDraftDefinition["dates"]>;
/** Changes the report as it stands when called; null, or the same report, does nothing. */
export type ReportEdit = (
  change: (content: ReportContent) => ReportContent | null,
) => void;
type OwnDates = NonNullable<ReportBacklogChart["dates"]>;
type NewId = () => string;
type PagesChange = (pages: ReportPages) => ReportPages;

const isView = (view: BuilderView): view is ReportChartView =>
  reportChartViews.some((known) => known === view);

function attempt<T>(make: () => T): T | null {
  try {
    return make();
  } catch (err) {
    if (err instanceof ReportProblem) return null;
    throw err;
  }
}

/** Keys stay in the order a saved report has them, so equal content compares equal. */
function withDefinition(
  content: ReportContent,
  change: Partial<ReportDraftDefinition>,
): ReportContent {
  const { charts, pages, dates } = { ...content.definition, ...change };
  return {
    name: content.name,
    definition: {
      charts,
      ...(pages && { pages }),
      ...(dates && { dates }),
    },
  };
}

export const renameReport = (
  { definition }: ReportContent,
  name: string,
): ReportContent => ({ name, definition });

export function reportContentProblem({
  name,
  definition,
}: ReportContent): ReportContentProblem | null {
  const title = name.trim();
  if (title === "") return "needs_name";
  if (title.length > MAX_REPORT_NAME) return "invalid";
  if (definition.charts.length === 0) return "needs_chart";
  if (definition.charts.length > MAX_REPORT_CHARTS) return "too_many_charts";
  return attempt(() => parseReportDraftDefinition(definition))
    ? null
    : "invalid";
}

/** What a run depends on: a title or the layout alone doesn't call for a new one. */
export function reportPreviewKey({ definition }: ReportContent): string {
  const whole = resolvedReportDefinition(definition);
  if (!whole) return "";
  const { charts, dates } = resolveReportDefinition(whole);
  return JSON.stringify([
    charts.map((chart) => ({ ...chart, title: null })),
    dates ?? null,
  ]);
}

export function findChart(
  { definition }: ReportContent,
  id: string | null,
): ReportChart | null {
  const chart = definition.charts.find((each) => each.id === id);
  return chart && !isUnresolvedReportChart(chart) ? chart : null;
}

function withCharts(
  content: ReportContent,
  charts: readonly ReportDraftChart[],
  pages: ReportPages | undefined = content.definition.pages,
): ReportContent | null {
  return attempt(() =>
    withDefinition(content, {
      charts,
      ...(pages && {
        pages: fitReportPages(pages, charts.map(placedReportChart)),
      }),
    }),
  );
}

export const replaceChart = (
  content: ReportContent,
  chart: ReportChart,
): ReportContent =>
  withCharts(
    content,
    content.definition.charts.map((each) =>
      each.id === chart.id ? chart : each,
    ),
  ) ?? content;

/** Changes one chart as it stands when called, and nothing once it is gone. */
export const editChart =
  (edit: ReportEdit, id: string) =>
  (change: (chart: ReportChart) => ReportChart | null): void =>
    edit((now) => {
      const chart = findChart(now, id);
      const next = chart && change(chart);
      return next ? replaceChart(now, next) : null;
    });

export const blockId = (block: ReportBlock): string =>
  block.kind === "chart" ? block.chart : block.id;

export interface BlockPlace {
  tab: string;
  group: string;
  /** Its place in the group, from 0. */
  at: number;
  /** How many blocks the group holds. */
  count: number;
}

export function placeOf({ tabs }: ReportPages, id: string): BlockPlace | null {
  for (const tab of tabs)
    for (const { id: group, blocks } of tab.groups) {
      const at = blocks.findIndex((block) => blockId(block) === id);
      if (at >= 0) return { tab: tab.id, group, at, count: blocks.length };
    }
  return null;
}

/**
 * Where a dragged block lands in a group, counted without the block itself.
 * `over` is the block under the pointer; with none it goes to the end. Null
 * when it would land on itself.
 */
export function dropPlace(
  blocks: readonly ReportBlock[],
  moving: string,
  over: string | null,
  after: boolean,
): number | null {
  if (over === moving) return null;
  const others = blocks.map(blockId).filter((id) => id !== moving);
  const at = over === null ? -1 : others.indexOf(over);
  return at < 0 ? others.length : at + (after ? 1 : 0);
}

const changeTab = (
  pages: ReportPages,
  tab: string,
  change: (tab: ReportTab) => ReportTab,
): ReportPages => ({
  ...pages,
  tabs: pages.tabs.map((each) => (each.id === tab ? change(each) : each)),
});

/** The pages with a group on this tab to put a block in, and that group's id. */
function groupOn(
  pages: ReportPages,
  tab: string | null,
  newId: NewId,
): { pages: ReportPages; group: string; at: number } | null {
  const home = pages.tabs.find(({ id }) => id === tab) ?? pages.tabs.at(-1);
  if (!home) return null;
  const group = home.groups.at(-1);
  if (group) return { pages, group: group.id, at: group.blocks.length };
  const id = newId();
  return {
    pages: changeTab(pages, home.id, (each) => ({
      ...each,
      groups: [{ id, title: null, blocks: [] }],
    })),
    group: id,
    at: 0,
  };
}

const chartBlock = (chart: string): ReportBlock => ({
  kind: "chart",
  chart,
  size: { columns: 6, rows: 4 },
});

/** Null when the report has no room for another chart. */
export function addChart(
  content: ReportContent,
  chart: ReportChart,
  { tab, newId }: { tab: string | null; newId: NewId },
): ReportContent | null {
  const { charts, pages, dates } = content.definition;
  if (charts.length >= MAX_REPORT_CHARTS) return null;
  const added: ReportChart =
    dates && !isReportBacklogChart(chart)
      ? { ...chart, dates: { kind: "inherit" } }
      : chart;
  const next = [...charts, added];
  if (!pages) return withCharts(content, next);
  const home = groupOn(pages, tab, newId);
  if (!home) return null;
  return withCharts(
    content,
    next,
    placeReportBlock(home.pages, home.group, chartBlock(chart.id), home.at),
  );
}

export const removeChart = (
  content: ReportContent,
  id: string,
): ReportContent =>
  withCharts(
    content,
    content.definition.charts.filter((chart) => chart.id !== id),
  ) ?? content;

export function duplicateChart(
  content: ReportContent,
  id: string,
  newId: NewId,
): { content: ReportContent; id: string } | null {
  const { charts, pages } = content.definition;
  const chart = findChart(content, id);
  if (!chart || charts.length >= MAX_REPORT_CHARTS) return null;
  const copy = { ...chart, id: newId() };
  const at = charts.findIndex((each) => each.id === id) + 1;
  const next = [...charts.slice(0, at), copy, ...charts.slice(at)];
  const placed = pages && {
    ...pages,
    tabs: pages.tabs.map((tab) => ({
      ...tab,
      groups: tab.groups.map((group) => ({
        ...group,
        blocks: group.blocks.flatMap((block) =>
          blockId(block) === id
            ? [block, { ...chartBlock(copy.id), size: block.size }]
            : [block],
        ),
      })),
    })),
  };
  const made = withCharts(content, next, placed);
  return made && { content: made, id: copy.id };
}

/** The chart with these settings; null when they don't make a chart Hum can keep. */
export const remakeChart = (
  chart: ReportChart,
  change: Readonly<Record<string, unknown>>,
): ReportChart | null =>
  attempt(() => parseReportChart({ ...chart, ...change }));

const ownPeriod = (period: ReportDates): OwnDates => ({
  kind: "own",
  dates: {
    period:
      period.kind === "days" ? { kind: "rolling", days: period.days } : period,
    comparison: { kind: "none" },
  },
});

/** The dates a chart asks for and what it compares them with; null when live. */
export function datesOf(
  chart: ReportChart,
  shared: SharedDates | null,
): SharedDates | null {
  const { dates } = chart;
  if (dates?.kind === "own") return dates.dates;
  if (dates === null || dates.kind === "inherit") return shared;
  const period = reportChartPeriod(chart, shared);
  return period && { period, comparison: { kind: "none" } };
}

/** Follows the report's dates again when these are the same. */
export function setChartDates(
  chart: ReportChart,
  dates: SharedDates,
  shared: SharedDates | null,
): ReportChart | null {
  const same = JSON.stringify(dates) === JSON.stringify(shared);
  return remakeChart(chart, {
    dates: same ? { kind: "inherit" } : { kind: "own", dates },
  });
}

/** With or without the period before. A live chart has none, so it stays. */
export function compareChart(
  chart: ReportChart,
  compared: boolean,
  shared: SharedDates | null,
): ReportChart | null {
  const dates = datesOf(chart, shared);
  if (!dates) return null;
  const kind = compared ? "matched_elapsed" : "none";
  return setChartDates(chart, { ...dates, comparison: { kind } }, shared);
}

/** Hum's own way to show the measure. Its title, dates and filters stay. */
export function restoreChart(chart: ReportChart): ReportChart {
  const blank = filterReportChart(
    newReportChart(chart.id, chart.measure),
    chart.filters,
  );
  return (
    remakeChart(blank, { title: chart.title, dates: chart.dates }) ?? chart
  );
}

/** Dates carried to another measure, in the form that measure keeps them. */
function carriedDates(
  { dates }: ReportChart,
  to: ReportChart,
): ReportChart["dates"] {
  if (dates === null || dates.kind === "live") return to.dates;
  const counted = dates.kind === "days" || dates.kind === "fixed";
  return counted && isReportBacklogChart(to) ? ownPeriod(dates) : dates;
}

const offersGroup = (measure: ReportMeasure, group: ReportGroup) =>
  (REPORT_MEASURES[measure].groups as readonly ReportGroup[]).includes(group);

/** Another measure in the same place, keeping what both measures have. */
export function changeMeasure(
  chart: ReportChart,
  measure: ReportMeasure,
): ReportChart {
  if (chart.measure === measure) return chart;
  const blank = newReportChart(chart.id, measure);
  const filtered = filterReportChart(blank, chart.filters);
  const grouped =
    chart.group !== null && offersGroup(measure, chart.group)
      ? groupReportChart(filtered, chart.group)
      : filtered;
  return (
    remakeChart(grouped, {
      title: chart.title,
      dates: carriedDates(chart, grouped),
    }) ?? grouped
  );
}

/** Puts a chart Hum can read where one it can't read was. */
export function resolveChart(
  content: ReportContent,
  id: string,
  measure: ReportMeasure,
): ReportContent {
  const old = content.definition.charts.find((chart) => chart.id === id);
  if (!old) return content;
  return replaceChart(content, {
    ...newReportChart(id, measure),
    title: old.title,
  });
}

export const viewOf = ({ options, presentation }: ReportChart): BuilderView =>
  options?.view ?? presentation;

const GAUGE_END = 100;

export function showChartAs(
  chart: ReportChart,
  view: BuilderView,
): ReportChart {
  if (!isView(view)) {
    const { options: _, ...plain } = chart;
    return attempt(() => showReportChartAs(plain, view)) ?? chart;
  }
  if (chart.options?.view === view) return chart;
  const withEnd = (options: ReportChartOptions): ReportChartOptions =>
    options.view === "gauge" &&
    options.max === null &&
    REPORT_MEASURES[chart.measure].unit !== "percent"
      ? { ...options, max: GAUGE_END }
      : options;
  const fresh = withEnd(newReportChartOptions(chart, view));
  const kept =
    chart.options &&
    withEnd(showReportChartOptionsAs(chart, chart.options, view));
  return (
    (kept && remakeChart(chart, { options: kept })) ??
    remakeChart(chart, { options: fresh }) ??
    chart
  );
}

export type ViewChoice = {
  view: BuilderView;
  recommended: boolean;
  problem: ReturnType<typeof reportChartViewChoices>[number]["problem"];
};

/** Every way to show the chart: the recommended one first, then what fits. */
export function viewChoices(chart: ReportChart): ViewChoice[] {
  const plain = reportPresentations(chart);
  const choices: ViewChoice[] = [
    ...plain.map((view, index) => ({
      view,
      recommended: index === 0,
      problem: null,
    })),
    ...reportChartViewChoices(chart).map((choice) => ({
      ...choice,
      recommended: false,
    })),
    ...(plain.includes("bar")
      ? []
      : [
          {
            view: "bar" as const,
            recommended: false,
            problem: { option: "view", reason: "needs_group" } as const,
          },
        ]),
  ];
  return [
    ...choices.filter(({ problem }) => problem === null),
    ...choices.filter(({ problem }) => problem !== null),
  ];
}

const DOWNTIME_MEASURE = "downtime";

/** The groupings a summary table of this chart can use; none for a measure without one. */
export function pivotFields(
  chart: ReportChart,
  downtime: readonly ReportPivotField[],
): readonly ReportPivotField[] {
  if (chart.measure === DOWNTIME_MEASURE) return downtime;
  const { source, groups } = REPORT_MEASURES[chart.measure];
  return source === "backlog" || source === "pm_compliance" ? groups : [];
}

export function pivotMeasures({ measure }: ReportChart): ReportMeasure[] {
  return measure === "backlog_count" || measure === "backlog_hours"
    ? ["backlog_count", "backlog_hours"]
    : [measure];
}

export function withoutPivot(chart: ReportChart): ReportChart {
  const { pivot: _, ...rest } = chart;
  return rest;
}

export function withoutCalculation(chart: ReportChart): ReportChart {
  const { calculation: _, ...rest } = chart;
  return rest;
}

/** Without shared dates, a chart that followed them keeps the same period as its own. */
export function setSharedDates(
  content: ReportContent,
  dates: SharedDates | null,
): ReportContent {
  const { charts, dates: before } = content.definition;
  if (dates) return withDefinition(content, { dates });
  return withDefinition(content, {
    dates: undefined,
    charts: charts.map((chart): ReportDraftChart => {
      if (isUnresolvedReportChart(chart) || chart.dates?.kind !== "inherit")
        return chart;
      if (!before)
        return isReportBacklogChart(chart) ? { ...chart, dates: null } : chart;
      return { ...chart, dates: { kind: "own", dates: before } };
    }),
  });
}

export const followSharedDates = (content: ReportContent): ReportContent =>
  content.definition.dates
    ? withDefinition(content, {
        charts: content.definition.charts.map(
          (chart): ReportDraftChart =>
            isUnresolvedReportChart(chart)
              ? chart
              : { ...chart, dates: { kind: "inherit" } },
        ),
      })
    : content;

export const pagesOf = (
  { definition }: ReportContent,
  newId: NewId,
): ReportPages =>
  definition.pages ?? startReportPages(definition.charts, newId);

/** Keeps the pages already on screen, so an edit names the groups a person sees. */
export const withPages = (
  content: ReportContent,
  pages: ReportPages,
): ReportContent =>
  content.definition.pages ? content : withDefinition(content, { pages });

function changePages(
  content: ReportContent,
  newId: NewId,
  change: PagesChange,
): ReportContent {
  const pages = attempt(() => change(pagesOf(content, newId)));
  return pages ? withDefinition(content, { pages }) : content;
}

export function addTab(
  content: ReportContent,
  newId: NewId,
): { content: ReportContent; tab: string } | null {
  const tab = newId();
  const pages = pagesOf(content, newId);
  if (pages.tabs.length >= MAX_REPORT_TABS) return null;
  return {
    tab,
    content: withDefinition(content, {
      pages: {
        ...pages,
        tabs: [
          ...pages.tabs,
          {
            id: tab,
            title: null,
            groups: [{ id: newId(), title: null, blocks: [] }],
          },
        ],
      },
    }),
  };
}

export const renameTab = (
  content: ReportContent,
  tab: string,
  title: string | null,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) =>
    changeTab(pages, tab, (each) => ({ ...each, title })),
  );

function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const item = list[from];
  if (item === undefined || to < 0 || to >= list.length) return [...list];
  const rest = list.filter((_, index) => index !== from);
  return [...rest.slice(0, to), item, ...rest.slice(to)];
}

export const moveTab = (
  content: ReportContent,
  tab: string,
  by: -1 | 1,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => {
    const at = pages.tabs.findIndex(({ id }) => id === tab);
    return { ...pages, tabs: moved(pages.tabs, at, at + by) };
  });

/** Its groups move to the page beside it, so removing a page never removes a chart. */
export const removeTab = (
  content: ReportContent,
  tab: string,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => {
    const at = pages.tabs.findIndex(({ id }) => id === tab);
    const gone = pages.tabs[at];
    const beside = pages.tabs[at === 0 ? 1 : at - 1];
    if (!gone || !beside) return pages;
    const kept = gone.groups.filter(({ blocks }) => blocks.length > 0);
    const joined = changeTab(pages, beside.id, (each) => ({
      ...each,
      groups: at === 0 ? [...kept, ...each.groups] : [...each.groups, ...kept],
    }));
    return { ...joined, tabs: joined.tabs.filter(({ id }) => id !== tab) };
  });

export const addGroup = (
  content: ReportContent,
  tab: string,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) =>
    changeTab(pages, tab, (each) => ({
      ...each,
      groups: [...each.groups, { id: newId(), title: null, blocks: [] }],
    })),
  );

const mapGroups = (
  pages: ReportPages,
  change: (group: ReportTab["groups"][number]) => ReportTab["groups"][number],
): ReportPages => ({
  ...pages,
  tabs: pages.tabs.map((tab) => ({ ...tab, groups: tab.groups.map(change) })),
});

export const renameGroup = (
  content: ReportContent,
  group: string,
  title: string | null,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) =>
    mapGroups(pages, (each) => (each.id === group ? { ...each, title } : each)),
  );

/** Its blocks join the group beside it on the same page; a page's only group stays. */
export const removeGroup = (
  content: ReportContent,
  group: string,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => ({
    ...pages,
    tabs: pages.tabs.map((tab) => {
      const at = tab.groups.findIndex(({ id }) => id === group);
      const gone = tab.groups[at];
      const beside = tab.groups[at === 0 ? 1 : at - 1];
      if (!gone || !beside) return tab;
      return {
        ...tab,
        groups: tab.groups
          .filter(({ id }) => id !== group)
          .map((each) =>
            each.id === beside.id
              ? {
                  ...each,
                  blocks:
                    at === 0
                      ? [...gone.blocks, ...each.blocks]
                      : [...each.blocks, ...gone.blocks],
                }
              : each,
          ),
      };
    }),
  }));

export function addWords(
  content: ReportContent,
  {
    kind,
    text,
    tab,
    newId,
  }: {
    kind: "heading" | "text";
    text: string;
    tab: string | null;
    newId: NewId;
  },
): ReportContent | null {
  const pages = pagesOf(content, newId);
  const blocks = pages.tabs.flatMap((each) =>
    each.groups.flatMap((group) => group.blocks),
  );
  const home = groupOn(pages, tab, newId);
  if (!home || blocks.length >= MAX_REPORT_BLOCKS) return null;
  const block: ReportBlock = {
    kind,
    id: newId(),
    text,
    size: { columns: REPORT_PAGE_COLUMNS, rows: 1 },
  };
  return withDefinition(content, {
    pages: placeReportBlock(home.pages, home.group, block, home.at),
  });
}

export const changeWords = (
  content: ReportContent,
  id: string,
  text: string,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) =>
    mapGroups(pages, (group) => ({
      ...group,
      blocks: group.blocks.map((block) =>
        block.kind !== "chart" && block.id === id ? { ...block, text } : block,
      ),
    })),
  );

export const removeWords = (
  content: ReportContent,
  id: string,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) =>
    mapGroups(pages, (group) => ({
      ...group,
      blocks: group.blocks.filter(
        (block) => block.kind === "chart" || block.id !== id,
      ),
    })),
  );

export const placeBlock = (
  content: ReportContent,
  id: string,
  group: string,
  at: number,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => moveReportBlock(pages, id, group, at));

/** One place along the page: past the end of a group goes into the next one. */
export function stepBlock(
  content: ReportContent,
  id: string,
  by: -1 | 1,
  newId: NewId,
): ReportContent {
  const pages = pagesOf(content, newId);
  for (const { groups } of pages.tabs) {
    const inGroup = groups.findIndex(({ blocks }) =>
      blocks.some((block) => blockId(block) === id),
    );
    const group = groups[inGroup];
    if (!group) continue;
    const at = group.blocks.findIndex((block) => blockId(block) === id) + by;
    const based = withDefinition(content, { pages });
    if (at >= 0 && at < group.blocks.length)
      return placeBlock(based, id, group.id, at, newId);
    const next = groups[inGroup + by];
    return next
      ? placeBlock(based, id, next.id, by === 1 ? 0 : next.blocks.length, newId)
      : content;
  }
  return content;
}

export function sendBlockToTab(
  content: ReportContent,
  id: string,
  tab: string,
  newId: NewId,
): ReportContent {
  return changePages(content, newId, (pages) => {
    const home = groupOn(pages, tab, newId);
    return home ? moveReportBlock(home.pages, id, home.group, home.at) : pages;
  });
}

const within = (value: number, most: number) =>
  Math.min(most, Math.max(1, Math.round(value)));

export const resizeBlock = (
  content: ReportContent,
  id: string,
  { columns, rows }: ReportBlockSize,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) =>
    resizeReportBlock(pages, id, {
      columns: within(columns, REPORT_PAGE_COLUMNS),
      rows: within(rows, MAX_REPORT_BLOCK_ROWS),
    }),
  );

export const blockOf = (
  { definition }: ReportContent,
  id: string,
): ReportBlock | null =>
  definition.pages?.tabs
    .flatMap(({ groups }) => groups.flatMap(({ blocks }) => blocks))
    .find((block) => blockId(block) === id) ?? null;

export const setSharedFilter = (
  content: ReportContent,
  field: ReportFilterField,
  value: string | null,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => {
    const known = pages.filters.find((filter) => filter.field === field);
    const rest = pages.filters.filter((filter) => filter !== known);
    if (value === null) return { ...pages, filters: rest };
    return {
      ...pages,
      filters: known
        ? pages.filters.map((filter) =>
            filter === known ? { ...filter, value } : filter,
          )
        : [...rest, { field, value, except: [] }],
    };
  });

export const exceptFromFilter = (
  content: ReportContent,
  field: ReportFilterField,
  chart: string,
  except: boolean,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => ({
    ...pages,
    filters: pages.filters.map((filter) => {
      if (filter.field !== field) return filter;
      const others = filter.except.filter((id) => id !== chart);
      return { ...filter, except: except ? [...others, chart] : others };
    }),
  }));

export type ConnectionEffect = ReportConnection["effect"] | "none";

export const effectBetween = (
  { definition }: ReportContent,
  from: string,
  to: string,
): ConnectionEffect =>
  definition.pages?.connections.find(
    (each) => each.from === from && each.to === to,
  )?.effect ?? "none";

export const connectCharts = (
  content: ReportContent,
  from: string,
  to: string,
  effect: ConnectionEffect,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => {
    const rest = pages.connections.filter(
      (each) => each.from !== from || each.to !== to,
    );
    return {
      ...pages,
      connections: effect === "none" ? rest : [...rest, { from, to, effect }],
    };
  });

export const linkOf = (
  { definition }: ReportContent,
  from: string,
): ReportLink | null =>
  definition.pages?.links.find((link) => link.from === from) ?? null;

export const linkChart = (
  content: ReportContent,
  from: string,
  link: Omit<ReportLink, "from"> | null,
  newId: NewId,
): ReportContent =>
  changePages(content, newId, (pages) => {
    const rest = pages.links.filter((each) => each.from !== from);
    return { ...pages, links: link ? [...rest, { from, ...link }] : rest };
  });
