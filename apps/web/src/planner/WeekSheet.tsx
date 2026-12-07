import { type ReactNode, useEffect, useRef } from "react";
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
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="wk-sheet"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="wk-sheet-head">
        <div className="wk-sheet-titles">
          <h2 id={labelledBy} className="wk-sheet-title">
            {title}
          </h2>
          {subtitle ? <p className="wk-sheet-subtitle">{subtitle}</p> : null}
        </div>
        <button
          type="button"
          className="site-form-close"
          aria-label={words.close}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <div className="wk-sheet-body">{children}</div>
      {footer ? <footer className="wk-sheet-foot">{footer}</footer> : null}
    </dialog>
  );
}
