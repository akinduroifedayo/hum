import { type DefaultPm, defaultPmFormText, defaultPmText } from "@hum/session";
import { defaultPmsCopy } from "./copy.ts";
import type { MenuAction } from "./menu.ts";

export type DefaultPmAction = "edit" | "up" | "down" | "remove";

export function defaultPmMenu(
  pms: readonly Pick<DefaultPm, "id">[],
  index: number,
): (MenuAction & { id: DefaultPmAction })[] {
  return [
    { id: "edit", label: defaultPmFormText.edit() },
    ...(index > 0
      ? [{ id: "up" as const, label: defaultPmFormText.moveUp() }]
      : []),
    ...(index < pms.length - 1
      ? [{ id: "down" as const, label: defaultPmFormText.moveDown() }]
      : []),
    { id: "remove", label: defaultPmText.remove() },
  ];
}

export function defaultPmVoiceActions(
  pms: readonly Pick<DefaultPm, "id">[],
  index: number,
): { name: "up" | "down"; label: string }[] {
  return defaultPmMenu(pms, index).flatMap((action) =>
    action.id === "up" || action.id === "down"
      ? [{ name: action.id, label: action.label }]
      : [],
  );
}

export function defaultPmMovedSpoken(
  pms: readonly Pick<DefaultPm, "id" | "title">[],
  id: string,
  direction: "up" | "down",
): string | null {
  const at = pms.findIndex((pm) => pm.id === id);
  const pm = pms[at];
  if (!pm) return null;
  const place = Math.min(
    Math.max(at + (direction === "up" ? 0 : 2), 1),
    pms.length,
  );
  return defaultPmFormText.placeIn(pm.title, place, pms.length);
}

export function defaultPmFootLine(at: {
  platform: "ios" | "android";
  mayEdit: boolean;
  changed: { day: string; by: string } | null;
}): string {
  const lead =
    at.platform === "android" && !at.mayEdit
      ? defaultPmsCopy.tapToRead
      : defaultPmText.foot();
  return at.changed
    ? `${lead} · ${defaultPmText.lastChanged(at.changed.day, at.changed.by)}`
    : lead;
}

export type DefaultPmSheetOpen = {
  kind: "default-pm";
  pmId: string | null;
  read: boolean;
  opened: DefaultPm | null;
};

export function openDefaultPmSheet(
  pm: DefaultPm | null,
  editable: boolean,
): DefaultPmSheetOpen {
  return {
    kind: "default-pm",
    pmId: pm?.id ?? null,
    read: !!pm && !editable,
    opened: pm,
  };
}

export type DefaultPmBlock = "removed" | "access" | null;

export function defaultPmSheetNow(at: {
  pms: readonly DefaultPm[];
  opened: DefaultPm | null;
  mayEdit: boolean;
  archived: boolean;
}): { pm: DefaultPm | undefined; block: DefaultPmBlock } {
  const current = at.opened
    ? at.pms.find((p) => p.id === at.opened?.id)
    : undefined;
  const removed = at.opened !== null && current === undefined;
  return {
    pm: current ?? at.opened ?? undefined,
    block: removed ? "removed" : !at.mayEdit || at.archived ? "access" : null,
  };
}

export function defaultPmGone(
  pms: readonly Pick<DefaultPm, "id">[],
  pmId: string,
): boolean {
  return !pms.some((p) => p.id === pmId);
}

export type DefaultPmsLook = "loading" | "failed" | "empty" | "list";

export function defaultPmsLook(at: {
  answered: boolean;
  load: "asking" | "answered" | "unreachable" | "failed";
  count: number;
}): DefaultPmsLook {
  if (!at.answered && at.load === "asking") return "loading";
  if (!at.answered && at.load === "failed") return "failed";
  return at.count === 0 ? "empty" : "list";
}
