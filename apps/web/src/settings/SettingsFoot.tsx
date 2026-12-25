import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { type FootState, footView } from "../settings-foot.ts";
import { Icon } from "../shell/Icon.tsx";
import { statesCopy } from "../states-copy.ts";

/**
 * Save and Discard for a settings page (DESIGN.md › Forms and fields,
 * Settings). It is the last child of the page's `<main>`, after the part that
 * scrolls, so it stays in view and never lies over a field.
 */
export function SettingsFoot({
  words,
  wide = false,
  form,
  onSave,
  onDiscard,
  children,
  ...state
}: FootState & {
  words: { save: string; saving: string; discard: string };
  /** As wide as the page, for a section that is a table. */
  wide?: boolean;
  /** The form Save sends, so that Enter in one of its fields does the same. */
  form?: string;
  onSave: () => void;
  onDiscard: () => void;
  /** One more way on, such as Reload. */
  children?: ReactNode;
}) {
  const view = footView(state);
  const shown = view !== null;
  const place = useRef<HTMLDivElement>(null);
  /** The field the person came from, to go back to when the foot goes. */
  const from = useRef<HTMLElement | null>(null);
  /** The width Save had when it was pressed: "Saving…" is a shorter word. */
  const width = useRef<number | undefined>(undefined);
  useEffect(() => {
    const foot = place.current;
    const arrive = ({ relatedTarget: last }: FocusEvent) => {
      if (last instanceof HTMLElement && !foot?.contains(last))
        from.current = last;
    };
    foot?.addEventListener("focusin", arrive);
    return () => foot?.removeEventListener("focusin", arrive);
  }, []);
  useLayoutEffect(() => {
    const field = document.activeElement;
    if (shown) {
      // The foot takes its room from the fields: keep this one in view.
      if (!place.current?.contains(field) && field !== document.body)
        field?.scrollIntoView({ block: "nearest" });
    } else {
      if (from.current?.isConnected && field === document.body)
        from.current.focus();
      from.current = null;
    }
  }, [shown]);
  const { saving, dirty, stale } = state;
  useLayoutEffect(() => {
    // Discarded, and the foot stays, as after a clash: its button is off now
    // and can't keep the focus.
    const at = document.activeElement;
    const lost =
      at === document.body ||
      (place.current?.contains(at) && at?.matches(":disabled"));
    if (!dirty && lost && from.current?.isConnected) from.current.focus();
  }, [dirty]);
  useLayoutEffect(() => {
    // Read again: the button that asked for it is gone.
    if (
      !stale &&
      from.current?.isConnected &&
      document.activeElement === document.body
    )
      from.current.focus();
  }, [stale]);
  useLayoutEffect(() => {
    const field = document.activeElement;
    if (!saving) {
      if (from.current?.isConnected && field === document.body)
        from.current.focus();
    } else if (
      field instanceof HTMLElement &&
      field !== document.body &&
      !place.current?.contains(field)
    )
      // Sent with Enter: the field loses its focus while it is locked.
      from.current = field;
  }, [saving]);
  return (
    <div ref={place} className="settings-foot">
      {view ? (
        <div className={`settings-foot-row${wide ? " is-wide" : ""}`}>
          {view.note ? (
            <div
              className={`settings-foot-note${view.note.tone === "error" ? " is-error" : ""}`}
              role={view.note.tone === "error" ? "alert" : "status"}
            >
              {view.note.tone === "error" ? (
                <Icon id="alert" size={16} />
              ) : null}
              <div>
                {view.note.title ? <strong>{view.note.title}</strong> : null}
                <p>{view.note.text}</p>
              </div>
            </div>
          ) : null}
          <div className="settings-foot-actions">
            {children}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!view.canDiscard}
              onClick={onDiscard}
            >
              {words.discard}
            </button>
            <button
              type={form ? "submit" : "button"}
              form={form}
              className="hum-btn hum-btn--primary"
              // Pressed and saving, it keeps its width and its focus, and
              // refuses a second press.
              style={
                view.primary === "saving"
                  ? { minWidth: width.current }
                  : undefined
              }
              aria-busy={view.primary === "saving"}
              aria-disabled={view.primary === "saving" || undefined}
              disabled={!view.canSave && view.primary !== "saving"}
              onClick={(event) => {
                if (!view.canSave) {
                  event.preventDefault();
                  return;
                }
                width.current = event.currentTarget.offsetWidth;
                if (!form) onSave();
              }}
            >
              {view.primary === "saving"
                ? words.saving
                : view.primary === "retry"
                  ? statesCopy.tryAgain
                  : words.save}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
