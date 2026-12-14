import * as session from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import type { PmPreviewWait, PmTriggerPreview } from "@hum/session";
import {
  likelyFirstText,
  previewCurrentLines,
  previewFollowingText,
  previewOrderNote,
  previewOutlookText,
  previewRows,
  waitText,
} from "../pm-meter-copy.ts";
import "../pm-meter.css";

export function LikelyFirst() {
  return <span className="pm-likely">{likelyFirstText()}</span>;
}

/** The Schedule preview's body for a meter or combined draft (DESIGN.md, Schedule preview). */
export function PmTriggerPreviewBody({
  preview,
  unit,
  today,
}: {
  preview: PmTriggerPreview;
  unit: string;
  today: string;
}) {
  const rows = previewRows(preview, unit, today);
  const both = preview.time !== null;
  const current = previewCurrentLines(preview, unit, today);
  const outlook = previewOutlookText(preview, unit, today);
  return (
    <>
      {current ? (
        <dl className="pm-settings">
          <div>
            <dt>{t("web.pms.previewCurrent")}</dt>
            <dd>
              {current.lines.map((line) => (
                <span key={line.point} className="pm-due-cell">
                  <span className="wo-mono-reading">{line.point}</span>
                  {line.sub ? (
                    <span className="pm-muted">{line.sub}</span>
                  ) : null}
                </span>
              ))}
              {current.floor ? (
                <span className="pm-muted">{current.floor}</span>
              ) : null}
            </dd>
          </div>
        </dl>
      ) : null}
      <table className="pm-preview-table">
        <thead>
          <tr>
            <td />
            {both ? (
              <th scope="col">{session.t("session.pm-meter.trigger.time")}</th>
            ) : null}
            <th scope="col">{session.t("session.pm-meter.meter")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {both ? <td className="wo-mono-reading">{row.time}</td> : null}
              <td className="wo-mono-reading">{row.meter}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="pm-settings">
        <div>
          <dt>{t("web.pms.previewFollowing")}</dt>
          <dd>{previewFollowingText(preview, unit)}</dd>
        </div>
      </dl>
      {outlook.lines.length > 0 ? (
        <p className="pm-preview-note">
          {outlook.chip ? (
            <>
              <LikelyFirst />{" "}
            </>
          ) : null}
          {outlook.lines.join(" ")}
        </p>
      ) : null}
      {previewOrderNote(preview, unit, today).map((line) => (
        <p key={line} className="pm-preview-note">
          {line}
        </p>
      ))}
    </>
  );
}

/** Why a meter or combined draft has no preview yet; its fields are kept. */
export function PmPreviewWaiting({ why }: { why: PmPreviewWait }) {
  return <p className="pm-muted">{waitText(why)}</p>;
}

export function PmPreviewLoading() {
  return (
    <div className="pm-meter-loading" aria-busy="true">
      <span className="hum-skeleton" aria-hidden="true" />
      <span className="hum-skeleton" aria-hidden="true" />
      <p className="pm-muted" role="status">
        {t("web.pm-meter.loadingPreview")}
      </p>
    </div>
  );
}
