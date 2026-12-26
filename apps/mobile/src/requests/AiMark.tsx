import { radius, spacing } from "@hum/tokens";
import { HumText, useShell } from "../shell/ui";
import { requestsCopy } from "./copy.ts";

/** The phone's cobalt label for a value Hum proposed. */
export function AiMark({
  value,
  kind = "label",
}: {
  value?: string;
  kind?: "label" | "chip" | "row";
}) {
  const { colors } = useShell();
  return (
    <HumText
      type={kind === "label" ? "body" : "meta"}
      color={colors.focus}
      style={
        kind === "chip"
          ? {
              alignSelf: "flex-start",
              borderRadius: radius.xs,
              paddingHorizontal: spacing.unit,
              borderColor: colors.focus,
              borderWidth: 1,
              backgroundColor: colors.surface,
              fontWeight: "700",
            }
          : undefined
      }
    >
      {value === undefined ? requestsCopy.ai : requestsCopy.aiValue(value)}
    </HumText>
  );
}
