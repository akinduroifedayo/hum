import type { RefObject } from "react";
import { HumText } from "../src/shell/ui";
import { useTapInTheClear, type WindowHandle } from "../src/shell/window-leave";

/** Says which pressed notification may open now. */
export function PressedTap({
  tap,
  over,
  onStays,
}: {
  tap: { opens: string } | null;
  over: RefObject<WindowHandle | null>;
  onStays: () => void;
}) {
  const clear = useTapInTheClear(tap, over, onStays);
  return <HumText type="body">{clear?.opens ?? "nothing"}</HumText>;
}
