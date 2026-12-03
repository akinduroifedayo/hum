import type { AssetType } from "@hum/session";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef } from "react";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";

export interface FieldMenuAt {
  fieldId: string;
  at: { x: number; y: number };
}

/**
 * A field row's `⋯` menu: Rename or edit, Move up, Move down (the
 * single-pointer way to reorder, WCAG 2.2 SC 2.5.7) and Remove field.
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
  const ref = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const index = type.fields.findIndex((f) => f.id === at.fieldId);
  const field = type.fields[index];

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(at.at.x, window.innerWidth - width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.at.y, window.innerHeight - height - 38))}px`;
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [at]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  if (!field) return null;
  const items: { label: string; icon: IconId; run: () => void }[] = [
    { label: words.renameOrEdit, icon: "pencil", run: () => onEdit(field.id) },
  ];
  if (index > 0)
    items.push({
      label: words.moveUp,
      icon: "arrow-up",
      run: () => onMove(field.id, "up"),
    });
  if (index < type.fields.length - 1)
    items.push({
      label: words.moveDown,
      icon: "arrow-down",
      run: () => onMove(field.id, "down"),
    });
  items.push({
    label: words.removeField,
    icon: "close",
    run: () => onRemove(field.id),
  });

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [
      ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        []),
    ];
    const now = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => all[(i + all.length) % all.length]?.focus();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose();
      returnTo.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      go(now + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      go(now - 1);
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
      className="loc-menu at-menu"
      role="menu"
      aria-label={words.fieldActions(field.name)}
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
          onClick={item.run}
        >
          <Icon id={item.icon} size={14} />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}
