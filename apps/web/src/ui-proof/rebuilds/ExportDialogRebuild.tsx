import { type ReactNode, useEffect, useState } from "react";
import { auditCopy as words } from "../../audit-copy.ts";
import { auditZoneLabel, exportsInBackground } from "../../audit-model.ts";
import { Button } from "../../ui/button.tsx";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTrigger,
} from "../../ui/modal.tsx";

/**
 * `Export audit trail` rebuilt on the copied Modal (#881), beside today's
 * native `<dialog>` on the proof page. Same words and parts in the same
 * order; the proof's export runs for two seconds and closes, so the busy
 * rule (`×`, `Esc` and Cancel do nothing) can be tried.
 */
export function ExportDialogRebuild({
  trigger,
  siteName,
  timeZone,
  filters,
  count,
  admin,
}: {
  trigger: string;
  siteName: string;
  timeZone: string;
  filters: string;
  count: number;
  admin: boolean;
}) {
  const [sending, setSending] = useState(false);
  const background = exportsInBackground(count);
  return (
    <ModalTrigger>
      <Button variant="secondary">{trigger}</Button>
      <Modal isBusy={sending}>
        {({ close }) => (
          <ExportBody
            sending={sending}
            onSent={() => {
              setSending(false);
              close();
            }}
          >
            <ModalHeader
              title={words.exportTitle}
              description={
                background ? words.exportBodyLarge : words.exportBody
              }
            />
            <ModalBody>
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
            </ModalBody>
            <ModalFooter>
              <Button variant="secondary" isDisabled={sending} onPress={close}>
                {words.cancel}
              </Button>
              <Button isPending={sending} onPress={() => setSending(true)}>
                {sending
                  ? words.exporting
                  : background
                    ? words.prepare(count)
                    : words.exportNow(count)}
              </Button>
            </ModalFooter>
          </ExportBody>
        )}
      </Modal>
    </ModalTrigger>
  );
}

/** Ends the proof's two-second export while the dialog is still open. */
function ExportBody({
  sending,
  onSent,
  children,
}: {
  sending: boolean;
  onSent: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!sending) return;
    const timer = setTimeout(onSent, 2000);
    return () => clearTimeout(timer);
  }, [sending, onSent]);
  return children;
}
