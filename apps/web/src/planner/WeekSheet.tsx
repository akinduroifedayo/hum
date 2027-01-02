import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";
import { weekCopy as words } from "../week-copy.ts";
import { holdSheetOpen } from "./hold-sheet-open.ts";

/**
 * A 440px right side sheet with a scrim (Schedule changes, Draft week). It
 * slides in over 240ms, or fades under Reduce Motion; full width under 768px.
 */
export function WeekSheet({
  labelledBy,
  busy,
  title,
  subtitle,
  onClose,
  holdOpen = false,
  footer,
  children,
}: {
  labelledBy: string;
  busy?: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  /** `from` is the control that asked to close: the × button, or the focused element on Esc. */
  onClose: (from: HTMLElement | null) => void;
  /** `onClose` may refuse, so the browser never closes the sheet by itself. */
  holdOpen?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
  const ask = useEffectEvent(onClose);
  useEffect(() => {
    if (holdOpen && ref.current) return holdSheetOpen(ref.current, ask);
  }, [holdOpen]);
  return (
    <dialog
      ref={ref}
      className="wk-sheet"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        const active = event.currentTarget.ownerDocument.activeElement;
        onClose(active instanceof HTMLElement ? active : null);
      }}
    >
      <header className="wk-sheet-head">
        <div className="wk-sheet-titles">
          <h2 id={labelledBy} className="hum-type-title-section wk-sheet-title">
            {title}
          </h2>
          {subtitle ? <p className="wk-sheet-subtitle">{subtitle}</p> : null}
        </div>
        <button
          type="button"
          className="site-form-close"
          disabled={busy}
          aria-label={words.close}
          onClick={(event) => onClose(event.currentTarget)}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <section
        className="wk-sheet-body"
        aria-labelledby={labelledBy}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The named scroll region needs a Tab stop for Page Down in a read-only change history.
        tabIndex={0}
      >
        {children}
      </section>
      {footer ? <footer className="wk-sheet-foot">{footer}</footer> : null}
    </dialog>
  );
}
