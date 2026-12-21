import { radius } from "@hum/tokens";
import { StyleSheet } from "react-native";
import { Icon } from "./icons";
import { touchTarget } from "./layout.ts";
import { Press, useShell } from "./ui";

export function ChartStep({
  delta,
  label,
  onStep,
}: {
  delta: -1 | 1;
  label: string;
  onStep: (() => void) | undefined;
}) {
  const { platform, colors } = useShell();
  const size = touchTarget[platform].size;
  return (
    <Press
      state={{ disabled: !onStep }}
      label={label}
      onPress={onStep}
      style={[
        styles.step,
        {
          minWidth: size,
          minHeight: size,
          borderColor: colors.hairlineStrong,
          opacity: onStep ? 1 : 0.45,
        },
      ]}
    >
      <Icon
        name={delta === -1 ? "chevron-left" : "chevron-right"}
        size={18}
        color={colors.textPrimary}
      />
    </Press>
  );
}

const styles = StyleSheet.create({
  step: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
});
