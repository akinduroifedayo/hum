import { t } from "@hum/i18n/web";
import { useId, useRef, useState } from "react";
import { useModalDialog } from "../../modal-dialog.ts";
import {
  contentProblemText,
  previewProblemText,
  saveProblemText,
} from "./builder-words.ts";
import type { ReportAuthorState } from "./report-author.ts";
import type { OpenReportAuthor } from "./useReportAuthor.ts";

/** Where the person's changes are now, in a few words. */
export function saveStatusText({
  published,
  problem,
  saving,
  publishing,
  saved,
  changed,
  incomplete,
}: Pick<
  ReportAuthorState,
  | "published"
  | "problem"
  | "saving"
  | "publishing"
  | "saved"
  | "changed"
  | "incomplete"
>): string {
  if (publishing) return t("web.report-builder.status.publishing");
  if (problem || (incomplete && !saved))
    return t("web.report-builder.status.unsaved");
  if (saving || !saved) return t("web.report-builder.status.saving");
  if (changed || !published) return t("web.report-builder.status.draft");
  return t("web.report-builder.status.published");
}

/** A failed or conflicting save, and the ways out of it. */
export function SaveNotice({ author, now }: OpenReportAuthor) {
  const [settling, setSettling] = useState(false);
  const { problem, incomplete, draft } = now;
  if (!problem)
    return incomplete && draft.edits.past.length > 0 ? (
      <p className="rb-notice" role="status">
        {contentProblemText(incomplete)}
      </p>
    ) : null;
  const conflict = problem === "changed" || problem === "published_since";
  const settle = (keep: "mine" | "theirs") => {
    setSettling(true);
    void author.settle(keep).finally(() => setSettling(false));
  };
  return (
    <div className="rb-notice is-problem" role="alert">
      <p>
        {saveProblemText(problem)}
        {conflict && now.conflict_moved
          ? ` ${t("web.report-builder.conflict.moved")}`
          : ""}
      </p>
      {conflict ? (
        <div className="rb-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={settling}
            onClick={() => settle("mine")}
          >
            {t("web.report-builder.conflict.mine")}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={settling}
            onClick={() => settle("theirs")}
          >
            {t(`web.report-builder.conflict.theirs.${problem}`)}
          </button>
        </div>
      ) : problem === "no_connection" || problem === "server_error" ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => author.retry()}
        >
          {t("web.report-builder.tryAgain")}
        </button>
      ) : null}
    </div>
  );
}

/** The preview's progress, or why there isn't a new one. */
export function PreviewNotice({ author, now }: OpenReportAuthor) {
  const { running, progress, outdated, problem } = now.preview;
  if (running)
    return (
      <div className="rb-notice">
        <p role="status">{t("web.report-builder.preview.running")}</p>
        {progress && progress.total > 1 ? (
          <progress
            max={progress.total}
            value={progress.done}
            aria-label={t("web.report-builder.preview.progress", {
              done: progress.done,
              total: progress.total,
            })}
          />
        ) : null}
        <button
          type="button"
          className="rb-text-btn"
          onClick={() => author.cancelPreview()}
        >
          {t("web.report-builder.preview.cancel")}
        </button>
      </div>
    );
  if (!problem) return null;
  if (problem === "unsaved" && now.problem) return null;
  return (
    <div className="rb-notice" role="status">
      <p>
        {previewProblemText(problem)}
        {outdated ? ` ${t("web.report-builder.preview.outdated")}` : ""}
      </p>
      <button
        type="button"
        className="rb-text-btn"
        onClick={() => author.preview(true)}
      >
        {t("web.report-builder.tryAgain")}
      </button>
    </div>
  );
}

/**
 * What would go: this person's unpublished `changes`, a `report` nobody has
 * published, or, on `leave`, only what Hum couldn't save.
 */
export type DiscardOf = "changes" | "report" | "leave";

/** Asks before work goes for good. */
export function DiscardDialog({
  about,
  onKeep,
  onDiscard,
}: {
  about: DiscardOf;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const openNow = useModalDialog(ref);
  const id = useId();
  return (
    <dialog
      ref={ref}
      className="rb-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onCancel={(event) => {
        event.preventDefault();
        onKeep();
      }}
    >
      <h2 ref={openNow} id={`${id}-title`} className="hum-type-title-section">
        {t(`web.report-builder.discard.title.${about}`)}
      </h2>
      <p id={`${id}-body`}>{t(`web.report-builder.discard.body.${about}`)}</p>
      <div className="rb-actions is-end">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onKeep}
        >
          {t("web.report-builder.discard.keep")}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          onClick={onDiscard}
        >
          {about === "leave"
            ? t("web.report-builder.discard.leave")
            : t("web.report-builder.discard.confirm")}
        </button>
      </div>
    </dialog>
  );
}
