import type { LabelRecord } from "@hum/session";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef } from "react";
import { assetsCopy } from "../assets-copy.ts";
import { flagsCopy } from "../flags-copy.ts";
import { labelsCopy } from "../labels-copy.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import type { Assets } from "./useAssets.ts";
import type { Locations } from "./useLocations.ts";

interface Item {
  label: string;
  icon: IconId;
  shortcut?: string;
  run: () => void;
}

/** The row menu: right-click, `⋯` or Shift+F10 on a tree or table row. */
export function RowMenu({
  locations,
  assets,
  siteName,
  onAssetForm,
  onEditCode,
  onPrint,
  onFlag,
}: {
  locations: Locations;
  assets: Assets;
  siteName: string;
  onAssetForm?: () => void;
  onEditCode?: (record: LabelRecord & { code: string }) => void;
  onPrint?: (record: LabelRecord) => void;
  /** `Flag equipment here` (#98): below the add items, above the rest. */
  onFlag?: (locationId: string) => void;
}) {
  const { menu, state, editable, closeMenu, startAdd, startRename, startMove } =
    locations;
  const ref = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!menu || !el) return;
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(menu.at.x, window.innerWidth - width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(menu.at.y, window.innerHeight - height - 38))}px`;
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("resize", closeMenu);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", closeMenu);
    };
  }, [menu, closeMenu]);

  if (!menu || state.load.kind !== "loaded") return null;
  const { target } = menu;
  const row = target === null ? null : state.load.tree.get(target);
  if (target !== null && !row) return null;
  const name = row?.name ?? siteName;

  const items: Item[] = [];
  if (editable)
    items.push({
      label: words.addInside(name),
      icon: "pin",
      run: () => startAdd(target),
    });
  if (editable && assets.editable)
    items.push({
      label: assetsCopy.newAssetIn(name),
      icon: "plus",
      run: () => {
        onAssetForm?.();
        assets.startCreate(target);
      },
    });
  if (row && onFlag)
    items.push({
      label: flagsCopy.flagHere,
      icon: "flag",
      run: () => {
        close();
        onFlag(row.id);
      },
    });
  if (editable && row)
    items.push(
      {
        label: words.rename,
        icon: "pencil",
        shortcut: words.renameKey,
        run: () => startRename(row.id),
      },
      { label: words.move, icon: "move", run: () => startMove(row.id) },
    );

  const record = row
    ? { kind: "location" as const, id: row.id, name: row.name, code: row.code }
    : null;
  if (record && onEditCode)
    items.push({
      label: labelsCopy.editCode,
      icon: "pencil",
      run: () => {
        close();
        onEditCode(record);
      },
    });

  if (record && onPrint)
    items.push({
      label: labelsCopy.printMany,
      icon: "printer",
      run: () => {
        close();
        onPrint(record);
      },
    });
  if (items.length === 0) return null;

  const close = () => {
    closeMenu();
    returnTo.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [
      ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        []),
    ];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => all[(i + all.length) % all.length]?.focus();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      go(at + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      go(at - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(-1);
    }
  };

  return (
    <div
      ref={ref}
      className="loc-menu"
      role="menu"
      aria-label={words.rowActions(name)}
      tabIndex={-1}
      onKeyDown={onKey}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="loc-menu-item"
          aria-keyshortcuts={item.shortcut}
          onClick={item.run}
        >
          <Icon id={item.icon} size={14} />
          <span>{item.label}</span>
          {item.shortcut ? (
            <span className="loc-menu-key" aria-hidden="true">
              {item.shortcut}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
