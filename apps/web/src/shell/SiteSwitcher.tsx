import { roleShownAt, type Session } from "@hum/session";
import { settle } from "@hum/tokens";
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { markMotion } from "@/menu.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { filterSites, stepRow, switcherHeading } from "../sites-model.ts";
import { Icon } from "./Icon.tsx";

/** The switcher's exit animation (`--duration-popover-exit`). */
const exitMs = settle.popover.exit;

export function SiteSwitcher({
  id,
  anchor,
  session,
  organisation,
  manage,
  onPick,
  onClose,
}: {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  session: Session;
  organisation: string;
  manage: (() => void) | null;
  onPick: (siteId: string) => void;
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [leaving, setLeaving] = useState<boolean | null>(null);
  const rows = filterSites(session.sites, query);
  const current = session.sites.find((s) => s.code === session.currentSiteCode);
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      rows.findIndex((s) => s.id === current?.id),
    ),
  );
  const activeRow = rows[Math.min(active, rows.length - 1)];

  const close = useCallback(
    (refocus: boolean) => setLeaving((was) => was ?? refocus),
    [],
  );

  useLayoutEffect(() => {
    if (leaving !== null) markMotion(ref.current);
  }, [leaving]);
  useEffect(() => {
    if (leaving === null) return;
    const timer = setTimeout(() => onClose(leaving), exitMs);
    return () => clearTimeout(timer);
  }, [leaving, onClose]);

  useLayoutEffect(() => {
    const box = ref.current;
    const at = anchor.current;
    if (!box || !at) return;
    markMotion(box);
    const place = () => {
      const badge = at.getBoundingClientRect();
      const head = at.closest(".shell-narrow-head")?.getBoundingClientRect();
      if (head) {
        box.style.left = `${Math.max(8, badge.right - box.offsetWidth)}px`;
        box.style.top = `${head.bottom + 8}px`;
        return;
      }
      const dock = at.closest(".shell-dock")?.getBoundingClientRect();
      box.style.left = `${(dock?.right ?? badge.right) + 8}px`;
      box.style.top = `${Math.max(8, badge.top - 12)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const node = e.target;
      if (
        node instanceof Node &&
        !ref.current?.contains(node) &&
        !anchor.current?.contains(node)
      )
        close(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [anchor, close]);

  useEffect(() => {
    if (!activeRow) return;
    document
      .getElementById(`${listId}-${activeRow.id}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeRow, listId]);

  const pick = (siteId: string) => {
    if (siteId !== current?.id) onPick(siteId);
    close(true);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) =>
        stepRow(
          Math.min(i, rows.length - 1),
          rows.length,
          e.key === "ArrowDown" ? 1 : -1,
        ),
      );
    } else if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      if (activeRow) pick(activeRow.id);
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys belong to the combobox inside.
    <div
      ref={ref}
      id={id}
      className={`site-switcher${leaving !== null ? " is-leaving" : ""}`}
      onKeyDown={onKey}
      onBlur={(e) => {
        const next = e.relatedTarget;
        if (
          next instanceof Node &&
          !ref.current?.contains(next) &&
          !anchor.current?.contains(next)
        )
          close(false);
      }}
    >
      <div className="switcher-search">
        <Icon id="search" size={14} />
        <input
          type="text"
          className="hum-input"
          role="combobox"
          aria-label={sitesCopy.findSite}
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={
            activeRow ? `${listId}-${activeRow.id}` : undefined
          }
          aria-autocomplete="list"
          placeholder={sitesCopy.findSite}
          autoComplete="off"
          spellCheck={false}
          // biome-ignore lint/a11y/noAutofocus: opening the switcher is asking to find a site.
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
      </div>
      <p className="switcher-heading" id={`${listId}-heading`}>
        {switcherHeading(session, organisation)}
      </p>
      <div
        id={listId}
        className="switcher-list"
        role="listbox"
        aria-labelledby={`${listId}-heading`}
      >
        {rows.map((site) => {
          const isCurrent = site.id === current?.id;
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: keys go through the combobox.
            <div
              key={site.id}
              id={`${listId}-${site.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={isCurrent}
              className={`switcher-row${site === activeRow ? " is-active" : ""}${isCurrent ? " is-current" : ""}`}
              onPointerDown={(e) => e.preventDefault()}
              onPointerMove={() => setActive(rows.indexOf(site))}
              onClick={() => pick(site.id)}
            >
              <span className="site-tile" aria-hidden="true">
                {site.code}
              </span>
              <span className="switcher-text">
                <span className="site-name">{site.name}</span>
                <span className="switcher-role">
                  {roleShownAt(session, site.code)}
                </span>
              </span>
              {isCurrent ? <Icon id="check" size={16} /> : null}
            </div>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <div className="switcher-empty" role="status">
          <p>{sitesCopy.noSiteMatches(query.trim())}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            // Keeps focus in the search, which the switcher's keys go through.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery("");
              setActive(0);
            }}
          >
            {sitesCopy.resetSearch}
          </button>
        </div>
      ) : null}
      {manage ? (
        <div className="switcher-foot">
          <button
            type="button"
            className="switcher-manage"
            onClick={() => {
              manage();
              close(false);
            }}
          >
            <Icon id="building" size={14} />
            {sitesCopy.manageSites}
          </button>
        </div>
      ) : null}
    </div>
  );
}
