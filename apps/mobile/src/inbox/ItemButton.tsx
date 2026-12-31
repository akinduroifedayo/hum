import type { Ref } from "react";
import type { HostInstance } from "react-native";
import { ActionButton } from "../shell/action-button";

/** A button inside something to decide: a pair or a stack keeps one height. */
export function ItemButton({
  label,
  tone = "secondary",
  locked,
  disabled,
  busy,
  ref,
  onPress,
}: {
  label: string;
  /** `danger` is outlined with red words, for a choice that ends something. */
  tone?: "primary" | "secondary" | "danger";
  /** Something holds it, so it shows a lock. */
  locked?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** The button itself, to move a screen reader's focus back to. */
  ref?: Ref<HostInstance>;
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
      ref={ref}
      onPress={onPress}
    />
  );
}
