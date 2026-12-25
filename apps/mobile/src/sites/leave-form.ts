import { useEffect } from "react";
import { Keyboard } from "react-native";
import { pmCopy } from "../pms/copy.ts";
import { showDiscardSheet } from "./ask-discard";
import { discard } from "./copy.ts";

/**
 * Every way out of a form: Cancel, a swipe down, a tap outside and Android
 * Back. With something `changed` it asks before `onLeave` drops it. `editing`
 * is the name of what an edit changes, or null for something new.
 */
export function leaveForm(
  changed: boolean,
  editing: string | null,
  onLeave: () => void,
): void {
  if (!changed) {
    onLeave();
    return;
  }
  Keyboard.dismiss();
  showDiscardSheet(
    editing === null ? pmCopy.discardNew : discard.body(editing),
    onLeave,
  );
}

/** Tells the page that holds a form's ways out whether the form has `changed`. */
export function useFormChanged(
  changed: boolean,
  onChanged: (changed: boolean) => void,
): void {
  useEffect(() => {
    onChanged(changed);
    return () => onChanged(false);
  }, [changed, onChanged]);
}
