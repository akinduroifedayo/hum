import type { LabelRecord } from "@hum/session";
import { ContextMenu } from "@/context-menu.tsx";
import { MenuItem } from "@/menu.tsx";
import { assetsCopy } from "../assets-copy.ts";
import { flagsCopy } from "../flags-copy.ts";
import { labelsCopy } from "../labels-copy.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import type { IconId } from "../shell-model.ts";
import type { Assets } from "./useAssets.ts";
import type { Locations } from "./useLocations.ts";

interface Item {
  id: string;
  label: string;
  icon: IconId;
  run: () => void;
}

/**
 * The row menu: right-click, the ContextMenu key or Shift+F10 on a tree or
 * Work Sheet row, or the row's `⋯`. The tree and the sheet report where it
 * opens (`locations.menu`); ContextMenu places, keys and dismisses it, and
 * returns focus to what had it when it opened before a row runs.
 */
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

  if (!menu || state.load.kind !== "loaded") return null;
  const { target } = menu;
  const row = target === null ? null : state.load.tree.get(target);
  if (target !== null && !row) return null;
  const name = row?.name ?? siteName;

  const items: Item[] = [];
  if (editable)
    items.push({
      id: "add-inside",
      label: words.addInside(name),
      icon: "pin",
      run: () => startAdd(target),
    });
  if (editable && assets.editable)
    items.push({
      id: "new-asset",
      label: assetsCopy.newAssetIn(name),
      icon: "plus",
      run: () => {
        onAssetForm?.();
        assets.startCreate(target);
      },
    });
  if (row && onFlag)
    items.push({
      id: "flag",
      label: flagsCopy.flagHere,
      icon: "flag",
      run: () => onFlag(row.id),
    });
  // Rename's F2 hint is gone from the row: the trailing slot holds only a
  // chip count (DESIGN.md › Menus and action pop-ups (web) › Rows).
  if (editable && row)
    items.push(
      {
        id: "rename",
        label: words.rename,
        icon: "pencil",
        run: () => startRename(row.id),
      },
      {
        id: "move",
        label: words.move,
        icon: "move",
        run: () => startMove(row.id),
      },
    );

  const record = row
    ? { kind: "location" as const, id: row.id, name: row.name, code: row.code }
    : null;
  if (record && onEditCode)
    items.push({
      id: "edit-code",
      label: labelsCopy.editCode,
      icon: "pencil",
      run: () => onEditCode(record),
    });

  if (record && onPrint)
    items.push({
      id: "print",
      label: labelsCopy.printMany,
      icon: "printer",
      run: () => onPrint(record),
    });
  if (items.length === 0) return null;

  return (
    <ContextMenu
      at={menu.at}
      onClose={closeMenu}
      aria-label={words.rowActions(name)}
    >
      {items.map((item) => (
        <MenuItem
          key={item.id}
          id={item.id}
          icon={item.icon}
          onAction={item.run}
        >
          {item.label}
        </MenuItem>
      ))}
    </ContextMenu>
  );
}
