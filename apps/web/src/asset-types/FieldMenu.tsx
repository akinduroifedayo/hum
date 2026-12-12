import type { AssetType } from "@hum/session";
import { ContextMenu, type MenuPoint } from "@/context-menu.tsx";
import { MenuItem } from "@/menu.tsx";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import type { IconId } from "../shell-model.ts";

export interface FieldMenuAt {
  fieldId: string;
  at: MenuPoint;
}

/**
 * A field row's `⋯` menu: Rename or edit, Move up, Move down (the
 * single-pointer way to reorder, WCAG 2.2 SC 2.5.7) and Remove field. It
 * opens by right-click on the row or by the row's `⋯`, never by a key
 * (DESIGN.md › Menus and action pop-ups (web) › Right-click); ContextMenu
 * places, keys and dismisses it.
 */
export function FieldMenu({
  type,
  at,
  onClose,
  onEdit,
  onMove,
  onRemove,
}: {
  type: AssetType;
  at: FieldMenuAt;
  onClose: () => void;
  onEdit: (fieldId: string) => void;
  onMove: (fieldId: string, direction: "up" | "down") => void;
  onRemove: (fieldId: string) => void;
}) {
  const index = type.fields.findIndex((f) => f.id === at.fieldId);
  const field = type.fields[index];
  if (!field) return null;
  const items: { id: string; label: string; icon: IconId; run: () => void }[] =
    [
      {
        id: "edit",
        label: words.renameOrEdit,
        icon: "pencil",
        run: () => onEdit(field.id),
      },
    ];
  if (index > 0)
    items.push({
      id: "up",
      label: words.moveUp,
      icon: "arrow-up",
      run: () => onMove(field.id, "up"),
    });
  if (index < type.fields.length - 1)
    items.push({
      id: "down",
      label: words.moveDown,
      icon: "arrow-down",
      run: () => onMove(field.id, "down"),
    });
  items.push({
    id: "remove",
    label: words.removeField,
    icon: "close",
    run: () => onRemove(field.id),
  });

  return (
    <ContextMenu
      at={at.at}
      onClose={onClose}
      aria-label={words.fieldActions(field.name)}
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
