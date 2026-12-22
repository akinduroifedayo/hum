import { backlogFilterFields } from "./backlog-report.ts";
import {
  exactly,
  listOf,
  NO_CREW,
  nameOf,
  oneOf,
  type ReportField,
  ReportProblem,
  unique,
  uuidOf,
} from "./report-parse.ts";
import { priorities } from "./work-order-priority.ts";

export const REPORT_PAGE_COLUMNS = 12;
export const MAX_REPORT_BLOCK_ROWS = 12;
export const MAX_REPORT_TABS = 20;
export const MAX_REPORT_BLOCKS = 100;
export const MAX_REPORT_TEXT = 2000;

export const reportFilterFields = [
  ...backlogFilterFields,
  "crew",
  "part",
  "storeroom",
] as const;
export type ReportFilterField = (typeof reportFilterFields)[number];

export interface ReportBlockSize {
  readonly columns: number;
  readonly rows: number;
}

/** Blocks flow in order, so two can never overlap. */
export type ReportBlock =
  | {
      readonly kind: "chart";
      readonly chart: string;
      readonly size: ReportBlockSize;
    }
  | {
      readonly kind: "heading" | "text";
      readonly id: string;
      readonly text: string;
      readonly size: ReportBlockSize;
    };

export interface ReportBlockGroup {
  readonly id: string;
  readonly title: string | null;
  readonly blocks: readonly ReportBlock[];
}

export interface ReportTab {
  readonly id: string;
  readonly title: string | null;
  readonly groups: readonly ReportBlockGroup[];
}

/** Replaces the same filter on every chart that has it, but for `except`. */
export interface ReportSharedFilter {
  readonly field: ReportFilterField;
  readonly value: string;
  readonly except: readonly string[];
}

/** What selecting in one chart does to another; with none, nothing. */
export interface ReportConnection {
  readonly from: string;
  readonly to: string;
  readonly effect: "filter" | "highlight";
}

/** A report a chart's selection opens, and what goes along besides it. */
export interface ReportLink {
  readonly from: string;
  readonly report: string;
  readonly pass: {
    readonly dates: boolean;
    readonly filters: readonly ReportFilterField[];
  };
}

/** Where each of a report's charts shows, exactly once, and how they connect. */
export interface ReportPages {
  readonly tabs: readonly ReportTab[];
  readonly filters: readonly ReportSharedFilter[];
  readonly connections: readonly ReportConnection[];
  readonly links: readonly ReportLink[];
}

interface PlacedChart {
  readonly id: string;
  readonly dates: { readonly kind: string } | null;
  readonly filters: object;
}

const hasDates = ({ dates }: PlacedChart) =>
  dates !== null && dates.kind !== "live";

const DEFAULT_SIZE: ReportBlockSize = { columns: 6, rows: 4 };

const blockId = (block: ReportBlock) =>
  block.kind === "chart" ? block.chart : block.id;

const blocksOf = ({ tabs }: Pick<ReportPages, "tabs">) =>
  tabs.flatMap(({ groups }) => groups.flatMap(({ blocks }) => blocks));

function wholeUpTo(value: unknown, most: number): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > most
  )
    throw new ReportProblem("pages");
  return value;
}

function sizeOf(value: unknown): ReportBlockSize {
  const { columns, rows } = exactly(value, ["columns", "rows"], "pages");
  return {
    columns: wholeUpTo(columns, REPORT_PAGE_COLUMNS),
    rows: wholeUpTo(rows, MAX_REPORT_BLOCK_ROWS),
  };
}

/** Text a person writes in a report, line breaks kept. */
export function reportTextOf(value: unknown, field: ReportField): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (
    text.length === 0 ||
    text.length > MAX_REPORT_TEXT ||
    /[\p{Cc}\p{Cs}]/u.test(text.replaceAll("\n", ""))
  )
    throw new ReportProblem(field);
  return text;
}

function blockOf(value: unknown): ReportBlock {
  if (typeof value === "object" && value && "chart" in value) {
    const given = exactly(value, ["kind", "chart", "size"], "pages");
    return {
      kind: oneOf(given.kind, ["chart"], "pages"),
      chart: uuidOf(given.chart, "pages"),
      size: sizeOf(given.size),
    };
  }
  const given = exactly(value, ["kind", "id", "text", "size"], "pages");
  const kind = oneOf(given.kind, ["heading", "text"], "pages");
  return {
    kind,
    id: uuidOf(given.id, "pages"),
    text:
      kind === "heading"
        ? nameOf(given.text, "pages")
        : reportTextOf(given.text, "pages"),
    size: sizeOf(given.size),
  };
}

const titleOf = (value: unknown) =>
  value === null ? null : nameOf(value, "pages");

function groupOf(value: unknown): ReportBlockGroup {
  const given = exactly(value, ["id", "title", "blocks"], "pages");
  return {
    id: uuidOf(given.id, "pages"),
    title: titleOf(given.title),
    blocks: listOf(given.blocks, blockOf, "pages"),
  };
}

function tabOf(value: unknown): ReportTab {
  const given = exactly(value, ["id", "title", "groups"], "pages");
  return {
    id: uuidOf(given.id, "pages"),
    title: titleOf(given.title),
    groups: listOf(given.groups, groupOf, "pages"),
  };
}

export function reportFilterValue(
  field: ReportFilterField,
  value: unknown,
): string {
  if (field === "priority")
    return oneOf(value, priorities.map(String), "pages");
  return field === "crew" && value === NO_CREW
    ? NO_CREW
    : uuidOf(value, "pages");
}

export function parseReportPages(
  value: unknown,
  charts: readonly PlacedChart[],
): ReportPages {
  const given = exactly(
    value,
    ["tabs", "filters", "connections", "links"],
    "pages",
  );
  const chartAt = (each: unknown): PlacedChart => {
    const chart = charts.find(({ id }) => id === uuidOf(each, "pages"));
    if (!chart) throw new ReportProblem("pages");
    return chart;
  };

  const tabs = listOf(given.tabs, tabOf, "pages");
  const groups = tabs.flatMap((tab) => tab.groups);
  const blocks = blocksOf({ tabs });
  if (
    tabs.length === 0 ||
    tabs.length > MAX_REPORT_TABS ||
    groups.length > MAX_REPORT_BLOCKS ||
    blocks.length > MAX_REPORT_BLOCKS
  )
    throw new ReportProblem("pages");
  unique([...tabs, ...groups], ({ id }) => id, "pages");
  unique(blocks, blockId, "pages");
  const placed = blocks.flatMap((block) =>
    block.kind === "chart" ? [chartAt(block.chart)] : [],
  );
  if (placed.length !== charts.length) throw new ReportProblem("pages");

  const filters = listOf(
    given.filters,
    (each): ReportSharedFilter => {
      const filter = exactly(each, ["field", "value", "except"], "pages");
      const field = oneOf(filter.field, reportFilterFields, "pages");
      return {
        field,
        value: reportFilterValue(field, filter.value),
        except: unique(
          listOf(filter.except, (id) => chartAt(id).id, "pages"),
          (id) => id,
          "pages",
        ),
      };
    },
    "pages",
  );
  const connections = listOf(
    given.connections,
    (each): ReportConnection => {
      const connection = exactly(each, ["from", "to", "effect"], "pages");
      const from = chartAt(connection.from).id;
      const to = chartAt(connection.to).id;
      if (from === to) throw new ReportProblem("pages");
      return {
        from,
        to,
        effect: oneOf(connection.effect, ["filter", "highlight"], "pages"),
      };
    },
    "pages",
  );
  const links = listOf(
    given.links,
    (each): ReportLink => {
      const link = exactly(each, ["from", "report", "pass"], "pages");
      const pass = exactly(link.pass, ["dates", "filters"], "pages");
      const from = chartAt(link.from);
      if (typeof pass.dates !== "boolean" || (pass.dates && !hasDates(from)))
        throw new ReportProblem("pages");
      return {
        from: from.id,
        report: uuidOf(link.report, "pages"),
        pass: {
          dates: pass.dates,
          filters: unique(
            listOf(
              pass.filters,
              (each) => {
                const field = oneOf(each, reportFilterFields, "pages");
                if (!Object.hasOwn(from.filters, field))
                  throw new ReportProblem("pages");
                return field;
              },
              "pages",
            ),
            (field) => field,
            "pages",
          ),
        },
      };
    },
    "pages",
  );
  return {
    tabs,
    filters: unique(filters, ({ field }) => field, "pages"),
    connections: unique(
      connections,
      ({ from, to }) => `${from}:${to}`,
      "pages",
    ),
    links: unique(links, ({ from }) => from, "pages"),
  };
}

const chartBlock = ({ id }: Pick<PlacedChart, "id">): ReportBlock => ({
  kind: "chart",
  chart: id,
  size: DEFAULT_SIZE,
});

/** One tab with every chart in order, for a report that has no pages yet. */
export const startReportPages = (
  charts: readonly Pick<PlacedChart, "id">[],
  newId: () => string,
): ReportPages => ({
  tabs: [
    {
      id: newId(),
      title: null,
      groups: [{ id: newId(), title: null, blocks: charts.map(chartBlock) }],
    },
  ],
  filters: [],
  connections: [],
  links: [],
});

const mapGroups = (
  pages: ReportPages,
  change: (group: ReportBlockGroup) => ReportBlockGroup,
): ReportPages => ({
  ...pages,
  tabs: pages.tabs.map((tab) => ({ ...tab, groups: tab.groups.map(change) })),
});

/** Puts a block at a place in a group; an unknown group is refused. */
export function placeReportBlock(
  pages: ReportPages,
  group: string,
  block: ReportBlock,
  at: number,
): ReportPages {
  if (!pages.tabs.some((tab) => tab.groups.some(({ id }) => id === group)))
    throw new ReportProblem("pages");
  return mapGroups(pages, (each) =>
    each.id === group
      ? {
          ...each,
          blocks: [
            ...each.blocks.slice(0, at),
            block,
            ...each.blocks.slice(at),
          ],
        }
      : each,
  );
}

/** Moves a block within its group, to another group or to another tab. */
export function moveReportBlock(
  pages: ReportPages,
  id: string,
  group: string,
  at: number,
): ReportPages {
  const block = blocksOf(pages).find((each) => blockId(each) === id);
  if (!block) throw new ReportProblem("pages");
  const without = mapGroups(pages, (each) => ({
    ...each,
    blocks: each.blocks.filter((other) => blockId(other) !== id),
  }));
  return placeReportBlock(without, group, block, at);
}

export function resizeReportBlock(
  pages: ReportPages,
  id: string,
  size: ReportBlockSize,
): ReportPages {
  const kept = sizeOf(size);
  return mapGroups(pages, (group) => ({
    ...group,
    blocks: group.blocks.map((block) =>
      blockId(block) === id ? { ...block, size: kept } : block,
    ),
  }));
}

/**
 * The pages after the report's charts change: a removed chart leaves with its
 * connections, and a new one joins the end of the last tab that has a group.
 * What a link passes is kept only while its chart still has it.
 */
export function fitReportPages(
  pages: ReportPages,
  charts: readonly PlacedChart[],
): ReportPages {
  const has = (id: string) => charts.some((chart) => chart.id === id);
  const placed = new Set(blocksOf(pages).map(blockId));
  const fresh = charts.filter(({ id }) => !placed.has(id)).map(chartBlock);
  const last = pages.tabs.flatMap(({ groups }) => groups).at(-1);
  if (fresh.length > 0 && !last) throw new ReportProblem("pages");
  const fitted = mapGroups(pages, (group) => ({
    ...group,
    blocks: [
      ...group.blocks.filter(
        (block) => block.kind !== "chart" || has(block.chart),
      ),
      ...(group.id === last?.id ? fresh : []),
    ],
  }));
  return {
    ...fitted,
    filters: pages.filters.map((filter) => ({
      ...filter,
      except: filter.except.filter(has),
    })),
    connections: pages.connections.filter(
      ({ from, to }) => has(from) && has(to),
    ),
    links: pages.links.flatMap((link) => {
      const from = charts.find(({ id }) => id === link.from);
      return from
        ? [
            {
              ...link,
              pass: {
                dates: link.pass.dates && hasDates(from),
                filters: link.pass.filters.filter((field) =>
                  Object.hasOwn(from.filters, field),
                ),
              },
            },
          ]
        : [];
    }),
  };
}

/** The same arrangement for copied charts, `chartIds` giving each its new id. */
export function copyReportPages(
  pages: ReportPages,
  chartIds: ReadonlyMap<string, string>,
  newId: () => string,
): ReportPages {
  const copied = (chart: string): string => {
    const id = chartIds.get(chart);
    if (id === undefined) throw new ReportProblem("pages");
    return id;
  };
  return {
    tabs: pages.tabs.map((tab) => ({
      ...tab,
      id: newId(),
      groups: tab.groups.map((group) => ({
        ...group,
        id: newId(),
        blocks: group.blocks.map((block) =>
          block.kind === "chart"
            ? { ...block, chart: copied(block.chart) }
            : { ...block, id: newId() },
        ),
      })),
    })),
    filters: pages.filters.map((filter) => ({
      ...filter,
      except: filter.except.map(copied),
    })),
    connections: pages.connections.map((connection) => ({
      ...connection,
      from: copied(connection.from),
      to: copied(connection.to),
    })),
    links: pages.links.map((link) => ({ ...link, from: copied(link.from) })),
  };
}

/** The arrangement alone: no words, records or other reports. */
export const blankReportPages = (pages: ReportPages): ReportPages => ({
  tabs: pages.tabs.map((tab) => ({
    ...tab,
    title: null,
    groups: tab.groups.map((group) => ({
      ...group,
      title: null,
      blocks: group.blocks.filter(({ kind }) => kind === "chart"),
    })),
  })),
  filters: [],
  connections: pages.connections,
  links: [],
});
