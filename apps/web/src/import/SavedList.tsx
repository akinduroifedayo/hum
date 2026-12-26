import { t } from "@hum/i18n/web";
import type { SavedMatches } from "@hum/session";
import { useState } from "react";

export function SavedList({
  sets,
  when,
  edit,
}: {
  sets: SavedMatches[];
  when: (iso: string) => string;
  edit: (id: string, name: string | null) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<{
    id: string;
    name: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sets.length) return null;
  return (
    <section className="form-panel">
      <h2>
        {t("web.import.matches")}, {sets.length}
      </h2>
      <ul className="import-past">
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
                onSubmit={async (event) => {
                  event.preventDefault();
                  setBusy(true);
                  const problem = await edit(set.id, draft.name);
                  setBusy(false);
                  setError(problem);
                  if (!problem) setDraft(null);
                }}
              >
                {draft.name === null ? (
                  <p>{t("web.import.deleteNote")}</p>
                ) : (
                  <input
                    className="hum-input"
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
                  <p role="alert">
                    {t(
                      error === "matches_taken"
                        ? "web.import.nameTaken"
                        : "web.import.checkFailed",
                    )}
                  </p>
                ) : null}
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
                    disabled={busy || draft.name?.trim() === ""}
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
                {[set.name, null].map((name) => (
                  <button
                    type="button"
                    key={String(name === null)}
                    className="ai-text-button"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setDraft({ id: set.id, name });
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
