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
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
  keepRecord,
  pageTop,
  type RecordPlace,
  recordPlace,
  returnToRecord,
  toPageTop,
} from "../record-place.ts";
import type { WorkReportControl } from "./useWorkReport.ts";
import { jobsThatFit } from "./work-place.ts";
import { backTo, jobsDrawn, moveKey, type WorkReturn } from "./work-return.ts";

const statusIcon = (row: WorkMoveRead): IconId =>
  isBacklogOrder(row)
    ? "status-approved"
    : row.status === "complete"
      ? "clock"
      : workOrderStatusIcon[row.status];

/** The row a person left from has gone, so they start at the top. */
function startAt(heading: HTMLElement | null) {
  toPageTop(heading, 0);
  heading?.focus({ preventScroll: true });
}

/** What had focus has gone from the page. */
export const focusIsLost = () =>
  !document.activeElement || document.activeElement === document.body;

/** The jobs behind the figures: what moved leads, and today's status says Now. */
export function WorkJobs({
  report,
  title,
  now,
  timeZone,
  room,
  close,
  pageHeading,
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
  pageHeading: RefObject<HTMLElement | null>;
  onOpenOrder: ((place: WorkReturn, id: string) => void) | undefined;
}) {
  const heading = useId();
  const { moves, place, show, today, online } = report;
  const { list, current, notice } = moves;
  const section = useRef<HTMLElement>(null);
  const name = useRef<HTMLHeadingElement>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  const failure = useRef<HTMLDivElement>(null);
  const showMore = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const listed = list?.key ?? null;
  const rows = list?.rows ?? [];
  const keys = rows.map(moveKey);
  // Back from a job: the list as it was left, until it has been read again.
  const [left, setLeft] = useState(() => report.recordPlace.current);
  const [endedLeft] = useState(moves.ended);
  const readSince = moves.ended !== endedLeft;
  /** Where its row is on screen, once it has been put back. */
  const at = useRef<RecordPlace | null>(null);
  /** How far down the page was then, so the person's own scroll can be told apart. */
  const putAt = useRef(0);
  const old = !current || (left !== null && !readSince);
  const drawn = jobsDrawn(
    keys,
    jobsThatFit(room),
    open !== null && open === listed,
    left,
  );
  useLayoutEffect(() => {
    if (!left) return;
    const forget = () => {
      report.recordPlace.current = null;
      if (drawn > jobsThatFit(room)) setOpen(listed);
      setLeft(null);
    };
    // Another choice has its own list, which starts where the person is.
    if (report.where !== left.where) return forget();
    const back = backTo(left, keys, readSince);
    if (back === "there") {
      if (!at.current || (readSince && focusIsLost()))
        returnToRecord(section.current, at.current ?? left);
      else if (readSince) keepRecord(section.current, at.current);
      at.current ??= left;
      putAt.current = pageTop(section.current);
    } else at.current = null;
    if (back === "gone" && focusIsLost())
      startAt((close ? name : pageHeading).current);
    if (readSince) forget();
  });
  useEffect(() => {
    if (!left) return;
    // The person can scroll while the list is read again.
    const moved = () => {
      const top = pageTop(section.current);
      if (!at.current || Math.abs(top - putAt.current) < 1) return;
      putAt.current = top;
      at.current = recordPlace(section.current, left.record);
    };
    // The page around it can still be finding its size.
    const settle = new ResizeObserver(() => {
      if (!at.current) return;
      keepRecord(section.current, at.current);
      putAt.current = pageTop(section.current);
    });
    if (section.current) settle.observe(section.current);
    // With no row to show yet, they have moved on once they act.
    const act = ({ target }: Event) => {
      const again = target instanceof Node && failure.current?.contains(target);
      if (at.current || again) return;
      report.recordPlace.current = null;
      setLeft(null);
    };
    const all = { capture: true, passive: true };
    window.addEventListener("scroll", moved, all);
    for (const type of STOPS) window.addEventListener(type, act, all);
    return () => {
      settle.disconnect();
      window.removeEventListener("scroll", moved, all);
      for (const type of STOPS) window.removeEventListener(type, act, all);
    };
  }, [left, report.recordPlace]);

  const changedAtFoot = notice === "changed" && moves.foundByMore;
  const failedAtFoot = notice === "failed" && moves.foundByMore;
  const wasFailed = useRef(false);
  useLayoutEffect(() => {
    const retried = wasFailed.current && !failedAtFoot;
    wasFailed.current = failedAtFoot;
    // The button that was pressed has gone. What took its place has focus.
    if (!focusIsLost()) return;
    const next = changedAtFoot
      ? refresh.current
      : failedAtFoot
        ? failure.current?.querySelector("button")
        : retried
          ? showMore.current
          : null;
    next?.focus({ preventScroll: true });
  }, [changedAtFoot, failedAtFoot]);
  const changed = (
    <div className="wkr-changed" role="status">
      <p>{t("session.work-report.changed")}</p>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        ref={refresh}
        onClick={() => {
          // This button goes with the notice, and the list starts again.
          name.current?.focus();
          moves.refresh();
        }}
      >
        {t("session.work-report.refreshList")}
      </button>
    </div>
  );

  const shown = rows.slice(0, drawn);
  const held = rows.length - shown.length;
  const more = list
    ? held ||
      (list.cursor ? Math.min(moves.pageSize, list.total - rows.length) : 0)
    : 0;
  const kind = place.kind;
  return (
    <section
      className="wkr-jobs"
      ref={section}
      aria-labelledby={heading}
      aria-busy={moves.busy || old}
    >
      <header className="wkr-jobs-head">
        <div className="wkr-jobs-top">
          <div>
            <h2 id={heading} ref={name} tabIndex={-1}>
              {title}
            </h2>
            <p role="status">
              {list && !old ? (
                workJobsCounts(
                  { ...list, moves: list.rows, next_cursor: list.cursor },
                  kind,
                  now,
                ).map((line) => <span key={line}>{line}</span>)
              ) : (
                <span />
              )}
            </p>
          </div>
          {place.row && !close ? (
            <button
              type="button"
              className="wkr-plain"
              onClick={() => show({ ...place, row: null })}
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
        {notice === "changed" && !changedAtFoot ? changed : null}
      </header>
      {!list && notice === null ? (
        <div className="wkr-jobs-wait">
          <SkeletonLines
            rows={8}
            label={t("session.work-report.loadingJobs")}
          />
        </div>
      ) : null}
      {list && !old && list.total === 0 ? (
        <p className="wkr-none">{workJobsEmpty(list.totals, kind)}</p>
      ) : null}
      <ul className="wkr-list" data-old={old || undefined}>
        {shown.map((row, n) => (
          <li key={moveKey(row)} data-record={moveKey(row)}>
            <button
              type="button"
              disabled={!onOpenOrder}
              onClick={() =>
                onOpenOrder?.(
                  {
                    ...recordPlace(section.current, moveKey(row)),
                    all: drawn > jobsThatFit(room),
                    where: report.where,
                    move: { id: row.id, at: row.at, index: row.index },
                    below: rows.length - 1 - n,
                    opener: close ? report.opener.current : null,
                  },
                  row.id,
                )
              }
            >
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
              {kind === "returned" && !old ? (
                <span className="wkr-job-path">
                  {workPath(row, timeZone, today)}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      {notice === "failed" ? (
        <div className="wkr-list-failed" role="alert" ref={failure}>
          <p>{t("session.work-report.listFailed")}</p>
          <TryAgain
            onClick={() => {
              if (moves.foundByMore && current) return moves.more();
              // This button goes, and the row is still being looked for.
              if (left) returnToRecord(section.current, at.current);
              moves.retry();
            }}
            busy={moves.busy}
            disabled={!online}
          />
        </div>
      ) : changedAtFoot ? (
        <div className="wkr-foot">{changed}</div>
      ) : more > 0 && notice !== "changed" ? (
        <button
          type="button"
          className="wkr-more is-jobs"
          ref={showMore}
          aria-disabled={
            moves.busy || !current || (held === 0 && (!online || old))
          }
          onClick={() => {
            if (!current) return;
            if (held) setOpen(listed);
            else if (!old) moves.more();
          }}
        >
          {workMoreText(more)}
          <Icon id="chevron-down" size={14} />
        </button>
      ) : null}
    </section>
  );
}
