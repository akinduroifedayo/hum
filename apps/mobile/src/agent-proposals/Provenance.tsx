import { HumText, useShell } from "../shell/ui";

/** The muted lines under an agent-set value. */
export function ProvenanceLines({
  lines,
}: {
  lines: readonly string[] | undefined;
}) {
  const { colors } = useShell();
  return lines?.map((line) => (
    <HumText key={line} type="meta" color={colors.textSecondary}>
      {line}
    </HumText>
  ));
}
