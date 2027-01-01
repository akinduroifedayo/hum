import { t } from "@hum/i18n/session";
import {
  type WorkMovementKind,
  workMovementKinds,
} from "@hum/session/work-movement";
import {
  type DatedWorkReport,
  dayCount,
  rowsOf,
  WORK_ROWS,
  type WorkNowRead,
  workRowSize,
} from "@hum/session/work-report";
import {
  type WorkDaysAt,
  type WorkNowKind,
  type WorkSegment,
  workDatesText,
  workFigure,
  workFigureName,
  workHeadline,
  workKindText,
  workNote,
  workNow,
  workRowText,
  workShowAllText,
  workSum,
  workUnitText,
  workWhy,
} from "@hum/session/work-report-words";
import { Fragment, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import { Icon } from "../../shell/Icon.tsx";
import type { WorkPlace } from "./work-place.ts";

type Open = (choice: Pick<WorkPlace, "kind" | "row">) => void;

function Words({ of }: { of: readonly WorkSegment[] }) {
  return of.map(({ text, strong }, n) =>
    // The words have no identity of their own, only their order.
    // biome-ignore lint/suspicious/noArrayIndexKey: a sentence's parts never reorder.
    strong ? <b key={n}>{text}</b> : <Fragment key={n}>{text}</Fragment>,
  );
}

/** The dates its buttons are for, so a press never goes to other ones. */
const datesOf = ({ from, to }: { from: string; to: string }) => `${from}:${to}`;

/** The answer, why, and the sum; each of the four moves opens its jobs. */
export function WorkAnswer({
  report,
  at,
  place,
  onOpen,
}: {
  report: DatedWorkReport;
  at: WorkDaysAt;
  place: WorkPlace;
  onOpen: Open;
}) {
  const why = workWhy(report, at);
  const sum = workSum(report, at);
  const note = workNote(report, at);
  const days = workDatesText(report, at.today);
  return (
    <div className="wkr-answer" data-of={datesOf(report)}>
      <div>
        <h2 className="wkr-headline" tabIndex={-1}>
          {workHeadline(report, at)}
        </h2>
        {why ? (
          <p className="wkr-why">
            <Words of={why} />
          </p>
        ) : null}
      </div>
      <div className="wkr-sum-block">
        <div className="wkr-sum" data-known={sum.known || undefined}>
          <span className="wkr-sum-part is-end">
            <b>{sum.start.figure}</b> {sum.start.words}
          </span>
          {sum.moves.map(({ kind, sign, count, figure, words }) => (
            <span key={kind} className="wkr-sum-step">
              {sign ? <span className="wkr-sign">{sign}</span> : null}
              <button
                type="button"
                className="wkr-sum-part"
                data-opens={`work-${kind}`}
                aria-pressed={place.row === null && place.kind === kind}
                aria-label={workFigureName(count, "whole", kind, days)}
                onClick={() => onOpen({ kind, row: null })}
              >
                <b>{figure}</b> <span>{words}</span>
              </button>
            </span>
          ))}
          <span className="wkr-sum-step">
            {sum.known ? <span className="wkr-sign">=</span> : null}
            <span className="wkr-sum-part is-end">
              <b>{sum.end.figure}</b> {sum.end.words}
            </span>
          </span>
        </div>
        {note ? <p className="wkr-note">{note}</p> : null}
      </div>
    </div>
  );
}

/** The chart's exact figures, newest first. Every one opens its own jobs. */
export function WorkTable({
  report,
  at,
  place,
  whole = false,
  onOpen,
}: {
  report: DatedWorkReport;
  at: WorkDaysAt;
  place: WorkPlace;
  /** Every row shows from the start. */
  whole?: boolean;
  onOpen: Open;
}) {
  /** The dates every row is shown for. */
  const [allOf, setAllOf] = useState<string | null>(
    whole ? datesOf(report) : null,
  );
  const all = allOf === datesOf(report);
  const size = workRowSize(dayCount(report));
  const rows = rowsOf(report).toReversed();
  const chosen = rows.findIndex(({ from }) => from === place.row);
  // A chosen row further down is never hidden.
  const shown = all || chosen >= WORK_ROWS ? rows : rows.slice(0, WORK_ROWS);
  return (
    <div className="wkr-figures" data-of={datesOf(report)}>
      <div className="wkr-table-room">
        <Table
          className="wkr-table"
          aria-label={t("session.work-report.table")}
        >
          <TableHeader>
            <TableRow>
              <TableHead>{workUnitText(size)}</TableHead>
              {workMovementKinds.map((kind) => (
                <TableHead key={kind}>{workKindText(kind)}</TableHead>
              ))}
              <TableHead>{t("session.work-report.atEnd")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((bucket) => {
              const period = workRowText(bucket, size, at);
              const { from, records } = bucket;
              const isRow = from === place.row;
              return (
                <TableRow
                  key={from}
                  data-chosen={isRow || undefined}
                  // Its own days: they open the same jobs in any report.
                  data-of={datesOf(bucket)}
                >
                  <th scope="row">
                    <button
                      type="button"
                      data-opens={`work-${from}`}
                      aria-pressed={isRow && place.kind === null}
                      onClick={() => onOpen({ row: from, kind: null })}
                    >
                      {period}
                    </button>
                  </th>
                  {workMovementKinds.map((kind: WorkMovementKind) => (
                    <TableCell key={kind}>
                      <button
                        type="button"
                        data-opens={`work-${from}-${kind}`}
                        data-quiet={!bucket[kind] || undefined}
                        aria-pressed={isRow && place.kind === kind}
                        aria-label={workFigureName(
                          bucket[kind],
                          records,
                          kind,
                          period,
                        )}
                        onClick={() => onOpen({ row: from, kind })}
                      >
                        {workFigure(bucket[kind], records)}
                      </button>
                    </TableCell>
                  ))}
                  <TableCell data-quiet={bucket.closing === null || undefined}>
                    {workFigure(bucket.closing, records)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {shown.length < rows.length ? (
        <button
          type="button"
          className="wkr-more"
          onClick={() => setAllOf(datesOf(report))}
        >
          {workShowAllText(size, rows.length)}
          <Icon id="chevron-down" size={14} />
        </button>
      ) : null}
    </div>
  );
}

/** True now, whatever dates are chosen. Its groups are never added together. */
export function WorkRightNow({
  now,
  timeZone,
  filtered,
  onOpen,
}: {
  now: WorkNowRead;
  timeZone: string;
  /** The report has a filter on. */
  filtered: boolean;
  onOpen: ((what: WorkNowKind | "plan") => void) | undefined;
}) {
  const { time, counts, plan } = workNow(now, timeZone);
  return (
    <section className="wkr-now" aria-label={t("session.work-report.rightNow")}>
      <p>
        <b>{t("session.work-report.rightNow")}</b> <span>{time}</span>
      </p>
      {counts.map(({ kind, figure, words }) => (
        <button
          key={kind}
          type="button"
          disabled={!onOpen}
          data-kind={kind}
          data-late={(kind === "overdue" && now.overdue > 0) || undefined}
          onClick={() => onOpen?.(kind)}
        >
          {kind === "overdue" && now.overdue > 0 ? (
            <Icon id="alert" size={14} />
          ) : null}
          <b>{figure}</b> {words}
          <Icon id="chevron-right" size={12} />
        </button>
      ))}
      {plan ? (
        <button
          type="button"
          disabled={!onOpen}
          data-kind="plan"
          onClick={() => onOpen?.("plan")}
        >
          <Icon id="lock" size={14} />
          <span>
            <Words of={plan} />{" "}
            {/* The page it opens has no filters, so a filtered count says so. */}
            <span className={filtered ? undefined : "sr-only"}>
              {t("session.work-report.planOpens")}
            </span>
          </span>
          <Icon id="chevron-right" size={12} />
        </button>
      ) : null}
    </section>
  );
}
