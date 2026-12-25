import { useLayoutEffect, useRef } from "react";
import { restoreFocus } from "../focus-return.ts";
import { FIELDS } from "./field-check.ts";

/**
 * A form that opens in place of the button that asked for it, and gives the
 * place back on Cancel. Each takes the other's focus with it, so focus goes to
 * the form's first field, then back to the button.
 */
export function useInlineForm(open: boolean) {
  const form = useRef<HTMLFormElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const was = useRef(open);
  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    if (open) form.current?.querySelector<HTMLElement>(FIELDS)?.focus();
    else restoreFocus(opener.current, document);
  }, [open]);
  return { form, opener };
}
