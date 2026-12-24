import {
  CODE_MESSAGES,
  codeProblem,
  type LabelRecord,
  MAX_CODE_LENGTH,
  normaliseCode,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import type { Failure, Result } from "../api-call.ts";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { labelsCopy as words } from "../labels-copy.ts";
import { useFieldCheck } from "../shell/useFieldCheck.ts";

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
  const [code, setCode] = useState(record.code);
  /** What the save answered about this code; typing lets it go. */
  const [refused, setRefused] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const next = normaliseCode(code);
  const local = codeProblem(record.kind, next);
  const check = useFieldCheck({
    code: local ? CODE_MESSAGES[local] : undefined,
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    check.askAll();
    if (local) return;
    if (next === record.code) return onClose();
    setSaving(true);
    const result = await save(next);
    setSaving(false);
    if (result.ok) return onSaved(next);
    const { error } = result.error;
    if (error === "code_taken") return setRefused(CODE_MESSAGES.code_taken);
    if (error === "no_connection") return setRefused(words.codeOffline);
    if (error === "invalid" && "problem" in result.error) {
      const p = result.error.problem;
      if (
        p === "blank" ||
        p === "too_long" ||
        p === "characters" ||
        p === "reserved"
      )
        return setRefused(CODE_MESSAGES[p]);
    }
    setRefused(words.problems.failed());
  };

  return (
    <Modal
      width={480}
      title={words.editCode}
      intro={record.name}
      busy={saving}
      onClose={onClose}
      onSubmit={submit}
      body={
        <Row
          label={words.codeLabel}
          help={online ? words.codeHelp : words.codeOffline}
          error={check.problems.code ?? refused}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input loc-code"
              value={code}
              maxLength={MAX_CODE_LENGTH + 4}
              autoCapitalize="characters"
              spellCheck={false}
              readOnly={saving}
              onChange={(e) => {
                setCode(e.target.value);
                setRefused(null);
              }}
              onBlur={(e) => check.leave("code", e, code)}
            />
          )}
        </Row>
      }
      note={words.permanentLink}
      actions={
        <>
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
            aria-busy={saving || undefined}
          >
            {words.save}
          </button>
        </>
      }
    />
  );
}
