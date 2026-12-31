import { t } from "@hum/i18n/web";
import { DEFAULT_OVERVIEW_PERIOD } from "@hum/session/report-overview-dates";
import type { ReportDays, ReportPeriod } from "@hum/session/report-period";
import { useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { Icon } from "../../shell/Icon.tsx";
import { ChooseDates } from "../ChooseDates.tsx";
import { overviewPeriodText } from "./overview-copy.ts";

const PERIODS: readonly { id: string; period: ReportPeriod }[] = [
  { id: "today", period: { kind: "rolling", days: 1 } },
  { id: "week", period: { kind: "to_date", unit: "week" } },
  { id: "month", period: { kind: "to_date", unit: "month" } },
  { id: "days", period: DEFAULT_OVERVIEW_PERIOD },
  { id: "weeks", period: { kind: "rolling", days: 84 } },
];

const periodId = (period: ReportPeriod): string =>
  PERIODS.find((each) => JSON.stringify(each.period) === JSON.stringify(period))
    ?.id ?? "fixed";

/** The report's dates, chosen the way PM compliance chooses its range. */
export function OverviewPeriodMenu({
  period,
  dates,
  today,
  onChoose,
}: {
  period: ReportPeriod;
  /** The days it covers now, where `Choose dates` starts. */
  dates: ReportDays | null;
  today: string;
  onChoose: (period: ReportPeriod) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <MenuTrigger>
        <button
          type="button"
          className="hum-btn hum-btn--secondary rov-period"
          aria-description={t("web.reports-overview.changePeriod")}
        >
          <Icon id="calendar" size={14} />
          <span>{overviewPeriodText(period)}</span>
          <Icon id="chevron-down" size={14} />
        </button>
        <Menu
          aria-label={t("web.reports-overview.period")}
          selectionMode="single"
          selectedKeys={[periodId(period)]}
        >
          {PERIODS.map((each) => (
            <MenuItem
              key={each.id}
              id={each.id}
              onAction={() => onChoose(each.period)}
            >
              {overviewPeriodText(each.period)}
            </MenuItem>
          ))}
          <MenuItem id="fixed" onAction={() => setChoosing(true)}>
            {t("web.pm-compliance.chooseDates")}
          </MenuItem>
        </Menu>
      </MenuTrigger>
      {choosing ? (
        <ChooseDates
          today={today}
          from={dates?.from ?? today}
          to={dates?.to ?? today}
          onChoose={(from, to) => {
            setChoosing(false);
            onChoose({ kind: "fixed", from, to });
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </>
  );
}
