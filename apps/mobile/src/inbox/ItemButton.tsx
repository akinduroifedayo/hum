import { ActionButton } from "../shell/action-button";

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
  return (
    <ActionButton
      label={label}
      tone={tone}
      size="list"
      disabled={disabled}
      busy={busy}
      onPress={onPress}
    />
  );
}
