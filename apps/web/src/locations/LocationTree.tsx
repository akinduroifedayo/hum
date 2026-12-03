import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { locationsCopy as words } from "../locations-copy.ts";
import {
  type NodeId,
  type TreeKey,
  type TreeRow,
  visibleRows,
} from "../locations-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { Locations } from "./useLocations.ts";

type ClosingBranch = { siteId: string; id: NodeId; children: TreeRow[] };

const treeKeys = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

export function LocationTree({
  locations,
  siteName,
  onOpened,
}: {
  locations: Locations;
  siteName: string;
  onOpened?: () => void;
}) {
  const { state, dispatch, editable, openMenu, startRename } = locations;
  const base = useId();
  const rowId = (id: NodeId) => `${base}-${id ?? "site"}`;
  const rows = useMemo(() => visibleRows(state, siteName), [state, siteName]);
  const { selected } = state;
  const [closing, setClosing] = useState<ClosingBranch | null>(null);

  useEffect(() => {
    document
      .getElementById(`${base}-${selected ?? "site"}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [base, selected]);

  if (state.load.kind === "loading")
    return <TreeSkeleton siteName={siteName} />;

  const menuAtRow = (id: NodeId) => {
    const rect = document.getElementById(rowId(id))?.getBoundingClientRect();
    if (rect) openMenu(id, { x: rect.left + 24, y: rect.bottom + 2 });
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (treeKeys.has(e.key)) {
      e.preventDefault();
      setClosing(null);
      dispatch({ type: "tree_key", key: e.key as TreeKey });
    } else if (e.key === "Enter") {
      e.preventDefault();
      onOpened?.();
    } else if (e.key === "F2" && editable && selected !== null) {
      e.preventDefault();
      startRename(selected);
    } else if (
      editable &&
      (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))
    ) {
      e.preventDefault();
      menuAtRow(selected);
    }
  };

  const toggle = (row: TreeRow) => {
    if (state.search !== null) return;
    const start = rows.indexOf(row) + 1;
    let end = start;
    if (row.open)
      while (end < rows.length && (rows[end]?.depth ?? 0) > row.depth) end++;
    setClosing(
      start === end
        ? null
        : {
            siteId: state.siteId,
            id: row.id,
            children: rows.slice(start, end),
          },
    );
    dispatch({ type: "toggled", id: row.id });
  };
  const drawn = rows.map((row) => ({ row, leaving: false }));
  if (closing?.siteId === state.siteId && state.search === null) {
    const index = rows.findIndex((row) => row.id === closing.id && !row.open);
    if (index >= 0)
      drawn.splice(
        index + 1,
        0,
        ...closing.children.map((row) => ({ row, leaving: true })),
      );
  }
  const selectedAt = drawn.findIndex(
    ({ row, leaving }) => !leaving && row.id === selected,
  );
  const selectedDepth = drawn[selectedAt]?.row.depth ?? -1;
  let inSelected = false;

  return (
    <div
      className="loc-tree"
      role="tree"
      tabIndex={0}
      aria-label={words.treeLabel(siteName)}
      aria-activedescendant={selectedAt >= 0 ? rowId(selected) : undefined}
      onKeyDown={onKey}
    >
      {drawn.map(({ row, leaving }, i) => {
        if (i === selectedAt) inSelected = true;
        else if (inSelected && row.depth <= selectedDepth) inSelected = false;
        const hotGuide = inSelected && i !== selectedAt ? selectedDepth : -1;
        const isSelected = i === selectedAt;
        const select = () => dispatch({ type: "selected", id: row.id });
        const onContext = (e: MouseEvent) => {
          if (!editable) return;
          e.preventDefault();
          select();
          openMenu(row.id, { x: e.clientX, y: e.clientY });
        };
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the tree handles keys; focus stays on it (aria-activedescendant)
          <div
            key={row.id ?? ""}
            id={rowId(row.id)}
            role={leaving ? undefined : "treeitem"}
            aria-hidden={leaving || undefined}
            inert={leaving}
            onAnimationEnd={leaving ? () => setClosing(null) : undefined}
            tabIndex={-1}
            aria-label={row.code ? `${row.name}, ${row.code}` : row.name}
            aria-level={row.depth + 1}
            aria-selected={isSelected}
            aria-expanded={row.hasChildren ? row.open : undefined}
            className={`loc-row${isSelected ? " is-selected" : ""}${row.id === null ? " is-site" : ""}${row.match ? " is-match" : ""}${leaving ? " is-closing" : ""}`}
            style={{ "--depth": row.depth } as CSSProperties}
            title={row.code ? `${row.code} · ${row.name}` : row.name}
            onClick={() => {
              select();
              onOpened?.();
            }}
            onContextMenu={onContext}
          >
            {Array.from({ length: row.depth }, (_, k) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: guides are positional
                key={k}
                className={`loc-guide${k === hotGuide ? " is-hot" : ""}`}
                style={{ "--k": k } as CSSProperties}
                aria-hidden="true"
              />
            ))}
            {row.hasChildren ? (
              <button
                type="button"
                tabIndex={-1}
                className="loc-chevron"
                aria-label={
                  row.open ? words.collapse(row.name) : words.expand(row.name)
                }
                onClick={(e) => {
                  e.stopPropagation();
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
            <Icon id={row.id === null ? "building" : "pin"} size={14} />
            <span className="loc-row-name">{row.name}</span>
            {editable ? (
              <button
                type="button"
                tabIndex={-1}
                className="loc-row-more"
                aria-label={words.rowActions(row.name)}
                onClick={(e) => {
                  e.stopPropagation();
                  select();
                  const r = e.currentTarget.getBoundingClientRect();
                  openMenu(row.id, { x: r.left, y: r.bottom + 2 });
                }}
              >
                <Icon id="more" size={14} />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function TreeSkeleton({ siteName }: { siteName: string }) {
  const widths = [120, 96, 138, 104];
  return (
    <div
      className="loc-tree"
      role="status"
      aria-busy="true"
      aria-label={words.loading}
    >
      <div
        className="loc-row is-site"
        style={{ "--depth": 0 } as CSSProperties}
      >
        <span className="loc-chevron" aria-hidden="true" />
        <Icon id="building" size={14} />
        <span className="loc-row-name">{siteName}</span>
      </div>
      {widths.map((w) => (
        <div
          key={w}
          className="loc-row is-skeleton"
          style={{ "--depth": 1 } as CSSProperties}
        >
          <span className="skeleton" style={{ width: w }} />
        </div>
      ))}
    </div>
  );
}
