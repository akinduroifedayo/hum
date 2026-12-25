import { t } from "@hum/i18n/web";
import { useState } from "react";
import { DateField } from "@/date-field.tsx";
import { Modal, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { pmComplianceDatesProblemText } from "../pm-compliance-copy.ts";
import { pmComplianceDatesProblem } from "../pm-compliance-model.ts";
import { useFieldCheck } from "../shell/useFieldCheck.ts";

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
  const [from, setFrom] = useState(startFrom);
  const [to, setTo] = useState(startTo);
  const problem = pmComplianceDatesProblem(from, to, today);
  // The words belong to the day that is wrong. An end before its start is the
  // end's.
  const onFirst =
    problem === "missing"
      ? from === ""
      : problem === "after_today" && from > today;
  const text = problem ? pmComplianceDatesProblemText(problem) : undefined;
  const check = useFieldCheck({
    from: onFirst ? text : undefined,
    to: onFirst ? undefined : text,
  });
  return (
    <Modal
      width={480}
      title={t("web.pm-compliance.chooseDates")}
      intro=""
      busy={false}
      onClose={onClose}
      onSubmit={() => {
        if (!check.askAll()) onChoose(from, to);
      }}
      body={
        <div className="hum-day-pair">
          <Row
            label={t("web.pm-compliance.choose.first")}
            error={check.problems.from ?? null}
          >
            {(control) => (
              <DateField
                {...control}
                required
                value={from}
                max={today}
                today={today}
                from={from}
                to={to}
                onChange={(event) => setFrom(event.target.value)}
                onBlur={(event) => check.leave("from", event, from)}
              />
            )}
          </Row>
          <Row
            label={t("web.pm-compliance.choose.last")}
            error={check.problems.to ?? null}
          >
            {(control) => (
              <DateField
                {...control}
                required
                value={to}
                max={today}
                today={today}
                from={from}
                to={to}
                onChange={(event) => setTo(event.target.value)}
                onBlur={(event) => check.leave("to", event, to)}
              />
            )}
          </Row>
        </div>
      }
      note={null}
      actions={
        <>
          <Secondary
            busy={false}
            label={t("web.pm-compliance.choose.cancel")}
            onClick={onClose}
          />
          <button type="submit" className="hum-btn hum-btn--primary">
            {t("web.pm-compliance.choose.apply")}
          </button>
        </>
      }
    />
  );
}
