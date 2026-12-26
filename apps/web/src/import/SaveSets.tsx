import { t } from "@hum/i18n/web";
import type { SaveMatches } from "@hum/session";
import { Checkbox } from "@/checkbox.tsx";
import { Select } from "@/select.tsx";
import type { SaveOffer } from "../import-model.ts";

/** One tick, with a name for each layout the import can save. */
export function SaveSets({
  offers,
  saves,
  typed,
  save,
  taken,
  busy,
  onSave,
  onName,
}: {
  offers: readonly SaveOffer[];
  /** What each offer would save as it stands. */
  saves: readonly SaveMatches[];
  typed: (offer: SaveOffer) => string | undefined;
  save: boolean;
  taken: string | null;
  busy: boolean;
  onSave: (on: boolean) => void;
  onName: (
    offer: SaveOffer,
    change: { name?: string; update?: boolean },
  ) => void;
}) {
  return (
    <>
      <Checkbox isSelected={save} isDisabled={busy} onChange={onSave}>
        {t("web.import.saveSet")}
      </Checkbox>
      {save
        ? offers.map((offer, at) => {
            const files = offer.sources.join(", ");
            const { name = "", update } = saves[at] ?? {};
            return (
              // biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own box
              <div
                key={files}
                className="import-save"
                role="group"
                aria-label={files}
              >
                {offers.length > 1 ? (
                  <p className="import-file">{files}</p>
                ) : null}
                {offer.saved ? (
                  <Select
                    aria-label={t("web.import.matches")}
                    disabled={busy}
                    value={update ? "update" : "new"}
                    onChange={(event) =>
                      onName(offer, { update: event.target.value === "update" })
                    }
                  >
                    <option value="update">
                      {t("web.import.updateSet", { name: offer.saved.name })}
                    </option>
                    <option value="new">{t("web.import.newSet")}</option>
                  </Select>
                ) : null}
                {update ? null : (
                  <label>
                    {t("web.import.setName")}
                    <input
                      className="hum-input"
                      required
                      maxLength={200}
                      readOnly={busy}
                      value={typed(offer) ?? name}
                      onChange={(event) =>
                        onName(offer, { name: event.target.value })
                      }
                    />
                  </label>
                )}
                {taken === name ? (
                  <p role="alert">{t("web.import.nameTaken")}</p>
                ) : null}
              </div>
            );
          })
        : null}
    </>
  );
}
