import { isoWeekNumber } from "@hum/session";
import { Icon } from "../shell/Icon.tsx";
import { weekCopy as words } from "../week-copy.ts";
import {
  type PlanContext,
  type ScheduleChangeRow,
  scheduleChangesOf,
  type WeekLoad,
} from "../week-model.ts";
import { BreakInPill } from "./BreakIn.tsx";
import { WeekSheet } from "./WeekSheet.tsx";

function ChangeRow({ row }: { row: ScheduleChangeRow }) {
  return (
    <li className="wk-change">
      <span
        className={`wk-icon-lane${row.icon === "break-in" ? " is-redline" : ""}`}
      >
        <Icon id={row.icon} size={20} />
      </span>
      <div className="wk-change-body">
        <div className="wk-change-title">
          {row.icon !== "lock" && row.code ? (
            <span className="hum-tag-id">{row.code}</span>
          ) : null}
          <span className="wk-clamp-2">{row.title}</span>
        </div>
        {row.icon !== "lock" ? (
          <span className="wk-mono-line">{row.move}</span>
        ) : null}
        <span className="wk-meta">{row.by}</span>
        {row.reason ? (
          <span className="wk-change-reason">
            {words.reasonLine(row.reason)}
          </span>
        ) : null}
        {row.icon !== "lock" && row.breakIn ? <BreakInPill /> : null}
      </div>
    </li>
  );
}

function ChangeRows({ rows }: { rows: ScheduleChangeRow[] }) {
  return rows.length === 0 ? (
    <p className="wk-meta">{words.noChanges}</p>
  ) : (
    <ul className="wk-list">
      {rows.map((row) => (
        <ChangeRow key={row.id} row={row} />
      ))}
    </ul>
  );
}

/** L5: the week's baseline and every change recorded against it, newest first. */
export function ScheduleChangesSheet({
  load,
  ctx,
  siteName,
  zoneName,
  timeZone,
  onRetry,
  onClose,
}: {
  load: WeekLoad;
  ctx: PlanContext;
  siteName: string;
  zoneName: string;
  timeZone: string;
  onRetry: () => void;
  onClose: () => void;
}) {
  const view = load.kind === "loading" ? null : load.view;
  const changes = view ? scheduleChangesOf(view, ctx, timeZone) : null;
  const [current, ...earlier] = changes?.baselines ?? [];
  return (
    <WeekSheet
      labelledBy="wk-changes-title"
      title={words.scheduleChanges(changes?.count ?? 0)}
      subtitle={words.changesSubtitle(
        isoWeekNumber(ctx.weekStart),
        siteName,
        zoneName,
      )}
      onClose={onClose}
    >
      {load.kind === "loading" ? (
        <ul className="wk-list" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="wk-skeleton wk-skeleton-row" />
          ))}
        </ul>
      ) : !changes ? (
        <div className="wk-band-failed" role="status">
          <span>{words.changesFailed}</span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onRetry}
          >
            {words.tryAgain}
          </button>
        </div>
      ) : current ? (
        <>
          <section className="wk-section">
            <h3 className="wk-section-title">{words.baselines}</h3>
            {changes.baselines.map((baseline) => (
              <div key={baseline.number} className="wk-baseline">
                <span className="wk-baseline-name">
                  {baseline.current
                    ? words.currentBaseline(baseline.number)
                    : words.baselineNumber(baseline.number)}
                </span>
                <span className="wk-meta">{baseline.meta}</span>
                {baseline.unlockReason ? (
                  <span className="wk-change-reason">
                    {words.quoted(baseline.unlockReason)}
                  </span>
                ) : null}
              </div>
            ))}
          </section>
          <section className="wk-section">
            <h3 className="wk-section-title">
              {words.changesSince(current.number)}
            </h3>
            <ChangeRows rows={current.rows} />
          </section>
          {earlier.map((baseline) => (
            <details key={baseline.number} className="wk-section">
              <summary className="wk-section-title">
                {words.changesDuring(baseline.number, baseline.rows.length)}
              </summary>
              <ChangeRows rows={baseline.rows} />
            </details>
          ))}
        </>
      ) : (
        <p className="wk-meta">{words.noChanges}</p>
      )}
    </WeekSheet>
  );
}
