import { useRef } from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { auditCopy as words } from "../audit-copy.ts";
import { auditZoneLabel, exportsInBackground } from "../audit-model.ts";
import type { ExportRun } from "./useAuditExport.ts";

/** `Export audit trail` (56-05): the current filters, as a CSV, never grouped. */
export function ExportDialog({
  siteName,
  timeZone,
  filters,
  count,
  admin,
  run,
  onExport,
  onClose,
}: {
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
  const primary = useRef<HTMLButtonElement>(null);
  /** The width Export had when it was pressed: "Exporting…" is another word. */
  const width = useRef<number | undefined>(undefined);
  const background = exportsInBackground(count);
  const sending = run.kind === "sending";
  return (
    <Modal
      width={480}
      className="audit-export-dialog"
      title={words.exportTitle}
      intro={background ? words.exportBodyLarge : words.exportBody}
      busy={sending}
      onClose={onClose}
      onSubmit={() => {
        if (sending) return;
        width.current = primary.current?.offsetWidth;
        onExport();
      }}
      body={
        <>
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
              <dd>{count.toLocaleString("en-US")}</dd>
            </div>
          </dl>
          <div className="audit-export-row">
            <p className="hum-label">{words.rowHas}</p>
            <p>{words.rowFields(admin)}</p>
            <p>{words.timeZoneNote(auditZoneLabel(timeZone))}</p>
          </div>
        </>
      }
      note={run.kind === "problem" ? run.text : null}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending}
            onClick={onClose}
          >
            {words.cancel}
          </button>
          <button
            ref={primary}
            type="submit"
            className="hum-btn hum-btn--primary"
            style={sending ? { minWidth: width.current } : undefined}
            aria-busy={sending || undefined}
            aria-disabled={sending || undefined}
          >
            {sending
              ? words.exporting
              : background
                ? words.prepare(count)
                : words.exportNow(count)}
          </button>
        </>
      }
    />
  );
}
