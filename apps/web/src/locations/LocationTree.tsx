import { t } from "@hum/i18n/web";
import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useState,
} from "react";
import { CheckboxGlyph } from "@/checkbox-glyph.tsx";
import { ContextMenuTrigger, type MenuPoint } from "@/context-menu.tsx";
import { assetsCopy as assetWords } from "../assets-copy.ts";
import type { AssetTreeRow } from "../assets-model.ts";
import { isChoiceClick, type LabelSelection } from "../labels/LabelChoice.tsx";
import { locationsCopy as words } from "../locations-copy.ts";
import type { NodeId } from "../locations-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { atRow, underMore } from "./menu-point.ts";
import type { Assets } from "./useAssets.ts";
import type { Locations } from "./useLocations.ts";

const overscan = 8;

/** A finger gets 44px rows. The end of workflows.css draws them. */
function rowHeight(): number {
  return window.matchMedia("(pointer: coarse)").matches ? 44 : 28;
}

export function LocationTree({
  locations,
  assets,
  rows,
  siteName,
  scrolling,
  list,
  onOpened,
  labelSelection,
}: {
  locations: Locations;
  assets: Assets;
  rows: readonly AssetTreeRow[];
  siteName: string;
  scrolling: RefObject<HTMLDivElement | null>;
  list: boolean;
  onOpened?: () => void;
  labelSelection?: LabelSelection;
}) {
  const { state, dispatch, editable, openMenu, startRename } = locations;
  const base = useId();
  const height = rowHeight();
  const rowId = (id: NodeId) => `${base}-${id ?? "site"}`;
  const selected = assets.activeAsset?.id ?? state.selected;
  const selectedAt = rows.findIndex((row) => row.id === selected);
  const search = state.query.trim() !== "";
  const [windowRows, setWindowRows] = useState({ first: 0, last: 35 });
  useLayoutEffect(() => {
    const el = scrolling.current;
    if (!el) return;
    const sync = () => {
      const first = Math.max(0, Math.floor(el.scrollTop / height) - overscan);
      const last =
        Math.ceil((el.scrollTop + el.clientHeight) / height) + overscan;
      setWindowRows((was) =>
        was.first === first && was.last === last ? was : { first, last },
      );
    };
    const resize = new ResizeObserver(sync);
    resize.observe(el);
    el.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => {
      el.removeEventListener("scroll", sync);
      resize.disconnect();
    };
  }, [scrolling, height]);

  useEffect(() => {
    const el = scrolling.current;
    if (!el || selectedAt < 0) return;
    const y = selectedAt * height;
    if (y < el.scrollTop) el.scrollTop = y;
    else if (y + height > el.scrollTop + el.clientHeight - 12)
      el.scrollTop = y + height - el.clientHeight + 12;
  }, [selectedAt, scrolling, height]);

  if (assets.replayLoad === "loading") return <TreeSkeleton />;
  if (assets.replayLoad === "failed") return null;
  if (state.load.kind === "loading")
    return <TreeSkeleton siteName={siteName} />;

  const choose = (row: AssetTreeRow | undefined) => {
    if (!row) return;
    if (row.asset) assets.openAsset(row.asset);
    else assets.openLocation(row.id);
  };
  const toggle = (row: AssetTreeRow) => {
    if (search || !row.hasChildren) return;
    if (row.asset) assets.toggleAsset(row.asset.id);
    else dispatch({ type: "toggled", id: row.id });
  };
  /**
   * Choosing a row can scroll the Work Sheet back to its top, and a scroll
   * closes ContextMenu: open it on the next frame, after that scroll's event.
   */
  const chooseThenOpen = (row: AssetTreeRow, at: () => MenuPoint) => {
    choose(row);
    requestAnimationFrame(() => openMenu(row.id, at()));
  };

  /** Location rows have a menu when the role edits, or labels are picked. */
  const menuAllowed = (row: AssetTreeRow) =>
    !row.asset && !list && (editable || (labelSelection && row.id !== null));

  /**
   * Right-click opens the menu of the row under the pointer; the ContextMenu
   * key and Shift+F10 open the selected row's, at that row (focus stays on
   * the tree box). Elsewhere the browser keeps its own menu.
   */
  const onOpenMenu = (
    at: MenuPoint,
    target: Element,
    by: "pointer" | "keyboard",
  ) => {
    if (by === "keyboard") {
      const current = rows[selectedAt];
      if (!current || !menuAllowed(current)) return false;
      const element = document.getElementById(rowId(current.id));
      openMenu(current.id, element ? atRow(element) : at);
      return true;
    }
    const element = target.closest(".loc-row");
    const row = rows.find((each) => rowId(each.id) === element?.id);
    if (!row || !menuAllowed(row)) return false;
    chooseThenOpen(row, () => at);
    return true;
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = rows[selectedAt];
    switch (event.key) {
      case "ArrowDown":
        choose(rows[selectedAt + 1]);
        break;
      case "ArrowUp":
        choose(rows[selectedAt < 0 ? 0 : selectedAt - 1]);
        break;
      case "Home":
        choose(rows[0]);
        break;
      case "End":
        choose(rows.at(-1));
        break;
      case "ArrowRight":
        if (current?.open) choose(rows[selectedAt + 1]);
        else if (current) toggle(current);
        break;
      case "ArrowLeft":
        if (current?.open && !search) toggle(current);
        else if (current && current.id !== null && !list)
          choose(rows.find((row) => row.id === current.parent));
        break;
      case "Enter":
        if (current) onOpened?.();
        else choose(rows[0]);
        break;
      case " ":
        if (
          !labelSelection ||
          !current?.id ||
          event.target !== event.currentTarget
        )
          return;
        labelSelection.toggle({
          kind: current.asset ? "asset" : "location",
          id: current.id,
        });
        break;
      case "F2":
        if (!editable || !current || current.asset || current.id === null)
          return;
        startRename(current.id);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const first = Math.min(windowRows.first, Math.max(0, rows.length - overscan));
  const last = Math.min(rows.length, Math.max(first, windowRows.last));
  const selectedDepth = selectedAt < 0 ? -1 : (rows[selectedAt]?.depth ?? -1);
  const showSelected = selectedAt >= first && selectedAt < last;

  return (
    <ContextMenuTrigger onOpen={onOpenMenu}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useAriaPropsSupportedByRole: both runtime roles are interactive and support aria-label. */}
      <div
        className="loc-tree"
        role={list ? "listbox" : "tree"}
        tabIndex={0}
        aria-label={assetWords.treeLabel(siteName)}
        aria-activedescendant={showSelected ? rowId(selected) : undefined}
        aria-keyshortcuts={
          labelSelection
            ? t("web.locations.LocationTree.LocationTree.aria-keyshortcuts")
            : undefined
        }
        onKeyDown={onKey}
      >
        <div aria-hidden="true" style={{ height: first * height }} />
        {rows.slice(first, last).map((row, offset) => {
          const i = first + offset;
          const isSelected = i === selectedAt;
          const label =
            labelSelection && row.id
              ? {
                  kind: row.asset ? ("asset" as const) : ("location" as const),
                  id: row.id,
                  name: row.name,
                }
              : null;
          const hotGuide =
            row.parent === selected &&
            i > selectedAt &&
            !list &&
            selectedAt >= 0
              ? Math.min(selectedDepth, 10)
              : -1;
          const readingWarning = row.asset?.has_reading_to_check
            ? t("web.meters.treeReadingWarning")
            : null;
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions lint/a11y/useAriaPropsSupportedByRole: both roles accept aria-label and use the parent keyboard controller.
            <div
              key={row.id ?? "site"}
              id={rowId(row.id)}
              role={list ? "option" : "treeitem"}
              aria-label={[
                row.name,
                list ? row.code : null,
                row.count === undefined ? null : words.number(row.count),
              ]
                .filter(Boolean)
                .join(" ")}
              aria-description={
                [
                  !list ? row.code : null,
                  row.count === undefined ? null : assetWords.count(row.count),
                  readingWarning,
                ]
                  .filter(Boolean)
                  .join(", ") || undefined
              }
              aria-level={list ? undefined : row.depth + 1}
              aria-posinset={list ? i + 1 : undefined}
              aria-setsize={list ? rows.length : undefined}
              aria-selected={isSelected}
              aria-checked={label ? labelSelection?.has(label) : undefined}
              aria-expanded={!list && row.hasChildren ? row.open : undefined}
              className={`loc-row${isSelected ? " is-selected" : ""}${row.id === null ? " is-site" : ""}${row.match ? " is-match" : ""}${hotGuide >= 0 ? " has-hot-guide" : ""}`}
              style={
                {
                  "--depth": Math.min(row.depth, 10),
                  "--hot-guide": hotGuide,
                } as CSSProperties
              }
              title={row.code ? `${row.code} · ${row.name}` : row.name}
              onClick={(event) => {
                if (isChoiceClick(event)) return;
                choose(row);
                onOpened?.();
              }}
            >
              {list ? null : row.hasChildren && !search ? (
                <button
                  type="button"
                  tabIndex={-1}
                  className="loc-chevron"
                  aria-label={
                    row.open ? words.collapse(row.name) : words.expand(row.name)
                  }
                  onClick={(event) => {
                    event.stopPropagation();
                    toggle(row);
                  }}
                >
                  <Icon
                    id={row.open ? "chevron-down" : "chevron-right"}
                    size={14}
                  />
                </button>
              ) : (
                <span className="loc-chevron" aria-hidden="true" />
              )}
              {label && labelSelection ? (
                // It takes its own click: a finger near the arrow is given to
                // whichever of the two listens for one.
                // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the row holds the role and the parent keyboard controller ticks it.
                <span
                  className={
                    labelSelection.active
                      ? "lbl-choice is-visible"
                      : "lbl-choice"
                  }
                  onClick={() => labelSelection.toggle(label)}
                >
                  <CheckboxGlyph
                    state={{
                      isSelected: labelSelection.has(label),
                      isIndeterminate: false,
                    }}
                  />
                </span>
              ) : null}
              <Icon
                id={row.asset ? "cube" : row.id === null ? "building" : "pin"}
                size={14}
              />
              <span className="loc-row-name">{row.name} </span>
              {readingWarning ? (
                <span className="loc-reading-warning" title={readingWarning}>
                  <Icon id="warning" size={13} />
                </span>
              ) : null}
              {list && row.code ? (
                <span className="loc-count">{row.code} </span>
              ) : null}
              {row.count !== undefined ? (
                <span className="loc-count" aria-hidden="true">
                  {words.number(row.count)}
                </span>
              ) : null}
              {menuAllowed(row) ? (
                <button
                  type="button"
                  tabIndex={-1}
                  className="loc-row-more"
                  aria-label={words.rowActions(row.name)}
                  onClick={(event) => {
                    event.stopPropagation();
                    const button = event.currentTarget;
                    chooseThenOpen(row, () => underMore(button));
                  }}
                >
                  <Icon id="more" size={14} />
                </button>
              ) : null}
            </div>
          );
        })}
        <div
          aria-hidden="true"
          style={{ height: (rows.length - last) * height }}
        />
      </div>
    </ContextMenuTrigger>
  );
}

function TreeSkeleton({ siteName }: { siteName?: string }) {
  const widths = [120, 96, 138, 104];
  return (
    <div
      className="loc-tree"
      role="status"
      aria-busy="true"
      aria-label={words.loading}
    >
      {siteName ? (
        <div
          className="loc-row is-site"
          style={{ "--depth": 0 } as CSSProperties}
        >
          <span className="loc-chevron" aria-hidden="true" />
          <Icon id="building" size={14} />
          <span className="loc-row-name">{siteName}</span>
        </div>
      ) : null}
      {widths.map((w) => (
        <div
          key={w}
          className="loc-row is-skeleton"
          style={{ "--depth": 1 } as CSSProperties}
        >
          <span className="hum-skeleton" style={{ width: w }} />
        </div>
      ))}
    </div>
  );
}
