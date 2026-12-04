import {
  CODE_MESSAGES,
  codeProblem,
  type LabelRecord,
  MAX_CODE_LENGTH,
  normaliseCode,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import type { Failure, Result } from "../api-call.ts";
import { labelsCopy as words } from "../labels-copy.ts";

type CodeFailure = Failure<{ error: string; field?: string; problem?: string }>;

export function CodeDialog({
  record,
  online,
  save,
  onSaved,
  onClose,
}: {
  record: LabelRecord & { code: string };
  online: boolean;
  save: (code: string) => Promise<Result<unknown, CodeFailure>>;
  onSaved: (code: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fieldId = useId();
  const [code, setCode] = useState(record.code);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    const returnTo =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => returnTo?.focus();
  }, []);

  const submit = async () => {
    const next = normaliseCode(code);
    const local = codeProblem(record.kind, next);
    if (local) return setProblem(CODE_MESSAGES[local]);
    if (next === record.code) return onClose();
    setSaving(true);
    const result = await save(next);
    setSaving(false);
    if (result.ok) return onSaved(next);
    const { error } = result.error;
    if (error === "code_taken") return setProblem(CODE_MESSAGES.code_taken);
    if (error === "no_connection") return setProblem(words.codeOffline);
    if (error === "invalid" && "problem" in result.error) {
      const p = result.error.problem;
      if (
        p === "blank" ||
        p === "too_long" ||
        p === "characters" ||
        p === "reserved"
      )
        return setProblem(CODE_MESSAGES[p]);
    }
    setProblem(words.problems.failed());
  };

  return (
    <dialog
      ref={ref}
      className="lbl-code"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 id={titleId} className="hum-type-title-section">
          {words.editCode}
        </h2>
        <p className="lbl-muted">{record.name}</p>
        <label htmlFor={fieldId} className="hum-label">
          {words.codeLabel}
        </label>
        <input
          id={fieldId}
          className="hum-input loc-code"
          value={code}
          maxLength={MAX_CODE_LENGTH + 4}
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={problem !== null}
          aria-describedby={`${fieldId}-help`}
          onChange={(e) => {
            setCode(e.target.value);
            setProblem(null);
          }}
        />
        <p
          id={`${fieldId}-help`}
          className={problem ? "hum-field-error" : "lbl-muted"}
        >
          {problem ?? (online ? words.codeHelp : words.codeOffline)}
        </p>
        <p className="lbl-muted">{words.permanentLink}</p>
        <div className="lbl-code-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={saving}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={saving || !online}
          >
            {words.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
