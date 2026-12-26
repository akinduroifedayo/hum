import { t } from "@hum/i18n/web";
import type { SaveMatches } from "@hum/session";
import { useEffect, useRef } from "react";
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
  changed,
  busy,
  onSave,
  onName,
}: {
  offers: readonly SaveOffer[];
  saves: readonly SaveMatches[];
  typed: (offer: SaveOffer) => string | undefined;
  save: boolean;
  taken: string | null;
  /** Why Hum didn't update the set an offer came from. */
  changed: (offer: SaveOffer) => string | undefined;
  busy: boolean;
  onSave: (on: boolean) => void;
  onName: (
    offer: SaveOffer,
    change: { name?: string; update?: boolean },
  ) => void;
}) {
  const refused = useRef<HTMLInputElement>(null);
  // Import is off while a name is refused, so it can't keep the focus.
  useEffect(() => {
    if (taken !== null) refused.current?.focus();
  }, [taken]);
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
              <fieldset key={files} className="import-save">
                <legend
                  className={offers.length > 1 ? "import-file" : "sr-only"}
                >
                  {files}
                </legend>
                {changed(offer) ? (
                  <p className="hum-field-error" role="alert">
                    {changed(offer)}
                  </p>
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
                      ref={taken === name ? refused : undefined}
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
                {!update && taken === name ? (
                  <p className="hum-field-error" role="alert">
                    {t("web.import.nameTaken")}
                  </p>
                ) : null}
              </fieldset>
            );
          })
        : null}
    </>
  );
}
