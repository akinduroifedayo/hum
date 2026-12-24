import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useModalDialog } from "../modal-dialog.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import { weekCopy as words } from "../week-copy.ts";
import type { LockPreview } from "../week-model.ts";

type Sending = "idle" | "sending" | "failed";

/** A 440px modal on web; full width under 768px or at 200% zoom. */
export function WeekDialog({
  labelledBy,
  busy,
  onClose,
  children,
}: {
  labelledBy: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
  return (
    <dialog
      ref={ref}
      className="wk-dialog"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

function PreviewRow({ icon, children }: { icon: IconId; children: ReactNode }) {
  return (
    <li className="wk-preview-row">
      <span className="wk-icon-lane">
        <Icon id={icon} size={20} />
      </span>
      <span>{children}</span>
    </li>
  );
}

/** L1: previews the site, week and counts; locking keeps a new baseline. */
export function LockWeekDialog({
  preview,
  siteName,
  zoneName,
  onLock,
  onClose,
}: {
  preview: LockPreview;
  siteName: string;
  zoneName: string;
  onLock: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [sending, setSending] = useState<Sending>("idle");
  const empty = preview.baselineCount === 0;
  const lock = async () => {
    setSending("sending");
    if (await onLock()) onClose();
    else setSending("failed");
  };
  return (
    <WeekDialog
      labelledBy="wk-lock-title"
      busy={sending === "sending"}
      onClose={onClose}
    >
      <h2 id="wk-lock-title" className="hum-type-title-section wk-dialog-title">
        {words.lockTitle(preview.weekNumber)}
      </h2>
      <ul className="wk-preview">
        <PreviewRow icon="site">{siteName}</PreviewRow>
        <PreviewRow icon="planner-week">
          {words.weekSpan(preview.span, zoneName)}
        </PreviewRow>
        <PreviewRow icon="work-order">
          {words.inBaseline(preview.baselineCount)}
        </PreviewRow>
        <PreviewRow icon="crew">
          {words.crewsHours(preview.crewCount, preview.hours)}
        </PreviewRow>
        <PreviewRow icon="history">
          {words.leftInBacklogCount(preview.backlogCount)}
        </PreviewRow>
      </ul>
      <p className="wk-dialog-body">{words.lockBody}</p>
      <p className="wk-dialog-note">
        {empty ? words.emptyBaselineNote : words.lockNote}
      </p>
      {sending === "failed" ? (
        <p className="wk-inline-error" role="alert">
          {words.lockFailed}
        </p>
      ) : null}
      <div className="wk-dialog-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={sending === "sending"}
          onClick={onClose}
        >
          {words.cancel}
        </button>
        <button
          type="button"
          className="hum-btn"
          aria-busy={sending === "sending" || undefined}
          disabled={sending === "sending"}
          onClick={lock}
        >
          {sending === "sending"
            ? words.locking
            : sending === "failed"
              ? words.tryAgain
              : words.lockAction}
        </button>
      </div>
    </WeekDialog>
  );
}

/** L4: unlocking needs a reason; the baseline and its history stay. */
export function UnlockWeekDialog({
  weekNumber,
  lockedAt,
  onUnlock,
  onClose,
}: {
  weekNumber: number;
  lockedAt: string;
  onUnlock: (reason: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [sending, setSending] = useState<Sending>("idle");
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (reason.trim() === "") {
      flushSync(() => setMissing(true));
      focusFirstWrong(event.currentTarget as HTMLFormElement);
      return;
    }
    setSending("sending");
    if (await onUnlock(reason.trim())) onClose();
    else setSending("failed");
  };
  return (
    <WeekDialog
      labelledBy="wk-unlock-title"
      busy={sending === "sending"}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <h2
          id="wk-unlock-title"
          className="hum-type-title-section wk-dialog-title"
        >
          {words.unlockTitle(weekNumber)}
        </h2>
        <p className="wk-dialog-body">{words.unlockBody(lockedAt)}</p>
        <label className="hum-field wk-reason">
          <span className="hum-label">{words.reasonLabel}</span>
          <textarea
            className="hum-input wk-textarea"
            value={reason}
            readOnly={sending === "sending"}
            maxLength={500}
            aria-invalid={missing}
            aria-describedby={missing ? "wk-unlock-missing" : undefined}
            onChange={(e) => {
              setReason(e.target.value);
              if (e.target.value.trim() !== "") setMissing(false);
            }}
          />
          {missing ? (
            <span
              id="wk-unlock-missing"
              className="hum-field-error"
              role="alert"
            >
              {words.unlockReasonMissing}
            </span>
          ) : null}
        </label>
        {sending === "failed" ? (
          <p className="wk-inline-error" role="alert">
            {words.unlockFailed}
          </p>
        ) : null}
        <div className="wk-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending === "sending"}
            onClick={onClose}
          >
            {words.keepLocked}
          </button>
          <button
            type="submit"
            className="hum-btn"
            aria-busy={sending === "sending" || undefined}
            disabled={sending === "sending"}
          >
            {sending === "sending"
              ? words.unlocking
              : sending === "failed"
                ? words.tryAgain
                : words.unlockAction}
          </button>
        </div>
      </form>
    </WeekDialog>
  );
}
