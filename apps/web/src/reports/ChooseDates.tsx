import { t } from "@hum/i18n/web";
import { useRef, useState } from "react";
import { useModalDialog } from "../modal-dialog.ts";
import { pmComplianceDatesProblemText } from "../pm-compliance-copy.ts";
import { pmComplianceDatesProblem } from "../pm-compliance-model.ts";

/** `Choose dates`: a first and a last day in the site's calendar, neither after today. */
export function ChooseDates({
  today,
  from: startFrom,
  to: startTo,
  onChoose,
  onClose,
}: {
  today: string;
  from: string;
  to: string;
  onChoose: (from: string, to: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const openNow = useModalDialog(ref);
  const [from, setFrom] = useState(startFrom);
  const [to, setTo] = useState(startTo);
  const [tried, setTried] = useState(false);
  const problem = pmComplianceDatesProblem(from, to, today);
  return (
    <dialog
      ref={ref}
      className="wk-dialog pmc-dates"
      aria-labelledby="pmc-dates-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!problem) onChoose(from, to);
        }}
      >
        <h2
          ref={openNow}
          id="pmc-dates-title"
          className="hum-type-title-section wk-dialog-title"
        >
          {t("web.pm-compliance.chooseDates")}
        </h2>
        <div className="pmc-dates-fields">
          <label className="pmc-field">
            <span>{t("web.pm-compliance.choose.first")}</span>
            <input
              type="date"
              className="hum-input"
              value={from}
              max={today}
              onChange={(e) => setFrom(e.target.value)}
              aria-invalid={tried && problem !== null}
              aria-describedby={
                tried && problem ? "pmc-dates-problem" : undefined
              }
            />
          </label>
          <label className="pmc-field">
            <span>{t("web.pm-compliance.choose.last")}</span>
            <input
              type="date"
              className="hum-input"
              value={to}
              max={today}
              onChange={(e) => setTo(e.target.value)}
              aria-invalid={tried && problem !== null}
              aria-describedby={
                tried && problem ? "pmc-dates-problem" : undefined
              }
            />
          </label>
        </div>
        {tried && problem ? (
          <p id="pmc-dates-problem" className="pmc-dates-problem" role="alert">
            {pmComplianceDatesProblemText(problem)}
          </p>
        ) : null}
        <div className="wk-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
          >
            {t("web.pm-compliance.choose.cancel")}
          </button>
          <button type="submit" className="hum-btn hum-btn--primary">
            {t("web.pm-compliance.choose.apply")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
