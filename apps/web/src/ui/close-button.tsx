// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import { IconButton, type IconButtonProps } from "./icon-button.tsx";

/**
 * The × that closes a dialog, drawer or toast (DESIGN.md › Dialogs (web),
 * Header): Hum's 28px ghost square with the 16px `close` icon, named
 * "Close". BoardUI draws its own X per size in a tinted circle; Hum keeps its
 * one icon set and the plain × the tray and site forms already use.
 */
export interface CloseButtonProps
  extends Omit<IconButtonProps, "icon" | "aria-label" | "variant" | "size"> {
  /** Defaults to "Close". */
  "aria-label"?: string;
}

export function CloseButton({
  "aria-label": label,
  ...props
}: CloseButtonProps) {
  return (
    <IconButton
      {...props}
      icon="close"
      variant="ghost"
      size="small"
      aria-label={label ?? t("web-ui.close-button.close")}
    />
  );
}
