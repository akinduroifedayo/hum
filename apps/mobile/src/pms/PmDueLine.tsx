import { t as sessionText } from "@hum/i18n/session";
import type { PmDueView } from "@hum/session";
import { useShell } from "../shell/ui";
import { dueLine } from "./meter-text.ts";
import { RowNote } from "./PmFacts";

/**
 * What stands under a meter or combined PM's due point in a list: whether it
 * is likely first and its forecast date, the other point on its own line, and
 * readings to check. The point itself is the row's figure. Null on a time-only
 * PM.
 */
export function PmDueLine({ view }: { view: PmDueView }) {
  const { colors } = useShell();
  const line = dueLine(view);
  if (!line) return null;
  const about = [
    line.likely ? sessionText("session.pm-meter.likelyFirst") : null,
    line.about,
  ].filter(Boolean);
  return (
    <>
      {about.length > 0 ? <RowNote text={about.join(" · ")} /> : null}
      {line.lines.map((text) => (
        <RowNote key={text} text={text} />
      ))}
      {line.check ? (
        <RowNote icon="warning" color={colors.amberText} text={line.check} />
      ) : null}
    </>
  );
}
