import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Whether the editor that asked is still the one on screen. An answer can land
 * after its editor was left, when the shell's screen, unsaved mark and focus
 * belong to another one, even for the same PM.
 */
export function useStillOpen(): () => boolean {
  const open = useRef(false);
  useLayoutEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  return useCallback(() => open.current, []);
}
