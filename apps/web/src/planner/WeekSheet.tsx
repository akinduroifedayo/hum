import { type ReactNode, useRef } from "react";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";
import { weekCopy as words } from "../week-copy.ts";

/**
 * A 440px right side sheet with a scrim (Schedule changes, Draft week). It
 * slides in over 240ms, or fades under Reduce Motion; full width under 768px.
 */
export function WeekSheet({
  labelledBy,
  title,
  subtitle,
  onClose,
  footer,
  children,
}: {
  labelledBy: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** `from` is the control that asked to close: the × button, or the focused element on Esc. */
  onClose: (from: HTMLElement | null) => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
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
          aria-label={words.close}
          onClick={(event) => onClose(event.currentTarget)}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <div className="wk-sheet-body">{children}</div>
      {footer ? <footer className="wk-sheet-foot">{footer}</footer> : null}
    </dialog>
  );
}
