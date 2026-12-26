import { type RefObject, useEffect, useRef, useState } from "react";
import { Keyboard } from "react-native";
import { pmCopy } from "../pms/copy.ts";
import { showDiscardSheet } from "./ask-discard";
import { discard } from "./copy.ts";

interface OpenForm {
  /** What the question says leaving would drop, null when nothing would be. */
  lost: string | null;
  /** Saves what the form keeps however it closes. */
  keep: (() => void) | undefined;
}

const openForms = new Set<RefObject<OpenForm>>();

function askToLeave(
  lost: string | null,
  onLeave: () => void,
  onStay?: () => void,
): void {
  if (lost === null) {
    onLeave();
    return;
  }
  Keyboard.dismiss();
  showDiscardSheet(lost, onLeave, onStay);
}

/**
 * Every way out of a form: Cancel, a swipe down, a tap outside and Android
 * Back. With something `lost`, what this answers asks before `onLeave` drops
 * it, and so does a pressed notification (`leaveOpenForms`).
 */
export function useLeaveAsking(
  lost: string | null,
  keep?: () => void,
): (onLeave: () => void) => void {
  const form = useRef<OpenForm>({ lost, keep });
  useEffect(() => {
    form.current = { lost, keep };
  });
  useEffect(() => {
    openForms.add(form);
    return () => {
      openForms.delete(form);
    };
  }, []);
  return (onLeave) => askToLeave(lost, onLeave);
}

/**
 * `useLeaveAsking` in the usual words, for a form with something `changed`.
 * `editing` is the name of what an edit changes, or null for something new.
 */
export function useLeaveForm(
  changed: boolean,
  editing: string | null,
  keep?: () => void,
): (onLeave: () => void) => void {
  const lost = editing === null ? pmCopy.discardNew : discard.body(editing);
  return useLeaveAsking(changed ? lost : null, keep);
}

/** What leaving the open forms would drop, null when nothing would be. */
export function lostInForms(): string | null {
  const form = [...openForms].findLast((form) => form.current.lost !== null);
  return form?.current.lost ?? null;
}

/** Leaves whatever forms are open for another page, or stays in them. */
export function leaveOpenForms(onLeave: () => void, onStay: () => void): void {
  askToLeave(
    lostInForms(),
    () => {
      for (const form of openForms) form.current.keep?.();
      onLeave();
    },
    onStay,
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
