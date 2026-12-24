import {
  type ReactNode,
  type RefObject,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { assetsCopy as assetWords } from "../assets-copy.ts";
import { assetNavigation, searchAssets } from "../assets-model.ts";
import type { LabelSelection } from "../labels/LabelChoice.tsx";
import { LocationTree } from "../locations/LocationTree.tsx";
import type { Assets } from "../locations/useAssets.ts";
import type { Locations } from "../locations/useLocations.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import { MATCH_LIMIT } from "../locations-model.ts";
import { onChoice } from "../segments.ts";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

export function Tray({
  locations,
  assets,
  filterRef,
  siteName,
  onClose,
  onOpened,
  labelSelection,
  top,
  noHits,
}: {
  locations: Locations;
  assets: Assets;
  filterRef: RefObject<HTMLInputElement | null>;
  siteName: string;
  onClose?: () => void;
  /** A row was chosen with a click or Enter (the drawer closes on it). */
  onOpened?: () => void;
  labelSelection?: LabelSelection;
  /** Entries above the tree: the flag lists (#98). */
  top?: ReactNode;
  /** More under a search that found nothing: the flag offer (#98). */
  noHits?: (query: string) => ReactNode;
}) {
  const { state, dispatch } = locations;
  const { query, search, load, expanded } = state;
  const hideSource = assets.replayLoad !== null;
  const [list, setList] = useState(false);
  const scrolling = useRef<HTMLDivElement>(null);
  const assetSearch = useMemo(
    () =>
      query.trim() === ""
        ? null
        : searchAssets(assets.tree, assets.rows, query, MATCH_LIMIT),
    [assets.tree, assets.rows, query],
  );
  const counted = Boolean(assets.view?.ok);
  const rows = useMemo(
    () =>
      assetNavigation({
        tree: assets.tree,
        assets: assets.rows,
        siteName,
        expanded: new Set([...expanded, ...assets.expanded]),
        locationSearch: search,
        assetSearch,
        list,
        counted,
      }),
    [
      assets.tree,
      assets.rows,
      assets.expanded,
      expanded,
      siteName,
      search,
      assetSearch,
      list,
      counted,
    ],
  );
  const count = (search?.total ?? 0) + (assetSearch?.total ?? 0);
  const matches =
    (search?.matched.size ?? 0) + (assetSearch?.matches.size ?? 0);
  const changeQuery = (query: string) => {
    if (scrolling.current) scrolling.current.scrollTop = 0;
    dispatch({ type: "query_changed", query });
  };
  const reset = () => {
    changeQuery("");
    filterRef.current?.focus();
  };

  return (
    <>
      <div className="tray-head">
        <div className="tray-title asset-tray-title">
          <h2 className="hum-type-title-section">
            {copy.assets}
            {!hideSource && assets.view?.ok ? (
              <span className="tray-count">
                {words.number(assets.rows.length)}
              </span>
            ) : null}
          </h2>
          <div className="asset-tray-controls">
            <SegmentedControl
              className="asset-view-switch"
              aria-label={assetWords.view}
              selectedKeys={[list ? "list" : "tree"]}
              onSelectionChange={onChoice<"list" | "tree">((view) => {
                if (scrolling.current) scrolling.current.scrollTop = 0;
                setList(view === "list");
              })}
            >
              <SegmentedControlItem id="tree">
                {assetWords.tree}
              </SegmentedControlItem>
              <SegmentedControlItem id="list">
                {assetWords.list}
              </SegmentedControlItem>
            </SegmentedControl>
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
        </div>
        <div className="tray-filter">
          <Icon id="search" size={14} />
          <input
            ref={filterRef}
            type="search"
            className="hum-input"
            aria-label={assetWords.find}
            aria-keyshortcuts="/"
            placeholder={assetWords.find}
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query !== "") {
                event.preventDefault();
                event.stopPropagation();
                reset();
              } else if (event.key === "Enter" && search && !hideSource) {
                const first = rows.find((row) => row.match);
                if (!first) return;
                event.preventDefault();
                if (first.asset) assets.openAsset(first.asset);
                else assets.openLocation(first.id);
                onOpened?.();
              } else if (event.key === "ArrowDown") {
                const navigation =
                  scrolling.current?.querySelector<HTMLElement>(
                    '[role="tree"], [role="listbox"]',
                  );
                if (!navigation) return;
                event.preventDefault();
                navigation.focus();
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
        {search && !hideSource ? (
          <p className="tray-scope">{words.searching(siteName)}</p>
        ) : null}
      </div>
      {top}
      <div className="tray-body loc-tray-body" ref={scrolling}>
        {!hideSource && search && count === 0 ? (
          <div className="tray-empty" role="status">
            <p className="tray-empty-title">{words.noResults(search.query)}</p>
            <p className="hum-type-body tray-empty-hint">
              {assetWords.searchHint}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={reset}
            >
              {words.resetSearch}
            </button>
            {noHits?.(search.query)}
          </div>
        ) : !hideSource && list && rows.length === 0 && assets.view?.ok ? (
          <p className="tray-empty tray-empty-title">{assetWords.noAssets}</p>
        ) : (
          <LocationTree
            locations={locations}
            assets={assets}
            rows={rows}
            scrolling={scrolling}
            list={list}
            siteName={siteName}
            onOpened={onOpened}
            labelSelection={labelSelection}
          />
        )}
      </div>
      <div className="tray-foot">
        {hideSource ? null : <span>{siteName}</span>}
        {!hideSource && load.kind === "loaded" ? (
          <span className="tray-foot-count">
            {search && count > matches
              ? words.moreMatches(matches, count)
              : words.locationCount(load.rows.length)}
          </span>
        ) : null}
      </div>
    </>
  );
}
