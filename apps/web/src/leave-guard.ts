/**
 * Settings pages that ask before anything leaves them with unsaved edits
 * (DESIGN.md "Leaving with unsaved edits": the Hold-reasons discard dialog).
 * Each reports its own state through `onDirty`; the Shell asks with `LeaveDialog`.
 */
export const LEAVE_GUARDED_PAGES = [
  "priority",
  "hold-reasons",
  "close-out",
  "notification-settings",
  "notification-defaults",
  "ai",
  "labour",
] as const;

export type LeaveGuardedPage = (typeof LEAVE_GUARDED_PAGES)[number];

export type DirtyPages = Readonly<Partial<Record<LeaveGuardedPage, boolean>>>;

function isGuarded(page: string): page is LeaveGuardedPage {
  return (LEAVE_GUARDED_PAGES as readonly string[]).includes(page);
}

/** Whether leaving the open page asks first. */
export function asksBeforeLeaving(page: string, dirty: DirtyPages): boolean {
  return isGuarded(page) && dirty[page] === true;
}

/** One page's report; the same object back when nothing changed. */
export function markDirty(
  dirty: DirtyPages,
  page: LeaveGuardedPage,
  value: boolean,
): DirtyPages {
  if ((dirty[page] === true) === value) return dirty;
  return { ...dirty, [page]: value };
}
