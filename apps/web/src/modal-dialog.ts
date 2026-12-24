import { type RefObject, useCallback, useEffect, useRef } from "react";
import { pageHeading, restoreFocus } from "./focus-return.ts";
import { holdWindow } from "./unsaved-draft.ts";

type Opener = { current: HTMLElement | null };

type ModalTarget = {
  open: boolean;
  contains: (node: Node | null) => boolean;
  showModal: () => void;
};

/**
 * Opens a `<dialog>` as modal when it mounts and gives focus back to its
 * opener when it unmounts. Every dialog that lives only while open uses this,
 * so none drops focus on the page body.
 *
 * Initial focus (#881, DESIGN.md › Dialogs (web) › Focus): React runs a
 * control's `autoFocus` while committing, before any effect, and a closed
 * dialog is hidden, so that focus does nothing and `showModal()` later puts
 * focus on the first control, the ×. Put the returned ref on an element that
 * comes before every `autoFocus` control (the dialog's header): React attaches
 * it in the same commit, before those controls, so the dialog is already open
 * when their `autoFocus` runs. A dialog without that ref opens in an effect,
 * as before.
 */
export function useModalDialog(
  ref: RefObject<HTMLDialogElement | null>,
): (node: HTMLElement | null) => void {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    openModal(ref.current, opener);
    const release = holdWindow(ref.current);
    return () => {
      release();
      restoreFocus(opener.current, document, () => pageHeading());
    };
  }, [ref]);
  return useCallback((node: HTMLElement | null) => {
    if (node) openModal(node.closest("dialog"), opener);
  }, []);
}

/**
 * Opens `dialog` as modal unless it is open already, first noting the control
 * that had focus (the opener) so focus can go back to it on close (#679). A
 * second call (React's StrictMode) finds the dialog open and keeps the opener.
 */
export function openModal(
  dialog: ModalTarget | null,
  opener: Opener,
  doc: { activeElement: unknown; body: unknown } = document,
): void {
  if (!dialog || dialog.open) return;
  const active = doc.activeElement as HTMLElement | null;
  if (
    active &&
    active !== doc.body &&
    typeof active.focus === "function" &&
    !dialog.contains(active)
  )
    opener.current = active;
  dialog.showModal();
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Hum's Select is a button that opens its own list. */
const SELECT = 'button[role="combobox"]';

const NOT_FIELDS = new Set(["hidden", "button", "submit", "reset", "image"]);

/**
 * The field a dialog opens on when no control names itself (#881, DESIGN.md
 * › Dialogs (web) › Focus): the first one that can take a value now. A radio
 * stands for its group, so the group's chosen radio wins, as it does on Tab.
 */
export function firstField(fields: Iterable<Field>): Field | null {
  const usable = [...fields].filter(
    (f) =>
      (!NOT_FIELDS.has(f.type) || f.matches(SELECT)) &&
      !f.matches(":disabled") &&
      !("readOnly" in f && f.readOnly) &&
      f.getClientRects().length > 0,
  );
  const first = usable[0] ?? null;
  if (first?.type !== "radio") return first;
  const group = usable.filter(
    (f) => f.type === "radio" && f.name === first.name,
  );
  return group.find((f) => "checked" in f && f.checked) ?? first;
}

/**
 * Moves focus to the body's first field unless a named target (an
 * `autoFocus` control in the body) already has it. A dialog without a field
 * keeps the focus `showModal()` gave its first control, the ×. The body has
 * just opened at its top, so focus doesn't scroll it: a body wider than the
 * dialog would otherwise shift sideways.
 */
export function focusFirstField(
  body: HTMLElement | null,
  doc: { activeElement: unknown } = document,
): void {
  if (!body || body.contains(doc.activeElement as Node | null)) return;
  firstField(
    body.querySelectorAll<Field>(`input, select, textarea, ${SELECT}`),
  )?.focus({ preventScroll: true });
}
