import { type BacklogFilters, siteToday } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  newestMoveFirst,
  type WorkBucketSize,
  type WorkMovementKind,
} from "@hum/session/work-movement";
import {
  type DatedWorkReport,
  DEFAULT_WORK_PRESET,
  dayCount,
  NO_WORK_FILTERS,
  parseWorkReport,
  rowsOf,
  shiftWorkDates,
  type WorkBucketRead,
  type WorkDates,
  type WorkMoveRead,
  type WorkMovesRead,
  type WorkMoveTotalsRead,
  type WorkReportRead,
  type WorkStretch,
  wholeStretch,
  workDays,
  workMovesQuery,
  workPresets,
  workReportQuery,
  workRowSize,
} from "@hum/session/work-report";
import type { Answer } from "../auth/api.ts";
import type { ComplianceError } from "../pm-compliance/api.ts";
import type { ComplianceCache } from "../pm-compliance/cache.ts";
import { readStatus } from "../pms/contents.ts";
import type { WorkReportApi } from "./work-report-api.ts";

/** What the Work report is asked for. */
export interface WorkChoice {
  dates: WorkDates;
  filters: BacklogFilters;
}

export interface WorkAnswer {
  /** The choice it answers. */
  key: string;
  choice: WorkChoice;
  read: WorkReportRead;
  savedAt: number;
}

export type WorkStatus = "idle" | "loading" | "failed" | "gone";

/** A move's own name in its list, whatever comes before it. */
export const moveKey = ({ id, index }: Pick<WorkMoveRead, "id" | "index">) =>
  `${id}:${index}`;

/**
 * What makes a row the same one: its first day, and whether it is a day, a
 * week or a month. The running row's last day moves on at midnight.
 */
export interface RowChoice {
  from: string;
  size: WorkBucketSize;
}

/** The jobs a sheet is opened on: a row, or all the dates. */
export interface JobsChoice {
  row: RowChoice | null;
  kind: WorkMovementKind | null;
}

export interface JobsList {
  /** The figures it was read for. */
  key: string;
  /** The dates, row and kind it was opened on, whatever the figures say since. */
  selection: string;
  /** The days it is for. */
  from: string;
  to: string;
  asOf: string;
  totals: WorkMoveTotalsRead;
  total: number;
  rows: WorkMoveRead[];
  cursor: string | null;
}

export type JobsNotice = "changed" | "failed" | null;

export interface JobsState extends JobsChoice {
  /** Null until the first page of this choice has come. */
  list: JobsList | null;
  /** Every kind's count, kept while another kind of the same dates loads. */
  totals: WorkMoveTotalsRead | null;
  busy: boolean;
  notice: JobsNotice;
  /** `Show more` found what the notice says. */
  foundByMore: boolean;
  /** How many times the jobs failed to load, so each is said. */
  failures: number;
  /** The row to come back to after a job. Null for a list newly opened. */
  back: string | null;
}

export interface WorkReportStore {
  now(): number;
  choice(): WorkChoice;
  /** The site's day, by Hum's clock once it has answered. */
  today(): string;
  days(): ReportDays;
  /** The dates `Earlier` or `Later` goes to; null when it is off. */
  shifted(way: "earlier" | "later"): ReportDays | null;
  choose(change: Partial<WorkChoice>): void;
  shift(way: "earlier" | "later"): void;
  status(): WorkStatus;
  /** `Try again` is reading, so what failed still shows. */
  retrying(): boolean;
  /** How many times the report failed to load, so each is said. */
  failures(): number;
  /** The last report loaded. It stays while another loads or fails. */
  answer(): WorkAnswer | null;
  /** The last report answers what is chosen now. */
  current(): boolean;
  /**
   * The page is on screen with a connection. It asks as this turns true, and
   * lets go of what is on its way as it turns false.
   */
  follow(on: boolean): void;
  reload(): void;
  /** The row whose jobs were opened last, marked in the table and the chart. */
  row(): RowChoice | null;
  /** Null with no list open. */
  jobs(): JobsState | null;
  /** The list closes under a job of its own. It opens on that row again. */
  leaveFor(key: string): void;
  /**
   * The person has scrolled while that list is still being read: it comes
   * back to this row instead, or, at its top, to none.
   */
  hold(key: string | null): void;
  /**
   * `Right now` was counted under the filters chosen now. Its counts never
   * follow the dates.
   */
  countsStand(pressed: WorkAnswer): boolean;
  /**
   * Whether the date and sum rows of this report open their jobs, as
   * `openJobs` asks at the press.
   */
  rowsStand(pressed: WorkAnswer): boolean;
  /**
   * `pressed` is the report the button was drawn from. Once the dates chosen
   * are others, a press on it does nothing.
   */
  openJobs(choice: JobsChoice, pressed: WorkAnswer): void;
  chooseKind(kind: WorkMovementKind | null, pressed: WorkAnswer): void;
  closeJobs(): void;
  moreJobs(pressed: WorkAnswer): void;
  retryJobs(): void;
  /** Reads the figures and the jobs again, so they agree. */
  refreshJobs(): void;
  /** Leaves the page: nothing on its way is used, and its list closes. */
  leave(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

const keyOf = ({ dates, filters }: WorkChoice): string =>
  JSON.stringify([
    typeof dates === "string" ? dates : [dates.from, dates.to],
    filters.asset,
    filters.location,
    filters.priority,
    filters.assignee,
  ]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A saved choice, or an error, which reads as nothing saved. */
function readChoice(value: unknown): WorkChoice {
  const { dates, filters } = value as {
    dates: unknown;
    filters: Record<string, unknown>;
  };
  const id = (field: string) => {
    const each = filters[field];
    if (each === null || typeof each === "string") return each;
    throw new Error("filters");
  };
  const preset = workPresets.find((each) => each === dates);
  const { from, to } = (preset ? {} : dates) as Partial<ReportDays>;
  if (!preset && !(DAY.test(from ?? "") && DAY.test(to ?? "")))
    throw new Error("dates");
  return {
    dates: preset ?? { from: String(from), to: String(to) },
    filters: {
      asset: id("asset"),
      location: id("location"),
      priority: id("priority"),
      assignee: id("assignee"),
    },
  };
}

const sameDays = (a: ReportDays, b: ReportDays) =>
  a.from === b.from && a.to === b.to;

/** The row a list is open on, when the report still has it. */
export const chosenRow = (
  report: DatedWorkReport,
  row: RowChoice | null,
): WorkBucketRead | null =>
  (row?.size === workRowSize(dayCount(report)) &&
    rowsOf(report).find(({ from }) => from === row.from)) ||
  null;

/** What a list is for. Null once its row has gone: never all the dates. */
const stretchOf = (
  report: DatedWorkReport,
  row: RowChoice | null,
): WorkStretch | null => (row ? chosenRow(report, row) : wholeStretch(report));

/** Work that moved since the report was read, or a page that no longer fits. */
const CHANGED = ["records_changed", "figures_changed", "cursor_invalid"];
/** How often one choice reads the figures again by itself. */
const SENT_BACK = 1;

const errorOf = (answer: Answer<unknown, ComplianceError>): string | null =>
  answer.kind === "refused" ? answer.error.error : null;

/**
 * The Work report as one person reads it at one site. Every request takes the
 * next turn, so an answer to an older choice is dropped when it comes.
 */
export function workReportStore({
  api,
  cache,
  timeZone,
  now,
  onLost,
}: {
  api: WorkReportApi;
  cache: ComplianceCache;
  timeZone: string;
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): WorkReportStore {
  const listeners = new Set<() => void>();
  const kept = cache.work((value) => {
    const { choice, sent } = value as { choice: unknown; sent: unknown };
    return { choice: readChoice(choice), read: parseWorkReport(sent) };
  });
  let answer: WorkAnswer | null = kept && {
    key: keyOf(kept.value.choice),
    choice: kept.value.choice,
    read: kept.value.read,
    savedAt: kept.savedAt,
  };
  // The dates of the report this phone holds, so it opens on them offline.
  let choice: WorkChoice = kept?.value.choice ?? {
    dates: DEFAULT_WORK_PRESET,
    filters: NO_WORK_FILTERS,
  };
  let status: WorkStatus = "idle";
  let version = 0;
  let on = false;
  let closed = false;
  let asking: AbortController | null = null;
  let listing: AbortController | null = null;

  let row: RowChoice | null = null;
  let opened: JobsChoice | null = null;
  let totals: WorkMoveTotalsRead | null = null;
  let list: JobsList | null = null;
  let notice: JobsNotice = null;
  let foundByMore = false;
  let jobFailures = 0;
  /** `Try again` under the jobs is reading, so its notice stays. */
  let again = false;
  let failures = 0;
  let retrying = false;
  /** The row a job was opened from, until the list has been read again. */
  let left: WorkMoveRead | null = null;
  /** The row to come back to: that one, or the next where it has gone. */
  let back: string | null = null;
  /** From a job being opened until its list has been read again. */
  let returning = false;
  /** The choice of jobs Hum's changed figures sent back, and how often. */
  let sentBack = { key: "", times: 0 };

  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const today = () =>
    siteToday(new Date(answer?.read.as_of ?? now()), timeZone);
  const days = () => workDays(choice.dates, today());
  const current = () => answer?.key === keyOf(choice);
  const settled = () => current() && asking === null;

  const stopList = () => {
    listing?.abort();
    listing = null;
  };
  const stop = () => {
    asking?.abort();
    asking = null;
    stopList();
    if (status === "loading") status = "idle";
    retrying = false;
  };
  const shut = () => {
    opened = null;
    list = null;
    totals = null;
    notice = null;
    again = false;
    left = null;
    back = null;
    returning = false;
  };
  const drop = () => {
    answer = null;
    row = null;
    shut();
  };
  const lost = (error: string | null) => {
    drop();
    onLost(error === "session_ended" ? "session_ended" : "signed_out");
  };

  /** The figures the open list belongs to, once they are settled. */
  const asked = (): {
    key: string;
    stretch: WorkStretch;
    asOf: string;
    filters: BacklogFilters;
    kind: WorkMovementKind | null;
  } | null => {
    const report = answer?.read.report;
    if (!opened || !answer || !report || !current()) return null;
    const stretch = stretchOf(report, opened.row);
    if (!stretch) return null;
    return {
      key: JSON.stringify([
        stretch.from,
        stretch.to,
        stretch.version,
        choice.filters,
        opened.kind,
      ]),
      stretch,
      asOf: answer.read.as_of,
      filters: choice.filters,
      kind: opened.kind,
    };
  };
  const rowOf = (key: string | null) =>
    list?.rows.find((each) => moveKey(each) === key) ?? null;
  const selection = () => JSON.stringify([keyOf(choice), opened]);

  /** The list, unless the figures are for other days since. */
  const listed = () => {
    const report = answer?.read.report;
    if (!opened || !report || list?.selection !== selection()) return null;
    const stretch = stretchOf(report, opened.row);
    return stretch && sameDays(list, stretch) ? list : null;
  };

  /** What was pressed is for the dates chosen now. */
  const stands = ({ key, read }: WorkAnswer) => {
    const report = answer?.read.report;
    return (
      current() &&
      key === answer?.key &&
      !!report &&
      !!read.report &&
      sameDays(report, read.report)
    );
  };

  /** What a refused list does next. */
  const refused = (
    result: Answer<unknown, ComplianceError>,
    byMore: boolean,
  ) => {
    const error = errorOf(result);
    const read = readStatus(result);
    if (read === "signed_out") return lost(error);
    const denied = read === "gone" || error === "access_ended";
    if (denied) {
      list = null;
      totals = null;
    }
    // The report itself says whether this person may still see it, or what
    // its figures are now. Work that keeps moving would ask for ever.
    if (denied || error === "figures_changed") {
      const key = selection();
      const times = sentBack.key === key ? sentBack.times : 0;
      if (times < SENT_BACK) {
        sentBack = { key, times: times + 1 };
        return void load();
      }
    }
    again = false;
    foundByMore = byMore;
    notice = error !== null && CHANGED.includes(error) ? "changed" : "failed";
    if (notice === "failed") jobFailures += 1;
  };

  const loadJobs = async () => {
    const ask = asked();
    if (!ask || !settled() || !on) return;
    stopList();
    const mine = new AbortController();
    listing = mine;
    if (!again) notice = null;
    const selected = selection();
    // As far down as before if nothing changed. After a job, as far as its
    // row, or as where it would be: newer moves may have pushed it down.
    const wanted = list?.key === ask.key ? list.rows.length : 0;
    const reached = (target: WorkMoveRead | null, moves: WorkMoveRead[]) =>
      !target ||
      moves.some(
        (each) =>
          moveKey(each) === moveKey(target) ||
          newestMoveFirst(each, target) > 0,
      );
    changed();
    let next: JobsList | null = null;
    do {
      const result: Answer<WorkMovesRead, ComplianceError> = await api.moves(
        workMovesQuery({ ...ask, cursor: next?.cursor ?? null }),
        mine.signal,
      );
      if (listing !== mine) return;
      if (result.kind !== "ok") {
        listing = null;
        refused(result, false);
        return changed();
      }
      const { totals: counts, total, moves, next_cursor } = result.value;
      const was = next as JobsList | null;
      // A cursor that leads nowhere new would be read for ever.
      const cursor = next_cursor === was?.cursor ? null : next_cursor;
      next = was
        ? { ...was, rows: [...was.rows, ...moves], cursor }
        : {
            key: ask.key,
            selection: selected,
            from: ask.stretch.from,
            to: ask.stretch.to,
            asOf: ask.asOf,
            totals: counts,
            total,
            rows: moves,
            cursor,
          };
    } while (
      next.cursor !== null &&
      (next.rows.length < wanted || !reached(left, next.rows))
    );
    listing = null;
    if (returning) {
      const { rows } = next;
      const target = left;
      const row =
        target &&
        (rows.find((each) => moveKey(each) === moveKey(target)) ??
          rows.find((each) => newestMoveFirst(each, target) > 0) ??
          rows.at(-1));
      back = row ? moveKey(row) : null;
      left = null;
      returning = false;
    }
    list = next;
    totals = next.totals;
    notice = null;
    again = false;
    sentBack = { key: "", times: 0 };
    changed();
  };

  const moreJobs = async () => {
    const ask = asked();
    const was = list;
    if (!ask || !on || listing || !settled()) return;
    if (!was || was.cursor === null || was.key !== ask.key) return;
    const mine = new AbortController();
    listing = mine;
    if (!again) notice = null;
    changed();
    const result = await api.moves(
      workMovesQuery({ ...ask, asOf: was.asOf, cursor: was.cursor }),
      mine.signal,
    );
    if (listing !== mine) return;
    listing = null;
    if (result.kind === "ok") {
      notice = null;
      again = false;
      list = {
        ...was,
        rows: [...was.rows, ...result.value.moves],
        cursor: result.value.next_cursor,
      };
    } else refused(result, true);
    changed();
  };

  const load = async (recut = false): Promise<void> => {
    if (closed || !on) return;
    stop();
    const mine = new AbortController();
    asking = mine;
    status = "loading";
    const chosen = choice;
    const query = workReportQuery(chosen, today());
    changed();
    const result = await api.report(query, mine.signal);
    if (asking !== mine) return;
    asking = null;
    retrying = false;
    const read = readStatus(result);
    if (result.kind === "ok") {
      status = "idle";
      answer = {
        key: keyOf(chosen),
        choice: chosen,
        read: result.value.read,
        savedAt: now(),
      };
      cache.saveWork({ choice: chosen, sent: result.value.sent }, now());
      const { report } = answer.read;
      // A list goes with its row.
      if (opened?.row && !(report && chosenRow(report, opened.row))) shut();
      // The same row can have new days. Its list is read for them, as far as
      // the job that was come back to.
      if (back && !returning && !listed()) {
        left = rowOf(back);
        returning = left !== null;
      }
      // Hum's day can cut the dates up another way than this phone's clock.
      if (!recut && workReportQuery(chosen, today()) !== query)
        return load(true);
      void loadJobs();
      if (!listing) again = false;
    } else if (read === "gone" || errorOf(result) === "access_ended") {
      drop();
      cache.forget();
      status = "gone";
    } else if (read === "signed_out") {
      status = "idle";
      lost(errorOf(result));
    } else {
      status = "failed";
      failures += 1;
      again = false;
      if (opened) {
        notice = "failed";
        foundByMore = false;
        jobFailures += 1;
      }
    }
    changed();
  };

  const choose = (change: Partial<WorkChoice>) => {
    const next = { ...choice, ...change };
    if (keyOf(next) === keyOf(choice)) return;
    stop();
    choice = next;
    row = null;
    shut();
    if (status === "failed") status = "idle";
    void load();
    changed();
  };
  const shifted = (way: "earlier" | "later") =>
    shiftWorkDates(days(), way, today());

  return {
    now,
    choice: () => choice,
    today,
    days,
    shifted,
    choose,
    shift: (way) => {
      const dates = shifted(way);
      if (dates) choose({ dates });
    },
    status: () => status,
    retrying: () => retrying,
    failures: () => failures,
    answer: () => answer,
    current,
    follow: (next) => {
      if (closed || next === on) return;
      on = next;
      if (on) void load();
      else {
        stop();
        again = false;
        changed();
      }
    },
    reload: () => {
      const failed = status === "failed";
      again = failed && notice === "failed";
      void load();
      retrying = failed && asking !== null;
      if (!asking) again = false;
      changed();
    },
    countsStand: ({ choice: { filters } }) =>
      keyOf({ ...choice, filters }) === keyOf(choice),
    rowsStand: stands,
    row: () => row,
    jobs: () => {
      if (!opened) return null;
      const shown = listed();
      return {
        ...opened,
        list: shown,
        // Another kind of the same days has the same counts of each.
        totals:
          shown || !list || list.selection !== selection() ? totals : null,
        busy: listing !== null || (status === "loading" && on),
        notice,
        foundByMore,
        failures: jobFailures,
        back,
      };
    },
    openJobs: (next, pressed) => {
      if (!stands(pressed)) return;
      stopList();
      shut();
      opened = next;
      row = next.row;
      void loadJobs();
      changed();
    },
    leaveFor: (key) => {
      left = rowOf(key);
      back = left && key;
      returning = left !== null;
    },
    hold: (key) => {
      if (!returning) return;
      left = rowOf(key);
      back = left && key;
    },
    chooseKind: (kind, pressed) => {
      if (!opened || opened.kind === kind || !stands(pressed)) return;
      left = null;
      back = null;
      returning = false;
      opened = { ...opened, kind };
      stopList();
      notice = null;
      again = false;
      void loadJobs();
      changed();
    },
    closeJobs: () => {
      if (!opened) return;
      stopList();
      shut();
      changed();
    },
    moreJobs: (pressed) => {
      if (stands(pressed)) void moreJobs();
    },
    retryJobs: () => {
      again = notice === "failed";
      // What failed is read again: the figures, the next page or the list.
      if (status === "failed" || !settled()) void load();
      else if (foundByMore && list?.key === asked()?.key) void moreJobs();
      else void loadJobs();
      if (!asking && !listing) again = false;
    },
    refreshJobs: () => {
      notice = null;
      again = false;
      sentBack = { key: "", times: 0 };
      void load();
    },
    leave: () => {
      on = false;
      stop();
      row = null;
      shut();
      changed();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      closed = true;
      on = false;
      stop();
      listeners.clear();
    },
  };
}
