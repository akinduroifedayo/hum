import {
  documentTextProblem,
  MAX_DOCUMENT_TITLE,
  titleFromFileName,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import type { DocumentsFailure } from "../documents-api.ts";
import { words } from "../documents-copy.ts";
import {
  isTooLarge,
  type PreparedFile,
  percentOf,
  prepareFile,
  showsSend,
  type UploadPorts,
  uploadFile,
} from "../documents-model.ts";
import { Icon } from "../shell/Icon.tsx";

type Phase =
  | { kind: "idle" }
  | { kind: "sending"; percent: number }
  | { kind: "failed"; message: string };

/**
 * Add technical document (149-66), Add work instruction (#173, with its
 * Safety procedure mark) or upload a new version: pick a file, see the
 * site's cap, and upload with progress. A failed upload keeps the file and
 * title and sends only what is missing on Try again.
 */
export function AddDocument({
  ports,
  maxBytes,
  version,
  instruction = false,
  online,
  onClose,
}: {
  ports: (title: string, safety: boolean) => UploadPorts<DocumentsFailure>;
  maxBytes: number;
  /** Offline the upload is hidden, never greyed, and what was picked stays. */
  online: boolean;
  /** A work order's instruction: its own heading and the Safety procedure mark. */
  instruction?: boolean;
  /** A new version of this document: no title field. */
  version?: { title: string };
  /** The title added, or null when cancelled. */
  onClose: (title: string | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const fieldId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState(version?.title ?? "");
  const [titleEdited, setTitleEdited] = useState(false);
  const [titleProblem, setTitleProblem] = useState<string | null>(null);
  const [safety, setSafety] = useState(false);
  const [cap, setCap] = useState(maxBytes);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const prepared = useRef<{
    file: File;
    title: string;
    safety: boolean;
    value: PreparedFile;
  } | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    const returnTo =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => returnTo?.focus();
  }, []);

  const sending = phase.kind === "sending";
  const tooLarge = file !== null && isTooLarge(file.size, cap);

  const pick = (picked: File | null) => {
    if (!picked) return;
    setFile(picked);
    setPhase({ kind: "idle" });
    if (!version && (!titleEdited || title.trim() === "")) {
      setTitle(titleFromFileName(picked.name));
      setTitleEdited(false);
    }
  };

  const submit = async () => {
    if (!file || tooLarge || sending) return;
    const problem = version
      ? null
      : documentTextProblem(title, MAX_DOCUMENT_TITLE);
    if (problem) return setTitleProblem(words.problems[problem]("title"));
    setPhase({ kind: "sending", percent: 0 });
    const uploadTitle = title.trim();
    if (
      prepared.current?.file !== file ||
      prepared.current.title !== uploadTitle ||
      prepared.current.safety !== safety
    ) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        prepared.current = {
          file,
          title: uploadTitle,
          safety,
          value: await prepareFile(
            { name: file.name, type: file.type, size: file.size, bytes },
            crypto.randomUUID(),
          ),
        };
      } catch {
        return setPhase({ kind: "failed", message: words.uploadFailed });
      }
    }
    const result = await uploadFile(
      prepared.current.value,
      ports(uploadTitle, safety),
      (sent) =>
        setPhase({ kind: "sending", percent: percentOf(sent, file.size) }),
    );
    if (result.ok) return onClose(version ? version.title : uploadTitle);
    const { error } = result.error;
    if (error === "file_too_large") {
      const live = result.error.max_file_bytes;
      if (typeof live === "number") setCap(live);
      return setPhase({ kind: "idle" });
    }
    if (error === "invalid" && "field" in result.error) {
      setTitleProblem(words.problems[result.error.problem]("title"));
      return setPhase({ kind: "idle" });
    }
    // The failed line shows only once the connection is back, so a dropped
    // connection reads as a stopped upload, never as the offline line.
    setPhase({ kind: "failed", message: words.uploadFailed });
  };

  return (
    <dialog
      ref={ref}
      className="doc-dialog doc-add-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!sending) onClose(null);
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (online) void submit();
        }}
      >
        <h2 id={titleId} className="hum-type-title-section">
          {version
            ? words.uploadNewVersion
            : instruction
              ? words.addInstruction
              : words.add}
        </h2>
        {version ? <p className="doc-muted">{version.title}</p> : null}
        <div className="doc-file">
          <span className="doc-icon">
            <Icon id="doc" size={18} />
          </span>
          <span className="doc-text">
            <span className="doc-title">{file?.name ?? words.chooseFile}</span>
            <span className="doc-meta hum-type-telemetry">
              {words.siteLimit(cap)}
            </span>
          </span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending}
            onClick={() => inputRef.current?.click()}
          >
            {file ? words.changeFile : words.chooseFile}
          </button>
          <input
            ref={inputRef}
            type="file"
            className="doc-file-input"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              pick(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </div>
        {tooLarge ? (
          <p className="hum-field-error" role="alert">
            {words.tooLarge(cap)}
          </p>
        ) : null}
        {version ? null : (
          <>
            <label htmlFor={fieldId} className="hum-label">
              {words.titleLabel}
            </label>
            <input
              id={fieldId}
              className="hum-input"
              value={title}
              disabled={sending}
              aria-invalid={titleProblem !== null}
              aria-describedby={titleProblem ? `${fieldId}-error` : undefined}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleEdited(true);
                setTitleProblem(null);
              }}
            />
            {titleProblem ? (
              <p id={`${fieldId}-error`} className="hum-field-error">
                {titleProblem}
              </p>
            ) : null}
            {instruction ? (
              <>
                <label className="wo-check">
                  <input
                    type="checkbox"
                    checked={safety}
                    disabled={sending}
                    aria-describedby={`${fieldId}-safety`}
                    onChange={(e) => setSafety(e.target.checked)}
                  />
                  {words.safetyProcedure}
                </label>
                <p id={`${fieldId}-safety`} className="doc-muted">
                  {words.safetyHelp}
                </p>
              </>
            ) : null}
          </>
        )}
        {phase.kind === "sending" ? (
          <div className="doc-progress">
            <progress max={100} value={phase.percent} />
            <span className="hum-type-telemetry" role="status">
              {words.uploading(phase.percent)}
            </span>
          </div>
        ) : null}
        {phase.kind === "failed" && online ? (
          <p className="hum-field-error" role="alert">
            {phase.message}
          </p>
        ) : null}
        {showsSend(online, sending) ? null : (
          <p className="doc-muted doc-offline" role="status">
            <Icon id="wifi-off" size={16} />
            {words.noConnection}
          </p>
        )}
        <div className="doc-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending}
            onClick={() => onClose(null)}
          >
            {words.cancel}
          </button>
          {showsSend(online, sending) ? (
            <button
              type="submit"
              className="hum-btn"
              disabled={!file || tooLarge || sending}
            >
              {phase.kind === "failed" ? words.tryAgain : words.upload}
            </button>
          ) : null}
        </div>
      </form>
    </dialog>
  );
}
