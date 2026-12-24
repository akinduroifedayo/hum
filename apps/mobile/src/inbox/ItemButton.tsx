import { StyleSheet } from "react-native";
import { ActionButton } from "../shell/action-button";
import { useShell } from "../shell/ui";

/** A button inside something to decide: a pair or a stack keeps one height. */
export function ItemButton({
  label,
  tone = "secondary",
  disabled,
  busy,
  onPress,
}: {
  label: string;
  /** `danger` is outlined with red words, for a choice that ends something. */
  tone?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const { platform } = useShell();
  return (
    <ActionButton
      label={label}
      tone={tone}
      size="list"
      disabled={disabled}
      busy={busy}
      style={platform === "ios" ? styles.iosButton : null}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({ iosButton: { minHeight: 50 } });
