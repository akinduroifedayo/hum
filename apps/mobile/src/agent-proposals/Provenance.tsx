import { HumText, useShell } from "../shell/ui";
import type { ProvenanceText } from "./model.ts";

/** The muted lines under an agent-set value, a grant's time in mono (#573). */
export function ProvenanceLines({
  lines,
}: {
  lines: readonly ProvenanceText[] | undefined;
}) {
  const { colors } = useShell();
  return lines?.map((line) =>
    typeof line === "string" ? (
      <HumText key={line} type="meta" color={colors.textSecondary}>
        {line}
      </HumText>
    ) : (
      <HumText key={line.text} type="meta" color={colors.textSecondary}>
        {line.before}
        <HumText type="meta" mono color={colors.textSecondary}>
          {line.time}
        </HumText>
        {line.after}
      </HumText>
    ),
  );
}
