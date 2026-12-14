import * as session from "@hum/i18n/session";
import type { PmDueView, PmMeterNote } from "@hum/session";
import {
  dueFooterText,
  dueRowText,
  heldText,
  meterNoteText,
  needsCheckText,
  opensAtText,
  registerDue,
} from "../pm-meter-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { LikelyFirst } from "./PmTriggerPreview.tsx";
import "../pm-meter.css";

/** `Next due` on the PM page for a meter or combined PM: one row per trigger (DESIGN.md, Next due on the PM page). */
export function PmNextDue({
  view,
  today,
  timeZone,
  openCode,
  noPoint,
}: {
  view: PmDueView;
  today: string;
  timeZone: string;
  /** What to read when there is no next due point: `After completion`, or why it ended. */
  noPoint: string;
  /** The open work order's code, for the footer and the held line. */
  openCode: string | null;
}) {
  const footer = dueFooterText(view, openCode);
  return (
    <>
      {view.rows.length === 0 ? (
        <p className="pm-readout-words">{noPoint}</p>
      ) : null}
      <ul className="pm-due-rows">
        {view.rows.map((row) => {
          const text = dueRowText(row, today, timeZone);
          return (
            <li key={row.kind} className="pm-due-row">
              <Icon id={text.icon} size={16} />
              <p className="pm-due-point">
                <span
                  className={
                    row.kind === "meter_later"
                      ? "pm-readout-words"
                      : "pm-readout-value"
                  }
                >
                  {text.point}
                </span>
                {text.likely_first ? <LikelyFirst /> : null}
              </p>
              {text.sub ? <p className="pm-meta">{text.sub}</p> : null}
              {text.bar ? (
                <span className="pm-due-bar" aria-hidden="true">
                  <span style={{ width: `${text.bar.used * 100}%` }} />
                  <i style={{ left: `${text.bar.tick * 100}%` }} />
                </span>
              ) : null}
              {text.caption ? (
                <p className="pm-meta wo-mono-reading">{text.caption}</p>
              ) : null}
              {text.help ? <p className="pm-muted">{text.help}</p> : null}
            </li>
          );
        })}
      </ul>
      {footer ? <p className="pm-meta">{footer}</p> : null}
      {view.open_order?.held && openCode ? (
        <p className="pm-meta">{heldText(openCode)}</p>
      ) : null}
      {view.readings_to_check > 0 ? (
        <>
          <ToCheck count={view.readings_to_check} />
          <p className="pm-muted">
            {session.t("session.pm-meter.flagged.lead")}
          </p>
        </>
      ) : null}
    </>
  );
}

/** `1 reading to check`, in amber: a person has to look at it. */
function ToCheck({ count }: { count: number }) {
  return (
    <span className="meter-signal">
      <Icon id="warning" size={13} />
      <span>{needsCheckText(count)}</span>
    </span>
  );
}

/** The muted helper under `None`, only when the server gives `opens_at`. */
export function PmOpensAt({
  view,
  unit,
  today,
}: {
  view: PmDueView;
  unit: string;
  today: string;
}) {
  const text = opensAtText(view.opens_at, unit, today);
  return text ? <p className="pm-muted">{text}</p> : null;
}

/** The PM page's note for the latest meter change. */
export function PmMeterNoteView({
  note,
  pm,
  meter,
  unit,
  timeZone,
}: {
  note: PmMeterNote | null;
  pm: string;
  meter: string;
  unit: string;
  timeZone: string;
}) {
  const text = meterNoteText(note, { pm, meter, unit, timeZone });
  if (!text || (!text.title && !text.body)) return null;
  return (
    <div className="pm-state-note" role="note">
      <Icon id="reading" size={16} />
      <p>
        {text.title ? <strong>{text.title}. </strong> : null}
        {text.body}
      </p>
    </div>
  );
}

/** The register's due cell for a meter or combined PM (DESIGN.md, PM register); null keeps the #518 cell. */
export function PmDueCell({ view, today }: { view: PmDueView; today: string }) {
  const due = registerDue(view, today);
  if (!due) return null;
  return (
    <span className="pm-due-cell">
      <span className="pm-due-point">
        <span className="wo-mono-reading">{due.lead}</span>
        {due.chip && !due.about ? <LikelyFirst /> : null}
      </span>
      {due.about ? (
        <span className="pm-due-point">
          {due.chip ? <LikelyFirst /> : null}
          <span className="pm-muted">{due.about}</span>
        </span>
      ) : null}
      {due.lines.map((line) => (
        <span key={line} className="pm-muted">
          {line}
        </span>
      ))}
      {view.readings_to_check > 0 ? (
        <ToCheck count={view.readings_to_check} />
      ) : null}
    </span>
  );
}
