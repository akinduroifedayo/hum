import { useEffect, useId, useRef } from "react";
import { auditCopy as words } from "../audit-copy.ts";
import { auditZoneLabel, exportsInBackground } from "../audit-model.ts";
import type { ExportRun } from "./useAuditExport.ts";

/** `Export audit trail` (56-05): the current filters, as a CSV, never grouped. */
export function ExportDialog({
  open,
  siteName,
  timeZone,
  filters,
  count,
  admin,
  run,
  onExport,
  onClose,
}: {
  open: boolean;
  siteName: string;
  timeZone: string;
  filters: string;
  count: number;
  /** Admin exports carry each person's email. */
  admin: boolean;
  run: ExportRun;
  onExport: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const background = exportsInBackground(count);
  const sending = run.kind === "sending";

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnTo.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
      returnTo.current?.focus();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="audit-export"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!sending) onClose();
      }}
    >
      {open ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!sending) onExport();
          }}
        >
          <h2 id={titleId} className="hum-type-title-section">
            {words.exportTitle}
          </h2>
          <p className="audit-export-body">
            {background ? words.exportBodyLarge : words.exportBody}
          </p>
          <dl className="audit-export-summary">
            <div>
              <dt>{words.summarySite}</dt>
              <dd>{siteName}</dd>
            </div>
            <div>
              <dt>{words.summaryFilters}</dt>
              <dd>{filters}</dd>
            </div>
            <div>
              <dt>{words.summaryEntries}</dt>
              <dd className="is-mono">{count.toLocaleString("en-US")}</dd>
            </div>
          </dl>
          <p className="audit-export-label">{words.rowHas}</p>
          <p className="audit-export-fields">{words.rowFields(admin)}</p>
          <p className="audit-export-note">
            {words.timeZoneNote(auditZoneLabel(timeZone))}
          </p>
          {run.kind === "problem" ? (
            <p className="audit-export-problem" role="alert">
              {run.text}
            </p>
          ) : null}
          <div className="audit-export-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={sending}
              onClick={onClose}
            >
              {words.cancel}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={sending ? true : undefined}
              disabled={sending}
            >
              {sending
                ? words.exporting
                : background
                  ? words.prepare(count)
                  : words.exportNow(count)}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
