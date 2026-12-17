import {
  pmPartChoiceCopy as copy,
  type DraftPartSuggestion,
  type LinkedPlannedPart,
  pmPartChoice,
} from "@hum/session";
import { useEffect, useId, useState } from "react";
import { createPartsApi } from "../parts-api.ts";
import type { Pms } from "./usePms.ts";
import "./pm-part-choice.css";

const api = createPartsApi();

export function PmPartChoice({
  pms,
  initial,
  quantity: originalQuantity,
  searchFirst,
  busy,
  onCancel,
  onConfirm,
}: {
  pms: Pms;
  initial: DraftPartSuggestion | null;
  quantity: string;
  searchFirst?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (value: LinkedPlannedPart) => void;
}) {
  const { siteId, online, onSignedOut } = pms;
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(searchFirst || !initial);
  const [choice, setChoice] = useState(initial);
  const [quantity, setQuantity] = useState(originalQuantity);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    items: DraftPartSuggestion[] | null;
  } | null>(null);
  const key = JSON.stringify([siteId, query, retry]);
  const id = useId();
  const value = choice && pmPartChoice(choice, quantity);
  const items = result?.key === key ? result.items : undefined;

  useEffect(() => {
    if (!online || !searching) return;
    let current = true;
    const timer = setTimeout(async () => {
      const answer = await api.listParts(siteId, query);
      if (!current) return;
      if (
        !answer.ok &&
        answer.error.error === "server_error" &&
        answer.error.status === 401
      )
        onSignedOut();
      setResult({
        key,
        items: answer.ok
          ? answer.value.parts.map((part) => ({
              part_id: part.id,
              part_code: part.code,
              name: part.name,
              stock_unit: part.stock_unit,
            }))
          : null,
      });
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, siteId, query, online, searching, onSignedOut]);

  return (
    <div className="pm-item-choice">
      {!online ? (
        <p role="status">{copy.offline}</p>
      ) : searching ? (
        <>
          <label className="hum-label" htmlFor={`${id}-search`}>
            {copy.search}
          </label>
          <input
            id={`${id}-search`}
            className="hum-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
          {query ? (
            <button
              type="button"
              className="hum-btn pm-ghost"
              onClick={() => setQuery("")}
            >
              {copy.clearSearch}
            </button>
          ) : null}
          <div className="pm-item-results" aria-live="polite">
            {items === undefined ? (
              <p>{copy.loading}</p>
            ) : items === null ? (
              <>
                <p>{copy.unavailable}</p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => setRetry(retry + 1)}
                >
                  {copy.retry}
                </button>
              </>
            ) : items.length === 0 ? (
              <p>{copy.noResults}</p>
            ) : (
              items.map((item) => (
                <button
                  key={item.part_id}
                  type="button"
                  className="hum-btn hum-btn--secondary pm-item-result"
                  disabled={busy}
                  onClick={() => {
                    setChoice(item);
                    setSearching(false);
                    requestAnimationFrame(() =>
                      document.getElementById(`${id}-quantity`)?.focus(),
                    );
                  }}
                >
                  {item.part_code} · {item.name} · {item.stock_unit}
                </button>
              ))
            )}
          </div>
        </>
      ) : choice ? (
        <>
          <p>
            {choice.part_code} · {choice.name}
          </p>
          <div className="pm-item-quantity">
            <label className="hum-label" htmlFor={`${id}-quantity`}>
              {copy.quantity}
            </label>
            <input
              id={`${id}-quantity`}
              className="hum-input wo-mono"
              inputMode="decimal"
              value={quantity}
              aria-describedby={`${id}-unit`}
              aria-invalid={!value}
              onChange={(event) => setQuantity(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
            <span id={`${id}-unit`}>{choice.stock_unit}</span>
          </div>
          {!value ? <p className="co-error">{copy.invalidQuantity}</p> : null}
          <div className="pm-item-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!value || busy}
              onClick={() => {
                if (value) onConfirm(value);
              }}
            >
              {copy.confirm}
            </button>
            <button
              type="button"
              className="hum-btn pm-ghost"
              disabled={busy}
              onClick={() => setSearching(true)}
            >
              {copy.change}
            </button>
          </div>
        </>
      ) : null}
      <button
        type="button"
        className="hum-btn pm-ghost"
        disabled={busy}
        onClick={onCancel}
      >
        {copy.cancel}
      </button>
    </div>
  );
}
