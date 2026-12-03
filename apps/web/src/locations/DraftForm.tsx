import { type FormEvent, useEffect, useId, useRef } from "react";
import { nameMessage, locationsCopy as words } from "../locations-copy.ts";
import type { DraftProblem } from "../locations-model.ts";
import { Icon } from "../shell/Icon.tsx";

/** The inline add and rename field: Enter saves, Esc cancels. */
export function DraftForm({
  label,
  value,
  problem,
  saving,
  online,
  help,
  keysHelp,
  offlineText,
  submitLabel,
  savingLabel,
  onChange,
  onSubmit,
  onCancel,
}: {
  label: string;
  value: string;
  problem: DraftProblem | null;
  saving: boolean;
  online: boolean;
  help: string;
  keysHelp: string;
  offlineText: string;
  submitLabel: string;
  savingLabel: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const noteId = useId();

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  const offline = !online || problem?.kind === "no_connection";
  const nameProblem = problem?.kind === "name" ? problem.problem : null;

  return (
    <form className="loc-draft" onSubmit={submit} noValidate>
      <div className="loc-draft-line">
        <input
          ref={inputRef}
          className="hum-input loc-draft-input"
          aria-label={label}
          aria-invalid={nameProblem ? true : undefined}
          aria-describedby={noteId}
          value={value}
          readOnly={saving}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
        />
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={saving}
          onClick={onCancel}
        >
          {words.cancel}
        </button>
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!online}
          aria-busy={saving || undefined}
        >
          {saving ? savingLabel : submitLabel}
        </button>
      </div>
      <p id={noteId} className="loc-draft-note" aria-live="polite">
        {nameProblem ? (
          <span className="hum-field-error">{nameMessage(nameProblem)}</span>
        ) : offline ? (
          <>
            <Icon id="wifi-off" size={14} />
            <span>
              <strong>{words.noConnection}</strong> {offlineText}
            </span>
          </>
        ) : problem?.kind === "server_error" ? (
          <span>
            <strong>{words.serverErrorTitle}.</strong> {words.serverErrorBody}
          </span>
        ) : (
          `${help} ${keysHelp}`
        )}
      </p>
    </form>
  );
}
