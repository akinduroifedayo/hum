import type { ReportTemplateChoice } from "@hum/session";
import type { ReportRecords } from "../builder/report-records.ts";

export const templateRecordKey = ({ chart, field }: ReportTemplateChoice) =>
  `${chart}:${field}`;

/** Every filter needs an explicit choice from the current site's loaded list. */
export function templateRecordChoices(
  wanted: readonly ReportTemplateChoice[],
  picked: Readonly<Record<string, string | null>>,
  records: Pick<ReportRecords, "current"> | null,
) {
  const choices: (ReportTemplateChoice & { id: string | null })[] = [];
  for (const choice of wanted) {
    const list = records?.current(choice.field);
    const id = picked[templateRecordKey(choice)];
    if (
      list?.state !== "ready" ||
      id === undefined ||
      (id !== null && !list.options.some((option) => option.id === id))
    )
      return null;
    choices.push({ ...choice, id });
  }
  return choices;
}
