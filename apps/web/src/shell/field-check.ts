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
  return next?.tagName !== "BUTTON" || next.role !== null;
}

/** Whether leaving a field checks it. One left empty waits for the save. */
export function checksOnLeaving(value: string, next: Next): boolean {
  return value.trim() !== "" && isLeaving(next);
}

const FIELDS = "input, textarea, button, [tabindex]";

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
