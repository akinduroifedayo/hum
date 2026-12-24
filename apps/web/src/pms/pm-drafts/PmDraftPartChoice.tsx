import {
  pmPartChoiceCopy as copy,
  type LinkedPlannedPart,
  type PmDraftRow,
  type PmDraftView,
  pmDraftPartChoice,
  pmPartLine,
} from "@hum/session";
import { useState } from "react";
import { PmPartChoice } from "../PmPartChoice.tsx";
import type { Pms } from "../usePms.ts";
import { focusLater, inputId } from "./PmDraftRow.tsx";

export function PmDraftPartChoice({
  row,
  view,
  pms,
  busy,
  may,
  onConfirm,
}: {
  row: PmDraftRow;
  view: PmDraftView;
  pms: Pms;
  busy: boolean;
  may: boolean;
  onConfirm: (value: LinkedPlannedPart) => Promise<boolean>;
}) {
  const part = pmDraftPartChoice(view, row.key);
  const [mode, setMode] = useState<"search" | "confirm" | null>(null);
  const matched = part.linked ?? part.suggestion;
  const id = inputId(row.key);
  const close = () => {
    setMode(null);
    focusLater(id);
  };
  return (
    <div className="pm-item-choice" id={id} tabIndex={-1}>
      {part.original ? (
        <p>
          {copy.original} · {part.original}
        </p>
      ) : null}
      {part.previous ? (
        <p>
          {part.previous.part_code} · {pmPartLine(part.previous)}
        </p>
      ) : null}
      {part.linked ? (
        <p>
          {part.linked.part_code} · {pmPartLine(part.linked)}
        </p>
      ) : part.warning ? (
        <p className="hum-field-error" role="alert">
          {part.warning}
        </p>
      ) : part.suggestion ? (
        <p>
          {copy.suggested} · {part.suggestion.part_code} ·{" "}
          {part.suggestion.name} · {part.suggestion.stock_unit}
        </p>
      ) : (
        <p>{copy.noMatch}</p>
      )}
      {mode && may ? (
        <PmPartChoice
          pms={pms}
          initial={matched}
          quantity={part.quantity}
          searchFirst={mode === "search"}
          busy={busy}
          onCancel={close}
          onConfirm={(value) => {
            void onConfirm(value).then((taken) => {
              if (taken) close();
            });
          }}
        />
      ) : may ? (
        <div className="pm-item-actions">
          {part.suggestion ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => setMode("confirm")}
            >
              {copy.confirm}
            </button>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={() => setMode("search")}
          >
            {matched ? copy.change : copy.choose}
          </button>
        </div>
      ) : null}
    </div>
  );
}
