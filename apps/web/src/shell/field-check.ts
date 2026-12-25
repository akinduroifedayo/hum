import { toPlainButton } from "../pressed-button.ts";

/** What is wrong with each field now, in the words its error shows. */
export type FieldProblems = Partial<Record<string, string>>;

/** The fields asked about that are still wrong: one put right is let go. */
export function stillWrong(
  asked: readonly string[],
  now: FieldProblems,
): readonly string[] {
  return asked.every((field) => now[field])
    ? asked
    : asked.filter((field) => now[field]);
}

/** What to show: only a field that was left, or a form that was sent, is told. */
export function shownProblems(
  asked: readonly string[],
  now: FieldProblems,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(now).flatMap(([field, problem]) =>
      problem && asked.includes(field) ? [[field, problem]] : [],
    ),
  );
}

type Next = { tagName: string; role: string | null } | null;

/**
 * A press on a button isn't leaving: an error that pushes the page down would
 * move the button from under the pointer.
 */
export function isLeaving(next: Next): boolean {
  return !toPlainButton(next);
}

/** Whether leaving a field checks it. One left empty waits for the save. */
export function checksOnLeaving(value: string, next: Next): boolean {
  return value.trim() !== "" && isLeaving(next);
}

/** Whether a form holds anything other than what it opened with. */
export function changed<T extends object>(now: T, start: T): boolean {
  return JSON.stringify(now) !== JSON.stringify(start);
}

export const FIELDS = "input, textarea, button, [tabindex]";

/** Puts focus on a form's first wrong field, with its label in view. */
export function focusFirstWrong(form: ParentNode | null): boolean {
  const wrong = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!wrong) return false;
  const field = wrong.matches(FIELDS)
    ? wrong
    : (wrong.querySelector<HTMLElement>(FIELDS) ?? wrong);
  field.focus({ preventScroll: true });
  (wrong.closest(".hum-field") ?? wrong).scrollIntoView({ block: "nearest" });
  return true;
}

/**
 * Focus once an answer is in: on the first field it refused, else back where
 * the save left from. A field is locked while it saves and so loses focus.
 */
export function focusAfterAnswer(
  form: ParentNode | null,
  left: HTMLElement | null,
) {
  if (focusFirstWrong(form) || !left?.isConnected) return;
  const { activeElement, body } = left.ownerDocument;
  if (activeElement === null || activeElement === body)
    left.focus({ preventScroll: true });
}
