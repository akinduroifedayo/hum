import {
  pmPartChoiceCopy as copy,
  type DraftPartSuggestion,
  type LinkedPlannedPart,
  pmPartChoice,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { createPartsApi } from "../parts-api.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { UnitInput } from "../shell/UnitInput.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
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
  const check = useFieldCheck({
    quantity: value ? undefined : copy.invalidQuantity,
  });
  const problem = check.problems.quantity;
  const quantityRef = useRef<HTMLDivElement>(null);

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
          <div className="hum-field pm-item-search">
            <label className="hum-label" htmlFor={`${id}-search`}>
              {copy.search}
            </label>
            <InputGroup>
              <InputGroupAddon>
                <Icon id="search" size={14} />
              </InputGroupAddon>
              <InputGroupInput
                id={`${id}-search`}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
              />
            </InputGroup>
          </div>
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
              <div className="hum-pick-list">
                {items.map((item) => (
                  <button
                    key={item.part_id}
                    type="button"
                    className="hum-pick-row"
                    disabled={busy}
                    onClick={() => {
                      setChoice(item);
                      setSearching(false);
                      requestAnimationFrame(() =>
                        document.getElementById(`${id}-quantity`)?.focus(),
                      );
                    }}
                  >
                    <span className="hum-pick-name">
                      {item.part_code} · {item.name} · {item.stock_unit}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : choice ? (
        <>
          <p>
            {choice.part_code} · {choice.name}
          </p>
          <div className="hum-field pm-item-quantity" ref={quantityRef}>
            <label className="hum-label" htmlFor={`${id}-quantity`}>
              {copy.quantity}
            </label>
            <UnitInput
              id={`${id}-quantity`}
              unit={choice.stock_unit}
              inputMode="decimal"
              value={quantity}
              aria-describedby={problem ? `${id}-quantity-error` : undefined}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => setQuantity(event.target.value)}
              onBlur={(event) => check.leave("quantity", event, quantity)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
            {problem ? (
              <p
                id={`${id}-quantity-error`}
                className="hum-field-error"
                role="alert"
              >
                {problem}
              </p>
            ) : null}
          </div>
          <div className="pm-item-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => {
                if (value) return onConfirm(value);
                flushSync(check.askAll);
                focusFirstWrong(quantityRef.current);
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
