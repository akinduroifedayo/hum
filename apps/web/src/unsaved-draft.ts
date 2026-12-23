import { t } from "@hum/i18n/web";
import { useEffect } from "react";
import type { FormState } from "./requests-model.ts";

/** Typing on a record page that is lost when another record opens over it. */
export type UnsavedDraft = "close-out" | "record" | "report";

const held = new Map<symbol, UnsavedDraft>();

/** Marks a draft as unsaved until the returned release runs. */
export function holdDraft(draft: UnsavedDraft): () => void {
  const key = Symbol(draft);
  held.set(key, draft);
  return () => {
    held.delete(key);
  };
}

/** The unsaved draft on screen, if any. */
export function unsavedDraft(): UnsavedDraft | null {
  return held.values().next().value ?? null;
}

/** Holds `draft` while its form is on screen and `dirty`. */
export function useUnsavedDraft(draft: UnsavedDraft, dirty: boolean): void {
  useEffect(() => (dirty ? holdDraft(draft) : undefined), [draft, dirty]);
}

const windows = new Set<symbol>();

/**
 * Notices typing in the form of a window open over the page, until the
 * returned release runs. A search box in a window has no form.
 */
export function holdWindow(dialog: EventTarget | null): () => void {
  const key = Symbol("window");
  const typed = ({ target }: Event) => {
    if ((target as Element).closest("form")) windows.add(key);
  };
  dialog?.addEventListener("input", typed);
  return () => {
    dialog?.removeEventListener("input", typed);
    windows.delete(key);
  };
}

/**
 * Whether a window over the page holds typing. The page behind it is out of
 * reach, so only the browser's own Back, Forward or reload can drop it.
 */
export function typedInWindow(): boolean {
  return windows.size > 0;
}

/** Whether a problem report holds anything the person added and hasn't sent. */
export function isReportDirty(form: FormState): boolean {
  if (form.kind === "sent") return false;
  const { text, email, photos, preparing } = form.draft;
  return (
    text.trim() !== "" ||
    email.trim() !== "" ||
    photos.length > 0 ||
    preparing > 0
  );
}

/** The leave dialog's sentence for the draft that would be lost. */
export function draftLeaveIntro(draft: UnsavedDraft): string {
  if (draft === "close-out") return t("web.leave-guard.draft.close-out");
  if (draft === "record") return t("web.orderPage.leaveTyping");
  return t("web.leave-guard.draft.report");
}
