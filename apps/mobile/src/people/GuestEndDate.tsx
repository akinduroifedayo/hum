import { t } from "@hum/i18n/mobile";
import { DateField } from "../auth/DateField";

/** The picker edits a calendar day. Hum applies the site's time zone at expiry. */
export function GuestEndDate({
  today,
  value,
  onChange,
}: {
  today: string;
  value: string;
  onChange: (day: string) => void;
}) {
  return (
    <DateField
      label={t("mobile.people.guestEndDate.label")}
      value={value}
      empty={t("mobile.people.guestEndDate.chooseDate")}
      today={today}
      minimum={today}
      help={t("mobile.work-orders.copy.workOrderCopy.guestEndsOnHelp")}
      onChange={onChange}
    />
  );
}
