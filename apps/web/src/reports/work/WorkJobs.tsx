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
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { WordsBy } from "../../people/WordsBy.tsx";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../../shell/States.tsx";
import type { IconId } from "../../shell-model.ts";
import { workOrderStatusIcon } from "../../work-order-status-icon.ts";
import { recordPlace, returnToRecord } from "../record-place.ts";
import type { WorkReportControl } from "./useWorkReport.ts";
import { jobsThatFit } from "./work-place.ts";
import { backTo, jobsDrawn, type WorkReturn } from "./work-return.ts";

const statusIcon = (row: WorkMoveRead): IconId =>
  isBacklogOrder(row)
    ? "status-approved"
    : row.status === "complete"
      ? "clock"
      : workOrderStatusIcon[row.status];

/** What had focus has gone from the page. */
const focusIsLost = () =>
  !document.activeElement || document.activeElement === document.body;

const rowKey = (row: WorkMoveRead) => `${row.id}:${row.index}`;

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
  const [open, setOpen] = useState<string | null>(null);
  const listed = list?.key ?? null;
  const rows = list?.rows ?? [];
  const keys = rows.map(rowKey);
  // Back from a job: the list as it was left, until it has been read again.
  const [left, setLeft] = useState(() => report.recordPlace.current);
  const [listLeft] = useState(list);
  const restored = useRef(false);
  const readSince = (list !== listLeft || notice !== null) && !moves.busy;
  const drawn = jobsDrawn(
    keys,
    jobsThatFit(room),
    open !== null && open === listed,
    left,
  );
  useLayoutEffect(() => {
    if (!left) return;
    const back = backTo(left, keys, readSince);
    if (back === "there" && !restored.current)
      restored.current = returnToRecord(section.current, left);
    if (back === "gone" && focusIsLost())
      (close ? name : pageHeading).current?.focus({ preventScroll: true });
    if (!readSince) return;
    report.recordPlace.current = null;
    if (drawn > jobsThatFit(room)) setOpen(listed);
    setLeft(null);
  });

  const changedAtFoot = notice === "changed" && moves.foundByMore;
  useLayoutEffect(() => {
    // The button that was pressed has gone.
    if (changedAtFoot && focusIsLost())
      refresh.current?.focus({ preventScroll: true });
  }, [changedAtFoot]);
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
    ? held || Math.min(moves.pageSize, list.total - rows.length)
    : 0;
  const kind = place.kind;
  return (
    <section
      className="wkr-jobs"
      ref={section}
      aria-labelledby={heading}
      aria-busy={moves.busy || !current}
    >
      <header className="wkr-jobs-head">
        <div className="wkr-jobs-top">
          <div>
            <h2 id={heading} ref={name} tabIndex={-1}>
              {title}
            </h2>
            <p role="status">
              {list && current ? (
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
      {list && current && list.total === 0 ? (
        <p className="wkr-none">{workJobsEmpty(list.totals, kind)}</p>
      ) : null}
      <ul className="wkr-list" data-old={!current || undefined}>
        {shown.map((row) => (
          <li key={rowKey(row)} data-record={rowKey(row)}>
            <button
              type="button"
              disabled={!onOpenOrder}
              onClick={() =>
                onOpenOrder?.(
                  {
                    ...recordPlace(section.current, rowKey(row)),
                    all: drawn > jobsThatFit(room),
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
              {kind === "returned" && current ? (
                <span className="wkr-job-path">
                  {workPath(row, timeZone, today)}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      {notice === "failed" ? (
        <div className="wkr-list-failed" role="alert">
          <p>{t("session.work-report.listFailed")}</p>
          <TryAgain
            onClick={rows.length && current ? moves.more : moves.retry}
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
          aria-disabled={moves.busy || !current || (held === 0 && !online)}
          onClick={() => {
            if (!current) return;
            if (held) setOpen(listed);
            else moves.more();
          }}
        >
          {workMoreText(more)}
          <Icon id="chevron-down" size={14} />
        </button>
      ) : null}
    </section>
  );
}
