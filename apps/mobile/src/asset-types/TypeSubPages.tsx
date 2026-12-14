import type { CriticalityLevel } from "@hum/session";
import { typePage, typesScreen } from "./copy.ts";
import { CritChip, InfoRow, Section } from "./ui";

/** A page pushed from the type page; Back steps out to the type. */
export type TypeSubPage = "fields" | "criticality" | "details";

export function typeSubPageTitle(page: TypeSubPage): string {
  if (page === "fields") return typePage.extraFieldsShort;
  if (page === "criticality") return typePage.criticalityAnswers;
  return typePage.details;
}

/**
 * The rows under Default PMs, each opening what used to sit on the type page.
 * An archived type has no criticality answers to open.
 */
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

/** The last row inside Details while Hum has no spare parts list. */
export function SparePartsRow() {
  return (
    <Section>
      <InfoRow plain label={typePage.spareParts} detail={typePage.laterParts} />
    </Section>
  );
}
