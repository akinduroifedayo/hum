import { ActionButton } from "../shell/action-button";

/** A button inside something to decide: a pair or a stack keeps one height. */
export function ItemButton({
  label,
  tone = "secondary",
  locked,
  disabled,
  busy,
  onPress,
}: {
  label: string;
  /** `danger` is outlined with red words, for a choice that ends something. */
  tone?: "primary" | "secondary" | "danger";
  /** Something holds it, so it shows a lock. */
  locked?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <ActionButton
      label={label}
      tone={tone}
      size="list"
      locked={locked}
      disabled={disabled}
      busy={busy}
      onPress={onPress}
    />
  );
}
