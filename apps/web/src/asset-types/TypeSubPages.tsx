import type { AssetType } from "@hum/session";
import { type ReactNode, useRef } from "react";
import { defaultPmsCopy as copy } from "../default-pms-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { type TypeSubPage, typeSubPageRows } from "./default-pms-model.ts";

/**
 * Below 768px the type page shows its header and `Default PMs`, then one row
 * per other part; a row opens that part as a page of its own with a way back.
 */
export function TypeSubPages({
  type,
  pages,
  open,
  onOpen,
  children,
}: {
  type: AssetType;
  pages: Record<TypeSubPage, ReactNode>;
  /** The page's header shows `‹ Asset types` only while none is open. */
  open: TypeSubPage | null;
  onOpen: (page: TypeSubPage | null) => void;
  /** The header and `Default PMs`. */
  children: ReactNode;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  const back = () => {
    const was = open;
    onOpen(null);
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-sub-page="${was}"]`)
        ?.focus(),
    );
  };

  if (open)
    return (
      <div className="dpm-sub-page">
        <button
          type="button"
          className="dpm-back"
          // biome-ignore lint/a11y/noAutofocus: the page just replaced the row that opened it
          autoFocus
          onClick={back}
        >
          <Icon id="chevron-right" size={16} />
          {copy.back(type.name)}
        </button>
        {pages[open]}
      </div>
    );

  return (
    <>
      {children}
      <nav aria-label={copy.more(type.name)}>
        <ul ref={listRef} className="dpm-sub-rows">
          {typeSubPageRows(type).map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="dpm-sub-row"
                data-sub-page={row.id}
                onClick={() => onOpen(row.id)}
              >
                <span className="dpm-sub-label">{row.label}</span>
                {row.value === null ? null : (
                  <span className="dpm-sub-value">{row.value}</span>
                )}
                <Icon id="chevron-right" size={16} />
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
