import { t } from "@hum/i18n/session";
import { isBacklogOrder } from "@hum/session";
import {
  type WorkMovementKind,
  workMovementKinds,
} from "@hum/session/work-movement";
import type { WorkMoveRead } from "@hum/session/work-report";
import {
  workJobsCounts,
  workJobsEmpty,
  workKindText,
  workMoreText,
  workMoveTime,
  workPath,
  workStatusText,
} from "@hum/session/work-report-words";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  startTransition,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Kbd } from "@/kbd.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { STOPS } from "../../activity-return-dom.ts";
import { WordsBy } from "../../people/WordsBy.tsx";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../../shell/States.tsx";
import type { IconId } from "../../shell-model.ts";
import { workOrderStatusIcon } from "../../work-order-status-icon.ts";
import {
  pageTop,
  recordPlace,
  returnToRecord,
  rowOf,
} from "../record-place.ts";
import {
  type Focus,
  focusAfterRefusal,
  focusNow,
  hasMoved,
  inSight,
  keepStill,
  noticeAfter,
  onlyHumKeepsStill,
  onlyThePage,
  onPersonScroll,
  onRecord,
  ownHeight,
  plannedScroll,
  putOutOfSight,
  type Stay,
  tallerBy,
  tookFocus,
  useNoticeEdge,
  useOneUpdate,
  whatTheyAreOn,
  windowSize,
} from "../stay-put.ts";
import {
  type PageChanges,
  PartChanging,
  usePartChanged,
} from "../whole-press.ts";
import { shows } from "../would-move.ts";
import type { WorkReportControl } from "./useWorkReport.ts";
import { jobsThatFit } from "./work-place.ts";
import type { MovesList } from "./work-read.ts";
import { backTo, jobsDrawn, moveKey, type WorkReturn } from "./work-return.ts";

const statusIcon = (row: WorkMoveRead): IconId =>
  isBacklogOrder(row)
    ? "status-approved"
    : row.status === "complete"
      ? "clock"
      : workOrderStatusIcon[row.status];

/** On a job, this key goes to `Refresh list`. */
const REFRESH_KEY = "R";

/** The rows on the page with those to come, each where it will be. */
function among(
  shown: readonly WorkMoveRead[],
  coming: readonly WorkMoveRead[],
): WorkMoveRead[] {
  const there = new Set(shown.map(moveKey));
  const at = new Map(coming.map((row, n) => [moveKey(row), n]));
  const all: WorkMoveRead[] = [];
  let next = 0;
  const upTo = (end: number) => {
    for (; next < end; next++) {
      const row = coming[next];
      if (row && !there.has(moveKey(row))) all.push(row);
    }
  };
  for (const row of shown) {
    upTo(at.get(moveKey(row)) ?? next);
    all.push(row);
  }
  upTo(coming.length);
  return all;
}

/** Those rows as they are now, with any that weren't among them at the end. */
function withRows(
  order: readonly WorkMoveRead[],
  shown: readonly WorkMoveRead[],
): WorkMoveRead[] {
  const now = new Map(shown.map((row) => [moveKey(row), row]));
  const all = order.map((row) => now.get(moveKey(row)) ?? row);
  const there = new Set(order.map(moveKey));
  return [...all, ...shown.filter((row) => !there.has(moveKey(row)))];
}

/** The jobs behind the figures: what moved leads, and today's status says Now. */
export function WorkJobs({
  report,
  title,
  now,
  timeZone,
  room,
  close,
  name,
  pageHeading,
  hadFocus,
  changes,
  onOpenOrder,
}: {
  report: WorkReportControl;
  title: string;
  /** The dates run to now. */
  now: boolean;
  timeZone: string;
  /** The height its rows have beside the report. */
  room: number;
  /** The drawer's own way out. */
  close?: ReactNode;
  /** Their own heading. */
  name: RefObject<HTMLHeadingElement | null>;
  pageHeading: RefObject<HTMLElement | null>;
  hadFocus: RefObject<Element | null>;
  changes: PageChanges;
  onOpenOrder: ((place: WorkReturn, id: string) => void) | undefined;
}) {
  const heading = useId();
  const { moves, place, show, today, online, keepsRows } = report;
  const { lookAtPage, mayLetIn } = report;
  const { list, current, notice } = moves;
  const section = useRef<HTMLElement>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  const failure = useRef<HTMLDivElement>(null);
  const wait = useRef<HTMLDivElement>(null);
  const showMore = useRef<HTMLButtonElement>(null);
  const counts = useRef<HTMLParagraphElement>(null);
  const countsToCome = useRef<HTMLParagraphElement>(null);
  const allDates = useRef<HTMLButtonElement>(null);
  /** The list drawn further than it is at first, and how many of its rows. */
  const [open, setOpen] = useState<{ of: string | null; to: number } | null>(
    null,
  );
  const listed = list?.key ?? null;
  const rows = list?.rows ?? [];
  const keys = rows.map(moveKey);
  // Back from a job: the list as it was left, until it has been read again.
  const [left, setLeft] = useState(() => report.recordPlace.current);
  const [endedLeft] = useState(report.endedAtArrival);
  /** Its room under the rows then stays, as they can be at the page's end. */
  const [returned] = useState(left !== null);
  /** The refusals this page has settled focus for. */
  const settled = useRef(moves.refusals);
  const readSince = moves.ended !== endedLeft;
  /** What stays still on screen, once their row has been put back. */
  const stay = useRef<Stay | null>(null);
  /** Their row has been put back at its place. */
  const placed = useRef(false);
  /** What was given focus last, by anyone but Hum. The browser may show it. */
  const given = useRef<Element | null>(null);
  /** What the person has done since. Once they chose, focus is theirs. */
  const moved = useRef<"scrolled" | "chose" | null>(null);
  /** The jobs there as `Show more` was pressed. */
  const before = useRef<readonly string[]>([]);
  /** Buttons that go once they have done what they are for, as drawn last. */
  const goes = useRef<{ again?: Element; more?: Element; dates?: Element }>({});
  /** The press that has begun and has not been a click yet. */
  const press = useRef<Event | null>(null);
  /** Hum is moving focus, not the person. */
  const byHum = useRef(false);
  /** That button has gone in this update, with focus on it. */
  const wentWithFocus = (which: keyof typeof goes.current) =>
    hadFocus.current !== null &&
    hadFocus.current === goes.current[which] &&
    tookFocus(hadFocus.current);
  /** What has focus and where, as it was before the next rows are drawn. */
  const focused = useRef<Focus | null>(null);
  const focusHeading = (to: HTMLElement | null) => {
    byHum.current = true;
    to?.focus({ preventScroll: true });
    byHum.current = false;
  };
  /**
   * A key must never act on a job that Hum has put out of view, so focus goes
   * to the list's heading, unless that is out of view too. Someone who hasn't
   * moved since they came back is put back on their row instead. Outside a
   * return only new rows can do that.
   */
  const watchFocus = (returning: boolean) => {
    const was = focused.current;
    if (
      was &&
      (returning ? moved.current !== null : was.row !== null) &&
      putOutOfSight(section.current, was)
    ) {
      if (inSight(section.current, name.current)) focusHeading(name.current);
      if (stay.current) stay.current = whatTheyAreOn(section.current);
    }
    focused.current = focusNow(section.current);
  };
  const watch = useRef(watchFocus);
  watch.current = watchFocus;
  const humScrolled = (by: number) => {
    if (focused.current) focused.current.scroll += by;
  };
  const old = !current || (left !== null && !readSince);
  /** The rows drawn last, and whether that was all there are. */
  const had = useRef<{ keys: readonly string[]; whole: boolean }>({
    keys: [],
    whole: false,
  });
  const toDraw = (keys: readonly string[]) => {
    if (open && open.of === listed) return Math.min(open.to, keys.length);
    // A return, and a hold, end with the row they ended with: none leaves by
    // itself, and none comes where `Show more` was.
    let end = 0;
    if (left || keepsRows.current) {
      const at = new Map(keys.map((key, n) => [key, n]));
      const last = had.current.keys.findLast((key) => at.has(key));
      if (last !== undefined)
        end = had.current.whole ? keys.length : 1 + (at.get(last) ?? 0);
      if (end > 0 && (placed.current || keepsRows.current)) return end;
    }
    return Math.max(end, jobsDrawn(keys, jobsThatFit(room), false, left));
  };
  const drawn = toDraw(keys);
  const { swap } = moves;
  /**
   * A person scrolls before the new rows are in, or the page has moved and
   * nothing says why, which can be the same. They keep the rows they have,
   * and the page is theirs: from here Hum writes no scroll position, and the
   * browser keeps what they see still if the page around it changes.
   */
  const letBrowser = useRef<(() => void) | null>(null);
  const scrolls = useRef(() => {});
  scrolls.current = () => {
    if (!left || readSince || rows.length === 0 || keepsRows.current) return;
    if (report.where !== left.where) return;
    keepsRows.current = true;
    moved.current ??= "scrolled";
    stay.current = null;
    letBrowser.current?.();
  };
  const look = useRef(() => {});
  look.current = () => {
    if (!left || readSince || !stay.current) return;
    const has = hasMoved(section.current, stay.current, given.current);
    if (has === "no") {
      // A new window size explains only a move that comes with it.
      stay.current = { ...stay.current, size: windowSize() };
      return;
    }
    // What they are on is kept for when the page is long enough again.
    if (has === "cut") {
      stay.current = { ...stay.current, scroll: pageTop(section.current) };
      return;
    }
    given.current = null;
    if (has === "unknown") return scrolls.current();
    moved.current ??= "scrolled";
    stay.current = whatTheyAreOn(section.current);
  };
  /**
   * Hum lets a new list in by itself only when every job that shows keeps its
   * place and size, and the job they opened is still in it. Otherwise the page
   * is theirs, as it is once they scroll (Ife, 2026-12-31, #1786).
   */
  const letsIn = useRef<(next: MovesList) => boolean>(() => true);
  /** Whether what shows apart from the rows keeps its place too. */
  const staysAround = (
    scrolls: number,
    over: number,
    ends: boolean,
    taller: () => number,
  ) => {
    const jobs = section.current;
    const part = (name: string) => jobs?.querySelector(name);
    const moves = (by: number) => Math.abs(by) >= 0.5;
    if ((moves(scrolls) || moves(over)) && shows(part(".wkr-jobs-top")))
      return false;
    if (moves(over - scrolls) && shows(part(".wkr-kinds"))) return false;
    // `Show more` goes with the last job, or comes under it.
    const last = jobs?.querySelectorAll("[data-record]") ?? [];
    const more = showMore.current?.isConnected ? showMore.current : null;
    if ((more !== null) === ends && shows(more ?? last[last.length - 1]))
      return false;
    const panel = jobs?.parentElement;
    if (!jobs || !panel || close) return true;
    // The report and the rest of the page scroll with the jobs beside them.
    const [beside, ...around] = [
      panel.querySelector<HTMLElement>(":scope > .wkr-report"),
      ...(panel.parentElement?.children ?? []),
    ];
    const others = [
      beside,
      // Words only said, and the bar, have no place among them.
      ...around.filter(
        (each) =>
          each !== panel &&
          // i18n-ignore: a CSS selector
          !each.matches(".sr-only, .wkr-coming, .wkr-held"),
      ),
    ];
    if (moves(scrolls)) return !others.some(shows);
    const after = others.at(-1);
    const was = panel.clientHeight;
    const will = Math.max(
      beside?.offsetHeight ?? 0,
      ownHeight(jobs) + taller(),
    );
    return !(moves(will - was) && shows(after));
  };
  letsIn.current = (next) => {
    const tall = (el: HTMLElement | null) => el?.offsetHeight ?? 0;
    const over = tall(countsToCome.current) - tall(counts.current);
    // Rows a person scrolled are theirs: Hum has no scroll to make up with.
    if (keepsRows.current) return over === 0;
    const returns = left !== null && placed.current && stay.current !== null;
    const isOther = !list || list.where !== report.where;
    // Another choice of theirs, or a return with no row to keep still yet.
    if (!returns && (report.ownJobs.current || (left && !isOther))) return true;
    const keys = next.rows.map(moveKey);
    const all = keys.slice(0, toDraw(keys));
    const ends = all.length === keys.length && next.cursor === null;
    if (!list)
      // Its place is empty, so only what is around that can move.
      return staysAround(
        0,
        over,
        ends,
        () =>
          tallerBy(section.current, all, { over, under: 0 }) -
          tall(wait.current) -
          tall(failure.current),
      );
    const under = ends ? -tall(showMore.current) : 0;
    const scrolls = plannedScroll(
      section.current,
      stay.current ?? onlyThePage(section.current),
      all,
      { over, from: counts.current, under },
    );
    const keep =
      scrolls !== null &&
      (returns ? keys.includes(left?.record ?? "") : scrolls === 0) &&
      staysAround(scrolls, over, ends, () =>
        tallerBy(section.current, all, { over, under }),
      );
    if (keep) return true;
    stay.current = null;
    letBrowser.current?.();
    return false;
  };
  useLayoutEffect(() => {
    lookAtPage.current = () => look.current();
    mayLetIn.current = (next) => letsIn.current(next);
    return () => {
      lookAtPage.current = () => {};
      mayLetIn.current = () => true;
    };
  }, [lookAtPage, mayLetIn]);
  const waits = left !== null && !readSince;
  useLayoutEffect(() => {
    if (!waits) return;
    const stop = onPersonScroll(
      () => section.current,
      () => {
        scrolls.current();
        if (keepsRows.current) stop();
      },
    );
    return stop;
  }, [waits, keepsRows]);
  useLayoutEffect(() => {
    // Laid out now, while the person can still be heard before they are shown.
    if (swap) pageTop(section.current);
  }, [swap]);
  useLayoutEffect(() => {
    had.current = {
      keys: keys.slice(0, drawn),
      whole: list?.cursor === null && drawn === keys.length,
    };
    if (settled.current !== moves.refusals) {
      settled.current = moves.refusals;
      if (tookFocus(hadFocus.current))
        focusAfterRefusal(
          section.current,
          name.current,
          close ? null : pageHeading.current,
        );
      // That is all a refusal does here. Any return ends with it.
      focused.current = null;
      stay.current = null;
      if (left) setLeft(null);
      return;
    }
    if (!left) return;
    // `Try again` has gone, and its own answer says where focus goes.
    if (rows.length > 0 && !placed.current && wentWithFocus("again")) {
      report.recordPlace.current = null;
      return setLeft(null);
    }
    const forget = () => {
      report.recordPlace.current = null;
      stay.current = null;
      // Nothing that shows depends on it, so the new rows don't wait for it.
      startTransition(() => {
        if (drawn !== Math.min(jobsThatFit(room), keys.length))
          setOpen({ of: listed, to: drawn < keys.length ? drawn : Infinity });
        setLeft(null);
      });
    };
    // Another choice has its own list, which starts where the person is.
    if (report.where !== left.where) return forget();
    // A refusal took the place away, and the rows with it.
    if (!report.recordPlace.current && !readSince) return forget();
    look.current();
    if (moved.current && !stay.current) {
      // The page is theirs.
      if (readSince) forget();
      return;
    }
    const back = backTo(left, keys, readSince);
    if (back === "there" && !placed.current) {
      placed.current = true;
      byHum.current = true;
      returnToRecord(section.current, left);
      byHum.current = false;
      stay.current = onRecord(section.current, left);
    } else if (!placed.current) {
      // Their row isn't in these. Where the page is, is known all the same.
      if (rows.length > 0) stay.current ??= onlyThePage(section.current);
    } else if (stay.current) {
      const kept = keepStill(section.current, stay.current);
      stay.current = kept.stay;
      humScrolled(kept.by);
      // The rows drawn end too soon to scroll it back to its place.
      if (kept.short && drawn < rows.length)
        return setOpen({ of: listed, to: Infinity });
    }
    if (readSince) forget();
  });
  useLayoutEffect(() => {
    const was = goes.current;
    goes.current = {
      again: failure.current?.querySelector("button") ?? undefined,
      more: showMore.current ?? undefined,
      dates: allDates.current ?? undefined,
    };
    // One press of theirs took its own button away. Where focus goes next can
    // be out of view, and the browser then shows it (Ife, 2027-01-01, #1786).
    const to = (el: HTMLElement | null | undefined) => {
      byHum.current = true;
      el?.focus();
      byHum.current = false;
      focused.current = null;
    };
    const had = hadFocus.current;
    if (!had || !tookFocus(had)) return;
    if (had === was.again || had === was.dates) to(name.current);
    else if (had === was.more && notice === null) {
      const first = keys
        .slice(0, drawn)
        .find((key) => !before.current.includes(key));
      if (first) to(rowOf(section.current, first)?.querySelector("button"));
    }
  });
  useLayoutEffect(() => watch.current(left !== null));
  useEffect(() => {
    let pressed = false;
    const look = (event: Event) => {
      // A row that goes takes focus with it, which is no act of theirs.
      if (event.type === "focusout" && !pressed) return;
      pressed = event.type === "pointerdown";
      if (pressed) press.current = event;
      focused.current = focusNow(section.current);
    };
    const settle = new ResizeObserver(() => {
      // While a return holds the page still, it looks once it has done so.
      if (!stay.current) watch.current(false);
    });
    const parts = [section.current, section.current?.parentElement];
    for (const part of parts) if (part) settle.observe(part);
    const heard = ["scroll", "pointerdown", "focusin", "focusout"];
    const all = { capture: true, passive: true };
    for (const type of heard) window.addEventListener(type, look, all);
    return () => {
      settle.disconnect();
      for (const type of heard) window.removeEventListener(type, look, all);
    };
  }, []);
  useLayoutEffect(() => {
    if (!left || keepsRows.current) return;
    letBrowser.current = onlyHumKeepsStill(section.current);
    return () => {
      letBrowser.current?.();
      letBrowser.current = null;
    };
  }, [left, keepsRows]);
  useEffect(() => {
    if (!left) return;
    const note = () => {
      stay.current = whatTheyAreOn(section.current);
    };
    /** Try again goes on with the return, so it is no choice of another place. */
    const isAgain = ({ target }: Event) =>
      target instanceof Node && failure.current?.contains(target);
    let pressed = false;
    const chose = (event: Event) => {
      pressed = event.type === "pointerdown";
      if (byHum.current) return;
      if (event.type === "focusin") given.current = document.activeElement;
      // Before this is where Hum knows the page to be.
      look.current();
      if (!placed.current || !stay.current || isAgain(event)) return;
      moved.current = "chose";
      note();
    };
    // A press on nothing takes focus from where it was, after it began.
    const unfocused = () => {
      if (pressed) look.current();
      if (pressed && placed.current && stay.current) note();
      pressed = false;
    };
    // With no row to show yet, they have moved on once they act.
    const act = (event: Event) => {
      if (placed.current || keepsRows.current || isAgain(event)) return;
      report.recordPlace.current = null;
      setLeft(null);
    };
    // The page around it can still be finding its size.
    const settle = new ResizeObserver(() => {
      look.current();
      if (!placed.current || !stay.current) return;
      const kept = keepStill(section.current, stay.current);
      stay.current = kept.stay;
      humScrolled(kept.by);
      watch.current(true);
    });
    for (const part of [section.current, section.current?.parentElement])
      if (part) settle.observe(part);
    const all = { capture: true, passive: true };
    const heard: [string, (event: Event) => void][] = [
      ...STOPS.map((type) => [type, act] as [string, typeof act]),
      ["scroll", () => look.current()],
      ["resize", () => look.current()],
      // Tab moves the page too, so a scroll before it is looked for first.
      ["keydown", () => look.current()],
      ["pointerdown", chose],
      ["focusin", chose],
      ["focusout", unfocused],
    ];
    for (const [type, hear] of heard) window.addEventListener(type, hear, all);
    return () => {
      settle.disconnect();
      for (const [type, hear] of heard)
        window.removeEventListener(type, hear, all);
    };
  }, [left, report.recordPlace]);

  /** Rows that stay, with a notice that lies over them and moves none. */
  const keeps = moves.differs || (notice === "changed" && keepsRows.current);
  /** With no such rows in the drawer, it lies over the foot of that. */
  const atFoot = close !== undefined && report.waits;
  const [noticeAt, setNoticeAt] = useState<{ row: string | null } | null>(null);
  const edge = useNoticeEdge(keeps || atFoot, section, refresh);
  /** Room for the bar under the rows, where that moves nothing below them. */
  const [spare, setSpare] = useState(false);
  useLayoutEffect(() => {
    if (!keeps && !atFoot) return;
    setSpare(
      close !== undefined ||
        !shows(section.current?.parentElement?.nextElementSibling),
    );
  }, [keeps, atFoot, close]);
  useLayoutEffect(() => {
    if (!keeps) return;
    setNoticeAt({ row: noticeAfter(section.current) });
    return () => setNoticeAt(null);
  }, [keeps]);
  const changedAtFoot = notice === "changed" && moves.foundByMore;
  const failedAtFoot = notice === "failed" && moves.foundByMore;
  useLayoutEffect(() => {
    // `Show more` has gone. What took its place has focus.
    if (!tookFocus(hadFocus.current)) return;
    const next = changedAtFoot
      ? refresh.current
      : failedAtFoot
        ? failure.current?.querySelector("button")
        : null;
    next?.focus({ preventScroll: true });
  }, [changedAtFoot, failedAtFoot]);
  useOneUpdate(hadFocus);
  const words =
    moves.differs || atFoot
      ? t("session.work-report.listChanged")
      : t("session.work-report.changed");
  // The notice can come under a finger that is already down, for a job. Such a
  // press is not for it, even when the browser tells of it only afterwards.
  const shownAt = useRef(0);
  const overRows = noticeAt !== null;
  useLayoutEffect(() => {
    if (!overRows) return;
    shownAt.current = Number.POSITIVE_INFINITY;
    const frame = requestAnimationFrame(() => {
      shownAt.current = performance.now();
    });
    return () => {
      cancelAnimationFrame(frame);
      shownAt.current = 0;
    };
    // At its other edge it is somewhere new.
  }, [overRows, edge]);
  const isForAJob = (button: HTMLElement) => {
    const was = press.current;
    if (!was) return false;
    return (
      !(was.target instanceof Node && button.contains(was.target)) ||
      was.timeStamp < shownAt.current
    );
  };
  const changed = (
    <div className="wkr-changed" role={keeps || atFoot ? undefined : "status"}>
      <p>{words}</p>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        ref={refresh}
        aria-keyshortcuts={keeps ? REFRESH_KEY : undefined}
        onMouseDown={(event) => {
          if (isForAJob(event.currentTarget)) event.preventDefault();
        }}
        onClick={(event) => {
          const isForThis =
            event.detail === 0 || !isForAJob(event.currentTarget);
          press.current = null;
          if (!isForThis) return;
          // This button goes with the notice, and the list starts again.
          name.current?.focus();
          moves.refresh();
        }}
      >
        {t("session.work-report.refreshList")}
        {keeps ? <Kbd aria-hidden="true">{REFRESH_KEY}</Kbd> : null}
      </button>
    </div>
  );

  usePartChanged(changes);

  /** `R` on a job goes to `Refresh list`. Only a press there refreshes. */
  const toRefresh = (event: KeyboardEvent) => {
    if (!keeps || event.repeat || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return;
    if (event.key.toUpperCase() !== REFRESH_KEY) return;
    event.preventDefault();
    refresh.current?.focus({ preventScroll: true });
  };

  /**
   * Nothing in the drawer comes before the heading, so Shift+Tab would go
   * round to the last control, far below. Hum put them here: it goes to Close.
   */
  const backFromHeading = (event: KeyboardEvent) => {
    if (event.key !== "Tab" || !event.shiftKey) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const way = section.current?.querySelector<HTMLElement>(".wkr-close");
    if (!way) return;
    event.preventDefault();
    // The drawer goes round by itself when it hears the key.
    event.stopPropagation();
    way.focus();
  };

  const shown = rows.slice(0, drawn);
  const seen = new Set(shown.map(moveKey));
  // One order for both lists, so that no row moves when the new ones are let in.
  const both = useRef<{
    of: typeof swap;
    rows: readonly WorkMoveRead[];
    /** What rows there will say, where that changes: their size can too. */
    changes: readonly WorkMoveRead[];
  }>(null);
  if (both.current?.of !== swap) {
    const next = swap?.rows.slice(0, toDraw(swap.rows.map(moveKey))) ?? [];
    const says = new Map(
      next.length > 0
        ? shown.map((row) => [moveKey(row), JSON.stringify(row)])
        : [],
    );
    both.current = {
      of: swap,
      rows: swap ? among(shown, next) : [],
      changes: next.filter(
        (row) =>
          says.has(moveKey(row)) &&
          says.get(moveKey(row)) !== JSON.stringify(row),
      ),
    };
  }
  const inOrder = swap ? withRows(both.current.rows, shown) : shown;
  // Its row can go later. It stays in the list then, at the end.
  const last = shown.at(-1);
  const after =
    !last || noticeAt?.row === null
      ? null
      : (shown.map(moveKey).find((row) => row === noticeAt?.row) ??
        moveKey(last));
  const bar = (row: string | null) =>
    keeps && noticeAt && after === row ? (
      <li key="held" className="wkr-held" data-edge={edge}>
        {changed}
      </li>
    ) : null;
  const held = rows.length - shown.length;
  const more = list
    ? held ||
      (list.cursor ? Math.min(moves.pageSize, list.total - rows.length) : 0)
    : 0;
  const kind = place.kind;
  const countsOf = (list: MovesList) =>
    workJobsCounts(
      { ...list, moves: list.rows, next_cursor: list.cursor },
      kind,
      now,
    );
  /** What a row says of its job. */
  const job = (row: WorkMoveRead) => (
    <>
      <span className="wkr-job">
        <span className="wkr-job-title">
          <span>{row.title}</span>
          <WordsBy by={row.title_by} />
        </span>
        <span className="wkr-job-move">
          <b>{workKindText(row.kind)}</b>{" "}
          {workMoveTime(row.at, timeZone, today)}
        </span>
      </span>
      <span className="wkr-job is-quiet">
        <span className="wkr-job-place">
          {(row.asset ?? row.location)?.name}
        </span>
        <span className="wkr-job-now">
          {t("session.work-report.now")}
          <Icon id={statusIcon(row)} size={14} />
          {workStatusText(row)}
        </span>
      </span>
      {kind === "returned" ? (
        <span className="wkr-job-path">{workPath(row, timeZone, today)}</span>
      ) : null}
    </>
  );
  return (
    <section
      className="wkr-jobs"
      ref={section}
      aria-labelledby={heading}
      aria-busy={moves.busy || (old && !keeps && !report.waits)}
      data-keeps={keeps ? edge : undefined}
      // What its controls are for, but a job and the way out: an answer can
      // bring other dates while one is pressed.
      data-of={title}
      data-spare={returned || ((keeps || atFoot) && spare) || undefined}
    >
      <PartChanging of={changes} />
      <header className="wkr-jobs-head">
        <div className="wkr-jobs-top">
          <div>
            <h2
              id={heading}
              ref={name}
              tabIndex={-1}
              onKeyDown={close ? backFromHeading : undefined}
            >
              {title}
            </h2>
            <p role="status" ref={counts}>
              {list ? (
                // Old counts aren't shown, but keep their lines, so the rows
                // are at their place before the new ones are in.
                countsOf(list).map((line, n) => (
                  // By its place: a new element has the whole page styled again.
                  <span key={n} data-old={old || undefined}>
                    {line}
                  </span>
                ))
              ) : (
                <span />
              )}
              {/* Said once, from a place that was here before it. */}
              {keeps || atFoot ? (
                <span className="sr-only">{words}</span>
              ) : null}
            </p>
            {swap ? (
              <p data-unseen aria-hidden ref={countsToCome}>
                {countsOf(swap).map((line, n) => (
                  <span key={n}>{line}</span>
                ))}
              </p>
            ) : null}
          </div>
          {place.row && !close ? (
            <button
              type="button"
              className="wkr-plain"
              ref={allDates}
              onClick={() => {
                // Not every browser gives a button focus when it's pressed.
                allDates.current?.focus({ preventScroll: true });
                show({ ...place, row: null });
              }}
            >
              {t("session.work-report.allDates")}
            </button>
          ) : null}
          {close}
        </div>
        <SegmentedControl
          className="wkr-kinds"
          aria-label={t("session.work-report.kindOfMove")}
          selectedKeys={[kind ?? "all"]}
          onSelectionChange={onChoice((to: WorkMovementKind | "all") =>
            show({ ...place, kind: to === "all" ? null : to }),
          )}
        >
          {(["all", ...workMovementKinds] as const).map((each) => (
            <SegmentedControlItem key={each} id={each} fitLabel>
              {workKindText(each === "all" ? null : each)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {notice === "changed" && !changedAtFoot && !keeps ? changed : null}
      </header>
      {!list && notice === null && (moves.busy || !report.waits) ? (
        <div className="wkr-jobs-wait" ref={wait}>
          <SkeletonLines
            rows={8}
            label={t("session.work-report.loadingJobs")}
          />
        </div>
      ) : null}
      {list && !old && list.total === 0 ? (
        <p className="wkr-none">{workJobsEmpty(list.totals, kind)}</p>
      ) : null}
      {/* The rows let in look new once they are there: that takes longer. */}
      <ul className="wkr-list" data-old={old || swap !== null || undefined}>
        {bar(null)}
        {inOrder.flatMap((row) => {
          const key = moveKey(row);
          const unseen = !seen.has(key);
          return [
            <li
              key={key}
              className="wkr-row"
              data-record={unseen ? undefined : key}
              data-unseen={unseen || undefined}
              data-coming={unseen ? key : undefined}
              aria-hidden={unseen || undefined}
            >
              <button
                type="button"
                // The same job, whatever dates the list is for.
                data-of={row.id}
                tabIndex={unseen ? -1 : undefined}
                disabled={!onOpenOrder}
                onKeyDown={toRefresh}
                onClick={() =>
                  onOpenOrder?.(
                    {
                      ...recordPlace(section.current, key),
                      all: drawn > jobsThatFit(room),
                      where: report.where,
                      move: { id: row.id, at: row.at, index: row.index },
                      below: rows.length - 1 - rows.indexOf(row),
                      opener: close ? report.opener.current : null,
                    },
                    row.id,
                  )
                }
              >
                {job(row)}
              </button>
            </li>,
            unseen ? null : bar(key),
          ];
        })}
        {both.current.changes.map((row) => (
          <li
            key={`${moveKey(row)} to come`}
            className="wkr-row"
            data-unseen
            data-coming={moveKey(row)}
            aria-hidden
          >
            <button type="button" tabIndex={-1}>
              {job(row)}
            </button>
          </li>
        ))}
      </ul>
      {notice === "failed" ? (
        <div className="wkr-list-failed" role="alert" ref={failure}>
          {/* Each failure is said, though its words are the same. */}
          <p key={moves.failures}>{t("session.work-report.listFailed")}</p>
          <TryAgain
            keepsFocus
            onClick={() => {
              if (moves.foundByMore && current) return moves.more();
              look.current();
              moves.retry();
            }}
            busy={moves.busy}
            disabled={!online}
          />
        </div>
      ) : changedAtFoot && !keeps ? (
        <div className="wkr-foot">{changed}</div>
      ) : more > 0 && (keeps || notice !== "changed") ? (
        <button
          type="button"
          className="wkr-more is-jobs"
          ref={showMore}
          aria-disabled={
            !(keeps && held) &&
            (moves.busy || !current || (held === 0 && (!online || old)))
          }
          onClick={() => {
            if (!current && !keeps) return;
            before.current = had.current.keys;
            if (held) {
              // They push this button down themselves.
              focused.current = null;
              setOpen({ of: listed, to: Infinity });
            } else if (!old) {
              // Not every browser gives a button focus when it's pressed.
              showMore.current?.focus({ preventScroll: true });
              moves.more();
            }
          }}
        >
          {workMoreText(more)}
          <Icon id="chevron-down" size={14} />
        </button>
      ) : null}
      {atFoot ? (
        <div className="wkr-held" data-edge={edge}>
          {changed}
        </div>
      ) : null}
    </section>
  );
}
