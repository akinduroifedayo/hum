import { t } from "@hum/i18n/web";
import {
  type AssetDocuments,
  type PmDraft,
  pmDraftNoneText,
  pmDraftReading,
  pmDraftReviewCopy,
} from "@hum/session";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Badge } from "@/badge.tsx";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import { SkeletonLines, TryAgain } from "../../shell/States.tsx";
import type { Pms } from "../usePms.ts";
import {
  type PmDraftPanel,
  type PmDraftPick,
  pickDocument,
  pickSource,
  pickWords,
  pmDraftDocumentRows,
  wordsTooLong,
} from "./pm-drafts-model.ts";
import { useWidth } from "./use-width.ts";

type Documents =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; value: AssetDocuments };

/** The asset's documents, read again when the form's asset changes. */
function useAssetDocuments(pms: Pms, assetId: string) {
  const [documents, setDocuments] = useState<Documents>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const api = pms.documentsApi;
  const { online, onSignedOut } = pms;
  useEffect(() => {
    void attempt;
    if (!api || !assetId || !online) return;
    let live = true;
    setDocuments({ kind: "loading" });
    void api.forAsset(assetId).then((result) => {
      if (!live) return;
      if (result.ok) setDocuments({ kind: "ready", value: result.value });
      else if (
        result.error.error === "server_error" &&
        result.error.status === 401
      )
        onSignedOut();
      else setDocuments({ kind: "failed" });
    });
    return () => {
      live = false;
    };
  }, [api, assetId, online, onSignedOut, attempt]);
  return { documents, retry: () => setAttempt((n) => n + 1) };
}

/**
 * `Draft with Hum` beside New PM: one source, then drafting, then why
 * nothing came. Below `1280px` it is a right sheet over the form, and below
 * `768px` a full page with its own back link.
 */
export function PmDraftPanelView({
  pms,
  form,
  panel,
  read,
  siteName,
  onPick,
  onCreate,
  onStop,
  onClose,
}: {
  pms: Pms;
  form: PmDraft;
  panel: Exclude<PmDraftPanel, { kind: "closed" } | { kind: "review" }>;
  read: ReadonlyMap<string, number>;
  siteName: string;
  onPick: (pick: PmDraftPick) => void;
  onCreate: (
    pick: PmDraftPick,
    title: string | null,
    pages: number | null,
  ) => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const copy = pmDraftReviewCopy;
  const width = useWidth();
  const title = useRef<HTMLHeadingElement>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  const { documents, retry } = useAssetDocuments(pms, form.asset_id);
  const rows =
    documents.kind === "ready"
      ? pmDraftDocumentRows(documents.value, read)
      : [];
  const { pick } = panel;
  const tooLong = wordsTooLong(pick);
  const ready = pickSource(pick) !== null && pms.online;

  useEffect(() => {
    title.current?.focus({ preventScroll: width === "wide" });
  }, [width]);

  useEffect(() => {
    if (width === "wide") return;
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && panel.kind !== "drafting") onClose();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [width, panel.kind, onClose]);

  function create(from: PmDraftPick) {
    if (pickSource(from) === null || !pms.online) return;
    const row = rows.find((r) => r.id === from.document);
    onCreate(from, row ? row.title : null, row ? row.pages : null);
  }

  // The panel sits inside New PM's form: Enter in a radio would save the PM.
  const keepEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement)
      event.preventDefault();
  };

  const documentGroup = !form.asset_id ? (
    <p className="pmd-quiet">{copy.pickAsset}</p>
  ) : !pms.online ? null : documents.kind === "loading" ? (
    <SkeletonLines rows={2} label={t("web.pm-drafts.documentsLoading")} />
  ) : documents.kind === "failed" ? (
    <div className="pmd-quiet-row">
      <p className="pmd-quiet">{t("web.pm-drafts.documentsFailed")}</p>
      <TryAgain onClick={retry} />
    </div>
  ) : rows.length === 0 ? (
    <p className="pmd-quiet">{copy.noDocuments}</p>
  ) : (
    <RadioGroup
      aria-labelledby="pmd-from-document"
      name="pmd-document"
      value={pick.document}
      onChange={(id) => onPick(pickDocument(id))}
      optionsClassName="pmd-documents"
    >
      {rows.map((row) => (
        <RadioChoice
          key={row.id}
          value={row.id}
          className={`pmd-document${pick.document === row.id ? " is-picked" : ""}`}
        >
          {({ isSelected }) => (
            <>
              <RadioDot selected={isSelected} />
              <span>
                <span className="pmd-document-title">{row.title}</span>
                <span className="pmd-document-place">{row.place}</span>
              </span>
            </>
          )}
        </RadioChoice>
      ))}
    </RadioGroup>
  );

  const body =
    panel.kind === "drafting" ? (
      <div className="pmd-panel-state">
        <div className="pmd-drafting">
          <span className="plate-chip">{copy.aiChip}</span>
          <div role="status">
            <p className="pmd-strong">{copy.drafting}</p>
            <p className="pmd-muted">
              {panel.title === null
                ? t("web.pm-drafts.readingWords")
                : pmDraftReading(panel.title, panel.pages)}
            </p>
          </div>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onStop}
          >
            {copy.stopDrafting}
          </button>
        </div>
        <div className="pmd-still" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    ) : panel.kind === "failed" ? (
      <div className="pmd-panel-state" role="alert">
        <Badge color="redline">{copy.failedChip}</Badge>
        <p className="pmd-strong">{copy.failedTitle}</p>
        <p className="pmd-muted">{panel.text ?? copy.failedBody}</p>
        <div className="pmd-panel-actions is-start">
          <TryAgain
            onClick={() => create(panel.pick)}
            disabled={!pms.online}
            label={copy.tryAgain}
          />
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
          >
            {copy.dismiss}
          </button>
        </div>
      </div>
    ) : panel.kind === "none" ? (
      <NoneState
        text={pmDraftNoneText(panel.reason, siteName)}
        onWords={() => {
          onPick({ document: null, words: panel.pick.words });
          requestAnimationFrame(() => words.current?.focus());
        }}
        onClose={onClose}
      />
    ) : (
      <>
        {!pms.online ? (
          <div className="pmd-offline" role="status">
            <Badge color="neutral" icon="wifi-off">
              {copy.offlineTitle}
            </Badge>
            <p>{copy.offlineBody}</p>
          </div>
        ) : null}
        <section
          className="pmd-panel-group"
          aria-labelledby="pmd-from-document"
        >
          <h3 id="pmd-from-document" className="pmd-group-title">
            {copy.fromDocument}
          </h3>
          {documentGroup}
        </section>
        <section className="pmd-panel-group">
          <h3 className="pmd-group-title">
            <label htmlFor="pmd-words">{copy.fromWords}</label>
          </h3>
          <textarea
            id="pmd-words"
            ref={words}
            className={`hum-input pmd-words${tooLong ? " is-invalid" : ""}`}
            rows={3}
            placeholder={copy.wordsPlaceholder}
            value={pick.words}
            aria-invalid={tooLong || undefined}
            aria-describedby={tooLong ? "pmd-words-error" : undefined}
            onChange={(e) => onPick(pickWords(pick, e.target.value))}
          />
          {tooLong ? (
            <p id="pmd-words-error" className="at-error">
              {t("web.pm-drafts.wordsTooLong")}
            </p>
          ) : null}
        </section>
        <div className="pmd-panel-foot">
          <p className="pmd-muted">{copy.entryFoot}</p>
          <div className="pmd-panel-actions">
            <button
              type="button"
              className="hum-btn pm-ghost"
              onClick={onClose}
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary pmd-create"
              disabled={!ready}
              onClick={() => create(pick)}
            >
              <span className="plate-chip" aria-hidden="true">
                {copy.aiChip}
              </span>
              {copy.createDraft}
            </button>
          </div>
        </div>
      </>
    );

  const inner = (
    <>
      {width === "narrow" ? (
        <button
          type="button"
          className="pmd-back"
          onClick={onClose}
          disabled={panel.kind === "drafting"}
        >
          <span aria-hidden="true">‹</span> {copy.backToForm}
        </button>
      ) : null}
      <header className="pmd-panel-head">
        <h2
          id="pmd-panel-title"
          ref={title}
          tabIndex={-1}
          className="hum-type-title-section"
        >
          {copy.draftWithHum}
        </h2>
        <p className="pmd-muted">{copy.entryHead}</p>
      </header>
      {body}
    </>
  );

  // Beside the form it is a region; over it, below 1280px, a dialog.
  return width === "wide" ? (
    <section
      id="pmd-panel"
      className="pm-card pmd-panel is-wide"
      aria-labelledby="pmd-panel-title"
      onKeyDown={keepEnter}
    >
      {inner}
    </section>
  ) : (
    <>
      <div
        className="pmd-scrim"
        aria-hidden="true"
        onClick={panel.kind === "drafting" ? undefined : onClose}
      />
      <div
        id="pmd-panel"
        className={`pm-card pmd-panel is-${width}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pmd-panel-title"
        onKeyDown={keepEnter}
      >
        {inner}
      </div>
    </>
  );
}

function NoneState({
  text,
  onWords,
  onClose,
}: {
  text: { title: string; body: string; offerWords: boolean };
  onWords: () => void;
  onClose: () => void;
}) {
  const copy = pmDraftReviewCopy;
  return (
    <div className="pmd-panel-state" role="status">
      <p className="pmd-strong">{text.title}</p>
      <p className="pmd-muted">{text.body}</p>
      <div className="pmd-panel-actions is-start">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onClose}
        >
          {copy.dismiss}
        </button>
        {text.offerWords ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onWords}
          >
            {copy.draftFromWords}
          </button>
        ) : null}
      </div>
    </div>
  );
}
