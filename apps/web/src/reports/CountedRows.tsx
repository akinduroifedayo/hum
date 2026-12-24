import { t } from "@hum/i18n/web";
import type { PmComplianceNumber, PmComplianceTotals } from "@hum/session";
import {
  pmComplianceCountedNote,
  pmComplianceLeftOutNote,
  pmComplianceNumberName,
  pmComplianceOutcomeNote,
  pmComplianceShareText,
} from "../pm-compliance-copy.ts";
import {
  pmComplianceOutcomeIcons as outcomeIcons,
  type PmComplianceGroup,
  type PmComplianceListRow,
  pmComplianceListRows,
  pmComplianceScopeKey,
} from "../pm-compliance-model.ts";
import { outcomeText } from "../pms-copy.ts";
import { Icon } from "../shell/Icon.tsx";

/**
 * The counted list's two bands for one group: on the report for the whole
 * site, and in the sheet for a crew or asset under 768px.
 */
export function CountedRows({
  totals,
  group,
  narrow,
  offPlace = null,
  onOpen,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  narrow: boolean;
  offPlace?: "right" | "below" | null;
  onOpen: (number: PmComplianceNumber, count: number) => void;
}) {
  const rows = pmComplianceListRows(totals);
  const row = ({ outcome, count, share, opens }: PmComplianceListRow) => {
    const body = (
      <>
        <span className="pmc-row-icon">
          <Icon id={outcomeIcons[outcome]} size={16} />
        </span>
        <span className="pmc-row-name">{outcomeText(outcome)}</span>
        {narrow ? null : (
          <span className="pmc-row-note">
            {pmComplianceOutcomeNote(outcome, offPlace)}
          </span>
        )}
        <span className="pmc-row-share">
          {share === null ? null : (
            <>
              {!narrow ? (
                <span className="pmc-share-track" aria-hidden="true">
                  <span data-outcome={outcome} style={{ width: `${share}%` }} />
                </span>
              ) : null}
              {pmComplianceShareText(share, false)}
            </>
          )}
        </span>
        <span className="pmc-row-count">{count}</span>
        <span className="pmc-row-go">
          {opens ? <Icon id="chevron-right" size={14} /> : null}
        </span>
      </>
    );
    return (
      <li key={outcome}>
        {opens ? (
          <button
            type="button"
            className="pmc-row"
            data-opens={pmComplianceScopeKey({ number: outcome, group })}
            aria-description={pmComplianceNumberName(outcome, count, group)}
            onClick={() => onOpen(outcome, count)}
          >
            {body}
          </button>
        ) : (
          <div className="pmc-row is-zero">{body}</div>
        )}
      </li>
    );
  };
  return (
    <>
      <div className="pmc-band">
        <h3>{t("web.pm-compliance.counted")}</h3>
        {totals.due > 0 ? (
          <button
            type="button"
            className="pmc-band-link"
            data-opens={pmComplianceScopeKey({ number: "due", group })}
            aria-label={pmComplianceNumberName("due", totals.due, group)}
            onClick={() => onOpen("due", totals.due)}
          >
            {pmComplianceCountedNote(totals.due)}
            <Icon id="chevron-right" size={14} />
          </button>
        ) : (
          <p>{pmComplianceCountedNote(totals.due)}</p>
        )}
      </div>
      <ul className="pmc-rows">{rows.counted.map(row)}</ul>
      <div className="pmc-band">
        <h3>{t("web.pm-compliance.leftOut")}</h3>
        <p>{pmComplianceLeftOutNote(totals.left_out, totals.due)}</p>
      </div>
      <ul className="pmc-rows">{rows.leftOut.map(row)}</ul>
    </>
  );
}
