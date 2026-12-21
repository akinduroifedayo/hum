import { t } from "@hum/i18n/mobile";
import type { CriticalityLevel } from "@hum/session";
import { typePage, typesScreen } from "./copy.ts";
import { CritChip, InfoRow, Section } from "./ui";

export type TypeSubPage = "fields" | "criticality" | "details";

export function typeSubPageTitle(page: TypeSubPage): string {
  if (page === "fields") return typePage.extraFieldsShort;
  if (page === "criticality")
    return t("mobile.assets.copy.criticalityCopy.criticality");
  return typePage.details;
}

export function TypeRows({
  fields,
  level,
  archived,
  onOpen,
}: {
  fields: number;
  level: CriticalityLevel | null;
  archived: boolean;
  onOpen: (page: TypeSubPage) => void;
}) {
  return (
    <Section inset>
      <InfoRow
        label={typePage.extraFieldsShort}
        value={fields.toLocaleString("en-US")}
        onPress={() => onOpen("fields")}
      />
      {archived ? null : (
        <InfoRow
          label={typePage.criticalityAnswers}
          trailing={<CritChip level={level} />}
          spoken={`${typePage.criticalityAnswers}, ${
            level ? typesScreen.crit(level) : typesScreen.notScored
          }`}
          onPress={() => onOpen("criticality")}
        />
      )}
      <InfoRow label={typePage.details} onPress={() => onOpen("details")} />
    </Section>
  );
}

export function SparePartsRow() {
  return (
    <Section>
      <InfoRow plain label={typePage.spareParts} detail={typePage.laterParts} />
    </Section>
  );
}
