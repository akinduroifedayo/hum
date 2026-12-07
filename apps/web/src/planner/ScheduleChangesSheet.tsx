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
          {row.code ? <span className="hum-tag-id">{row.code}</span> : null}
          <span className="wk-clamp-2">{row.title}</span>
        </div>
        <span className="wk-mono-line">{row.move}</span>
        <span className="wk-meta">{row.by}</span>
        {row.reason ? (
          <span className="wk-change-reason">
            {words.reasonLine(row.reason)}
          </span>
        ) : null}
        {row.breakIn ? <BreakInPill /> : null}
      </div>
    </li>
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
  return (
    <WeekSheet
      labelledBy="wk-changes-title"
      title={words.scheduleChanges(changes?.count ?? 0)}
      subtitle={words.changesSubtitle(
        changes?.weekNumber ?? 0,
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
      ) : (
        <>
          {changes.baseline ? (
            <section className="wk-section">
              <h3 className="wk-section-title">{words.baselines}</h3>
              <div className="wk-baseline">
                <span className="wk-baseline-name">
                  {words.currentBaseline}
                </span>
                <span className="wk-meta">{changes.baseline.meta}</span>
                {changes.baseline.unlockReason ? (
                  <span className="wk-change-reason">
                    {words.quoted(changes.baseline.unlockReason)}
                  </span>
                ) : null}
              </div>
            </section>
          ) : null}
          <section className="wk-section">
            <h3 className="wk-section-title">{words.changesSince}</h3>
            {changes.since.length === 0 ? (
              <p className="wk-meta">{words.noChanges}</p>
            ) : (
              <ul className="wk-list">
                {changes.since.map((row) => (
                  <ChangeRow key={row.id} row={row} />
                ))}
              </ul>
            )}
          </section>
          {changes.before.length > 0 ? (
            <details className="wk-section">
              <summary className="wk-section-title">
                {words.changesBefore(changes.before.length)}
              </summary>
              <ul className="wk-list">
                {changes.before.map((row) => (
                  <ChangeRow key={row.id} row={row} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </WeekSheet>
  );
}
