import { t } from "@hum/i18n/web";
import {
  type DocumentFile,
  type PmDraftView,
  pmDraftReviewCopy,
  pmDraftSafety,
} from "@hum/session";
import { type FormEvent, useEffect, useState } from "react";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import { Modal } from "../../asset-types/TypeDialogs.tsx";
import { DocumentDialog, Viewer } from "../../documents/DocumentDialog.tsx";
import { Icon } from "../../shell/Icon.tsx";
import { SkeletonLines } from "../../shell/States.tsx";
import type { Pms } from "../usePms.ts";
import type { PmDraftWidth } from "./use-width.ts";

const noReport = () => {};

/**
 * The safety block. Hum links an approved procedure and shows its file as
 * approved; it never writes or copies the steps (AI rule 5), so nothing here
 * is confirmed or edited. The link can go, or point at another procedure.
 */
export function PmDraftSafetyBlock({
  view,
  procedureId,
  timeZone,
  width,
  may,
  pms,
  notify,
  onProcedure,
}: {
  view: PmDraftView;
  procedureId: string | null;
  timeZone: string;
  width: PmDraftWidth;
  may: boolean;
  pms: Pms;
  notify: (message: string) => void;
  onProcedure: (id: string | null) => void;
}) {
  const copy = pmDraftReviewCopy;
  const safety = pmDraftSafety(
    { ...view, procedure_id: procedureId },
    timeZone,
  );
  const procedure = safety.procedure;
  const [file, setFile] = useState<DocumentFile | "failed" | null>(null);
  const [opened, setOpened] = useState(false);
  const [picking, setPicking] = useState(false);
  const api = pms.documentsApi;
  const { online } = pms;
  const documentId = procedure?.document_id;
  const versionId = procedure?.version_id;

  useEffect(() => {
    setFile(null);
    if (!documentId || !api || !online) return;
    let live = true;
    void api.detail(documentId).then((result) => {
      if (!live) return;
      const shown = result.ok
        ? result.value.versions.find((v) => v.id === versionId)
        : undefined;
      setFile(shown ?? "failed");
    });
    return () => {
      live = false;
    };
  }, [api, online, documentId, versionId]);

  const others = view.procedures.filter((p) => p.document_id !== procedureId);

  return (
    <section className="pm-card pmd-section" aria-labelledby="pmd-safety">
      <header className="pmd-section-head">
        <h2 id="pmd-safety" className="hum-type-title-section">
          {width === "narrow" ? copy.safetyShort : copy.safety}
        </h2>
        {width === "narrow" ? null : (
          <p className="pmd-muted">{copy.notDrafted}</p>
        )}
      </header>
      <div className="pmd-safety">
        {procedure ? (
          <>
            <div className="pmd-safety-head">
              <Icon id="lock" size={16} />
              <span className="pmd-strong">{procedure.title}</span>
              <span className="pmd-version">{safety.version}</span>
              {api ? (
                <button
                  type="button"
                  className="pmd-text-button"
                  onClick={() => setOpened(true)}
                >
                  {copy.openProcedure}
                </button>
              ) : null}
            </div>
            <div className="pmd-safety-file">
              {file === "failed" || (!online && file === null) ? (
                <p className="pmd-muted">
                  {t("web.pm-drafts.procedureFailed")}
                </p>
              ) : file ? (
                <Viewer file={file} reading={false} report={noReport} />
              ) : (
                <SkeletonLines
                  rows={3}
                  label={t("web.pm-drafts.procedureLoading")}
                />
              )}
            </div>
          </>
        ) : null}
        <p className="pmd-note">{safety.note}</p>
        {may && (procedure || others.length > 0) ? (
          <div className="pmd-safety-actions">
            {procedure ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => onProcedure(null)}
              >
                {copy.removeLink}
              </button>
            ) : null}
            {others.length > 0 ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setPicking(true)}
              >
                {procedure
                  ? copy.pickAnother
                  : t("web.pm-drafts.pickProcedure")}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {opened && procedure && api ? (
        <DocumentDialog
          api={api}
          documentId={procedure.document_id}
          version={procedure.version_id}
          online={online}
          notify={notify}
          onClose={() => setOpened(false)}
        />
      ) : null}
      {picking ? (
        <PickProcedure
          view={view}
          current={procedureId}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false);
            onProcedure(id);
          }}
        />
      ) : null}
    </section>
  );
}

function PickProcedure({
  view,
  current,
  onClose,
  onPick,
}: {
  view: PmDraftView;
  current: string | null;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const [chosen, setChosen] = useState(current);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (chosen) onPick(chosen);
  };
  return (
    <Modal
      width={520}
      className="meter-dialog"
      title={t("web.pm-drafts.pickTitle")}
      intro={t("web.pm-drafts.pickIntro")}
      busy={false}
      onClose={onClose}
      onSubmit={submit}
      body={
        <RadioGroup
          aria-label={t("web.pm-drafts.pickTitle")}
          name="pmd-procedure"
          value={chosen}
          onChange={setChosen}
          optionsClassName="pmd-documents"
        >
          {view.procedures.map((p) => (
            <RadioChoice
              key={p.document_id}
              value={p.document_id}
              className={`pmd-document${chosen === p.document_id ? " is-picked" : ""}`}
            >
              {({ isSelected }) => (
                <>
                  <RadioDot selected={isSelected} />
                  <span>
                    <span className="pmd-document-title">{p.title}</span>
                    <span className="pmd-document-place">
                      {t("web.pm-drafts.pickPlace", {
                        asset: p.asset_name,
                        number: p.number,
                      })}
                    </span>
                  </span>
                </>
              )}
            </RadioChoice>
          ))}
        </RadioGroup>
      }
      note=""
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--ghost meter-dialog-cancel"
            onClick={onClose}
          >
            {pmDraftReviewCopy.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={!chosen || chosen === current}
          >
            {t("web.pm-drafts.pickUse")}
          </button>
        </>
      }
    />
  );
}
