import { t } from "@hum/i18n/web";
import type { SavedMatches } from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import type { MatchEdit } from "../import-api.ts";
import { statesCopy } from "../states-copy.ts";

export function SavedList({
  sets,
  when,
  online,
  edit,
}: {
  sets: SavedMatches[];
  when: (iso: string) => string;
  online: boolean;
  edit: (change: MatchEdit) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<MatchEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Keep the typed name, but close the form until the Admin chooses again.
  const [conflict, setConflict] = useState<MatchEdit | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const button = useId();
  const opener = useRef<string | null>(null);
  const editing = draft && `${button}${draft.id}${draft.name === null}`;
  useEffect(() => {
    if (editing) {
      opener.current = editing;
      form.current?.querySelector<HTMLElement>("input, button")?.focus();
    } else if (opener.current) {
      const back = conflict
        ? title.current
        : (document.getElementById(opener.current) ?? title.current);
      opener.current = null;
      back?.focus();
    }
  }, [editing, conflict]);
  // The pressed button is off while Hum answers, so it can't keep the focus.
  useEffect(() => {
    if (error)
      form.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [error]);
  if (!sets.length && !conflict) return null;
  return (
    <section className="form-panel">
      <h2 ref={title} tabIndex={-1}>
        {t("web.import.matches")}, {sets.length}
      </h2>
      {conflict ? (
        <p className="hum-field-error" role="alert">
          {t("web.import.setFailed")}
        </p>
      ) : null}
      <ul className="import-past import-sets">
        {sets.map((set) => (
          <li key={set.id}>
            <strong>{set.name}</strong>
            <span>
              {set.mappings
                .map(({ kind }) => t(`web.import.kind.${kind}`))
                .join(", ")}{" "}
              · {when(set.updated_at)}
            </span>
            {draft?.id === set.id ? (
              <form
                ref={form}
                onSubmit={async (event) => {
                  event.preventDefault();
                  setBusy(true);
                  setError(null);
                  const problem = await edit(draft);
                  setBusy(false);
                  if (problem === "matches_changed") {
                    setConflict(draft);
                    setDraft(null);
                  } else if (problem) setError(problem);
                  else setDraft(null);
                }}
              >
                {draft.name === null ? (
                  <p>{t("web.import.deleteNote")}</p>
                ) : (
                  <input
                    className="hum-input"
                    readOnly={busy}
                    required
                    maxLength={200}
                    aria-label={t("web.import.setName")}
                    value={draft.name}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                  />
                )}
                {error ? (
                  <p className="hum-field-error" role="alert">
                    {t(
                      error === "matches_taken"
                        ? "web.import.nameTaken"
                        : "web.import.setFailed",
                    )}
                  </p>
                ) : null}
                {online ? null : <p>{statesCopy.noConnection}</p>}
                <div className="import-actions">
                  <button
                    className="hum-btn hum-btn--secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => setDraft(null)}
                  >
                    {t("web.import.notYet")}
                  </button>
                  <button
                    type="submit"
                    className="hum-btn hum-btn--primary"
                    disabled={!online || busy || draft.name?.trim() === ""}
                  >
                    {t(
                      draft.name === null
                        ? "web.import.deleteSet"
                        : "web.import.confirmKind",
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="import-actions">
                {[
                  conflict?.id === set.id
                    ? (conflict.name ?? set.name)
                    : set.name,
                  null,
                ].map((name) => (
                  <button
                    type="button"
                    key={String(name === null)}
                    id={`${button}${set.id}${name === null}`}
                    className="ai-text-button"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setConflict(null);
                      setDraft({
                        id: set.id,
                        version: set.version,
                        name,
                      });
                    }}
                  >
                    {t(
                      name === null
                        ? "web.import.deleteSet"
                        : "web.import.renameSet",
                    )}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
