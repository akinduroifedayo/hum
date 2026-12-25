import { useEffect, useState } from "react";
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

/**
 * What a form that saves online would lose. A save Hum never answered may have
 * landed, so the form gives `setSent` what it sent, and leaving asks only about
 * changes made since, as edits to what `sent` names.
 */
export function useSentDraft<T>(draft: T) {
  const [openedAt] = useState(draft);
  const [sent, setSent] = useState<T | null>(null);
  const now = JSON.stringify(draft);
  return {
    changed: now !== JSON.stringify(openedAt) && now !== JSON.stringify(sent),
    sent,
    setSent,
  };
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
