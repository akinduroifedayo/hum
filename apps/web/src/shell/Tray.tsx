import type { RefObject } from "react";
import { LocationTree } from "../locations/LocationTree.tsx";
import type { Locations } from "../locations/useLocations.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

export function Tray({
  locations,
  filterRef,
  siteName,
  onClose,
  onOpened,
}: {
  locations: Locations;
  filterRef: RefObject<HTMLInputElement | null>;
  siteName: string;
  onClose?: () => void;
  /** A row was chosen with a click or Enter (the drawer closes on it). */
  onOpened?: () => void;
}) {
  const { state, dispatch } = locations;
  const { query, search, load } = state;
  const reset = () => {
    dispatch({ type: "query_changed", query: "" });
    filterRef.current?.focus();
  };

  return (
    <>
      <div className="tray-head">
        <div className="tray-title">
          <h2 className="hum-type-title-section">{copy.assets}</h2>
          {onClose ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary tray-close"
              aria-label={words.closeTree}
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
            aria-label={words.findLabel}
            aria-keyshortcuts="/"
            placeholder={words.findPlaceholder}
            value={query}
            onChange={(e) =>
              dispatch({ type: "query_changed", query: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === "Escape" && query !== "") {
                e.preventDefault();
                e.stopPropagation();
                reset();
              }
            }}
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
        {search ? (
          <p className="tray-scope">{words.searching(siteName)}</p>
        ) : null}
      </div>
      <div className="tray-body loc-tray-body">
        {search && search.total === 0 ? (
          <div className="tray-empty" role="status">
            <p className="tray-empty-title">{words.noResults(search.query)}</p>
            <p className="hum-type-body tray-empty-hint">
              {words.noResultsHint}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={reset}
            >
              {words.resetSearch}
            </button>
          </div>
        ) : (
          <LocationTree
            locations={locations}
            siteName={siteName}
            onOpened={onOpened}
          />
        )}
        {search && search.total > search.matched.size ? (
          <p className="tray-more" role="status">
            {words.moreMatches(search.matched.size, search.total)}
          </p>
        ) : null}
      </div>
      <div className="tray-foot">
        <span>{siteName}</span>
        {load.kind === "loaded" ? (
          <span className="tray-foot-count">
            {words.locationCount(load.rows.length)}
          </span>
        ) : null}
      </div>
    </>
  );
}
