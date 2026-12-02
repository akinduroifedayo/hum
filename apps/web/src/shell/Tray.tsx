import type { RefObject } from "react";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

export function Tray({
  query,
  onQuery,
  filterRef,
  siteName,
  assetCount,
  onClose,
}: {
  query: string;
  onQuery: (query: string) => void;
  filterRef: RefObject<HTMLInputElement | null>;
  siteName: string;
  assetCount: number;
  /** Set when the tray is the compact drawer. */
  onClose?: () => void;
}) {
  const reset = () => {
    onQuery("");
    filterRef.current?.focus();
  };
  const searching = query.trim() !== "";

  return (
    <>
      <div className="tray-head">
        <div className="tray-title">
          <h2 className="hum-type-title-section">
            {copy.assets} <span className="tray-count">{assetCount}</span>
          </h2>
          {onClose ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary tray-close"
              aria-label={copy.closeTray}
              onClick={onClose}
            >
              <Icon id="close" size={16} />
            </button>
          ) : null}
        </div>
        <div className="tray-filter">
          <Icon id="search" size={14} />
          <input
            ref={filterRef}
            type="search"
            className="hum-input"
            aria-label={copy.filterLabel}
            aria-keyshortcuts="/"
            placeholder={copy.filterPlaceholder}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
          />
          {query === "" ? (
            <span className="tray-key" aria-hidden="true">
              /
            </span>
          ) : (
            <button
              type="button"
              className="tray-clear"
              aria-label={copy.clearFilter}
              onClick={reset}
            >
              <Icon id="close" size={14} />
            </button>
          )}
        </div>
      </div>
      <div className="tray-body">
        {searching ? (
          <div className="tray-empty">
            <p className="tray-empty-title">{copy.noResults(query.trim())}</p>
            <p className="hum-type-body tray-empty-hint">
              {copy.noResultsHint}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={reset}
            >
              {copy.resetSearch}
            </button>
          </div>
        ) : (
          <p className="tray-empty-title">{copy.noAssets}</p>
        )}
      </div>
      <div className="tray-foot">
        <span>{siteName}</span>
        <span className="tray-foot-count">{copy.assetCount(assetCount)}</span>
      </div>
    </>
  );
}
