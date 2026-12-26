import { t } from "@hum/i18n/web";
import {
  type PmDraftPlate,
  type PmDraftView,
  pmDraftReviewCopy,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { DocumentDialog } from "../../documents/DocumentDialog.tsx";
import { useModalDialog } from "../../modal-dialog.ts";
import { Icon } from "../../shell/Icon.tsx";
import type { Pms } from "../usePms.ts";
import type { PmDraftWidth } from "./use-width.ts";

/**
 * The page or the words Hum read for one field, with the quoted words marked
 * in the text itself, so a screen reader hears where the quote starts and ends.
 */
export function SourcePlate({
  plate,
  view,
  pms,
  notify,
  titleId,
}: {
  plate: PmDraftPlate;
  view: PmDraftView;
  pms: Pms;
  notify: (message: string) => void;
  titleId: string;
}) {
  const copy = pmDraftReviewCopy;
  const page = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState(false);
  const source = view.source;
  const documentId = source.kind === "document" ? source.document_id : null;

  // The marked passage comes into view inside the plate, never by moving the page.
  useEffect(() => {
    const box = page.current;
    const marked = mark.current;
    if (!box || !marked) return;
    box.scrollTop = Math.max(0, marked.offsetTop - box.clientHeight / 3);
  }, [plate.text, plate.marked?.before]);

  return (
    <div className="pmd-plate">
      <header className="pmd-plate-head">
        <div>
          <h2 id={titleId} className="hum-type-title-section">
            {plate.title}
          </h2>
          <p className="pmd-muted">{plate.context}</p>
        </div>
        {plate.pageOf ? (
          <span className="wo-mono-reading pmd-page-of">{plate.pageOf}</span>
        ) : null}
      </header>
      <div className="pmd-plate-page" ref={page}>
        {plate.text === null ? (
          <p className="pmd-muted">{t("web.pm-drafts.noPageText")}</p>
        ) : plate.marked ? (
          <p className="pmd-page-text">
            {plate.marked.before}
            <mark ref={mark}>
              <span className="sr-only">{t("web.pm-drafts.quoteStart")}</span>
              {plate.marked.quote}
              <span className="sr-only">{t("web.pm-drafts.quoteEnd")}</span>
            </mark>
            {plate.marked.after}
          </p>
        ) : (
          <p className="pmd-page-text">{plate.text}</p>
        )}
      </div>
      <footer className="pmd-plate-foot">
        <p className="pmd-muted">{plate.foot}</p>
        {plate.kind === "page" && documentId && pms.documentsApi ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setOpened(true)}
          >
            {copy.openDocument}
          </button>
        ) : null}
      </footer>
      {opened &&
      documentId &&
      pms.documentsApi &&
      source.kind === "document" ? (
        <DocumentDialog
          api={pms.documentsApi}
          documentId={documentId}
          version={source.version_id}
          online={pms.online}
          notify={notify}
          onClose={() => setOpened(false)}
        />
      ) : null}
    </div>
  );
}

/**
 * Below `1280px` the cited page opens over the draft: a `440px` sheet, or the
 * whole screen below `768px` with `‹ Draft to review`. Closing it gives focus
 * back to the link that opened it.
 */
export function SourceSheet({
  plate,
  view,
  pms,
  width,
  notify,
  onClose,
}: {
  plate: PmDraftPlate;
  view: PmDraftView;
  pms: Pms;
  width: Exclude<PmDraftWidth, "wide">;
  notify: (message: string) => void;
  onClose: () => void;
}) {
  const copy = pmDraftReviewCopy;
  const ref = useRef<HTMLDialogElement>(null);
  const opened = useModalDialog(ref);
  return (
    <dialog
      ref={ref}
      className={`pmd-sheet pmd-dialog is-${width}`}
      aria-labelledby="pmd-sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="pmd-sheet-bar" ref={opened}>
        {width === "narrow" ? (
          <button type="button" className="pmd-back" onClick={onClose}>
            <Icon id="chevron-right" size={16} />
            {copy.backToReview}
          </button>
        ) : (
          <button
            type="button"
            className="hum-btn pm-ghost pmd-sheet-close"
            aria-label={t("web.pm-drafts.closeSheet")}
            onClick={onClose}
          >
            <Icon id="close" size={16} />
          </button>
        )}
      </div>
      <SourcePlate
        plate={plate}
        view={view}
        pms={pms}
        notify={notify}
        titleId="pmd-sheet-title"
      />
    </dialog>
  );
}
