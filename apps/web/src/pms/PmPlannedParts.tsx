import { t } from "@hum/i18n/web";
import {
  pmPartChoiceCopy as copy,
  editPmPart,
  MAX_PARTS,
  type PmCarriesRefusal,
  type PmPartDraft,
  pmPartLine,
  removePmPart,
} from "@hum/session";
import { useState } from "react";
import { pmPartProblemText } from "../pm-contents-model.ts";
import { PmPartChoice } from "./PmPartChoice.tsx";
import type { Pms } from "./usePms.ts";

export function PmPlannedParts({
  pms,
  parts,
  problem,
  onChange,
}: {
  pms: Pms;
  parts: PmPartDraft[];
  problem: PmCarriesRefusal | null;
  onChange: (parts: PmPartDraft[]) => void;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const addId = "pm-add-planned-part";
  const finish = (id: string) => {
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  };

  return (
    <div className="pm-parts">
      {parts.length === 0 && editing !== "new" ? (
        <p className="pm-carry-empty">{t("web.pm-contents.noParts")}</p>
      ) : null}
      {parts.length > 0 ? (
        <ol className="pm-part-list">
          {parts.map((part, index) => {
            const id = `pm-part-${index}-name`;
            return (
              <li key={index} className="pm-part">
                <p>
                  {part.part_code ?? copy.original} ·{pmPartLine(part)}
                </p>
                {problem?.index === index ? (
                  <p className="hum-field-error" role="alert">
                    {problem.problem === "part_not_found"
                      ? copy.stale
                      : pmPartProblemText(problem.problem)}
                  </p>
                ) : null}
                {editing === index ? (
                  <PmPartChoice
                    pms={pms}
                    initial={
                      part.part_id && part.part_code && part.stock_unit
                        ? {
                            part_id: part.part_id,
                            part_code: part.part_code,
                            name: part.name,
                            stock_unit: part.stock_unit,
                          }
                        : null
                    }
                    quantity={part.quantity}
                    onCancel={() => finish(id)}
                    onConfirm={(value) => {
                      onChange(
                        editPmPart(parts, index, {
                          ...value,
                          quantity: String(value.quantity),
                        }),
                      );
                      finish(id);
                    }}
                  />
                ) : (
                  <div className="pm-item-actions">
                    <button
                      type="button"
                      id={id}
                      className="hum-btn hum-btn--secondary"
                      disabled={!pms.online || editing !== null}
                      onClick={() => setEditing(index)}
                    >
                      {part.part_id ? copy.change : copy.link}
                    </button>
                    <button
                      type="button"
                      className="hum-btn pm-ghost"
                      disabled={editing !== null}
                      onClick={() => {
                        onChange(removePmPart(parts, index));
                        finish(addId);
                      }}
                    >
                      {t("web.pm-contents.removePart", { n: index + 1 })}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}
      {problem && problem.index === undefined ? (
        <p className="hum-field-error" role="alert">
          {pmPartProblemText(problem.problem)}
        </p>
      ) : null}
      {editing === "new" ? (
        <PmPartChoice
          pms={pms}
          initial={null}
          quantity=""
          onCancel={() => finish(addId)}
          onConfirm={(value) => {
            onChange([
              ...parts,
              { ...value, quantity: String(value.quantity) },
            ]);
            finish(`pm-part-${parts.length}-name`);
          }}
        />
      ) : (
        <button
          id={addId}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={
            !pms.online || editing !== null || parts.length >= MAX_PARTS
          }
          onClick={() => setEditing("new")}
        >
          {copy.choose}
        </button>
      )}
      {!pms.online ? <p role="status">{copy.offline}</p> : null}
    </div>
  );
}
