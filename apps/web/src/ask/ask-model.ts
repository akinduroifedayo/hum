import { t } from "@hum/i18n/web";
import {
  type AskConversation,
  type AskDraft,
  type AskFilterSource,
  type AskReader,
  type AskScope,
  type BacklogFilters,
  currentSite,
  openingBacklogView,
  type Session,
} from "@hum/session";

export const ASK_PANEL_ID = "ask-hum";

/** The key holds the account, site and every role, so losing one starts over. */
export function askReader(session: Session, personId: string): AskReader {
  const site = currentSite(session);
  return {
    key: JSON.stringify([
      personId,
      site.id,
      session.rolesAt[site.code] ?? [],
      session.companyRole,
    ]),
    siteId: site.id,
  };
}

export const wholeSiteScope = (source: AskFilterSource): AskScope => ({
  source,
  filters: openingBacklogView.filters,
  from: null,
});

/** What the page on screen is about: its open record, else its whole list. */
export function askContext({
  page,
  orderId,
  assetId,
  backlog,
}: {
  page: string;
  orderId: string | null;
  assetId: string | null;
  /** The Backlog report's filters and comparison date, while it is showing. */
  backlog: { filters: BacklogFilters; from: string | null } | null;
}): AskScope {
  if (page === "work-orders" && orderId)
    return { source: "work_order", id: orderId };
  if (page === "assets" && assetId) return { source: "asset", id: assetId };
  if (page !== "reports") return wholeSiteScope("home");
  return backlog
    ? { source: "backlog", ...backlog }
    : wholeSiteScope("reports");
}

export function sameScope(a: AskScope, b: AskScope): boolean {
  if ("filters" in a)
    return (
      "filters" in b &&
      a.source === b.source &&
      a.from === b.from &&
      a.filters.asset === b.filters.asset &&
      a.filters.location === b.filters.location &&
      a.filters.priority === b.filters.priority &&
      a.filters.assignee === b.filters.assignee
    );
  return !("filters" in b) && a.source === b.source && a.id === b.id;
}

export function switchScopeText(scope: AskScope): string {
  if (scope.source === "work_order") return t("web.ask.switchJob");
  if (scope.source === "asset") return t("web.ask.switchAsset");
  return t("web.ask.switchPage");
}

export interface AskStarter {
  text: string;
  /** Put in the question box to finish, instead of being asked at once. */
  fill?: string;
}

/** Questions Hum can answer about `scope`, less the one just asked. */
export function askStarters(
  scope: AskScope,
  mayDraft: boolean,
  asked?: string,
): AskStarter[] {
  const starters: AskStarter[] =
    scope.source === "work_order"
      ? [
          { text: t("web.ask.starter.jobAsset") },
          { text: t("web.ask.starter.jobAssetUrgent") },
          ...(mayDraft
            ? [
                {
                  text: t("web.ask.starter.followUp"),
                  fill: t("web.ask.starter.followUpFill"),
                },
              ]
            : []),
        ]
      : [
          {
            text:
              scope.source === "asset"
                ? t("web.ask.starter.asset")
                : t("web.ask.starter.jobs"),
          },
          { text: t("web.ask.starter.urgent") },
          { text: t("web.ask.starter.high") },
        ];
  return starters.filter(({ text }) => text !== asked);
}

export const sameDraft = (a: AskDraft, b: AskDraft): boolean =>
  a.source.id === b.source.id && a.title === b.title;

/** Takes a saved or rejected draft out, wherever the thread now holds it. */
export function dropDraft(talk: AskConversation, draft: AskDraft): boolean {
  const now = talk.read();
  if (now.kind !== "ready") return false;
  const index = now.turns.findIndex(
    ({ answer }) => answer.kind === "draft" && sameDraft(answer.draft, draft),
  );
  return index >= 0 && talk.removeDraft(index);
}

/**
 * Drops a draft the person saved. A thread being checked, or minimized, can't
 * give one up yet, so this waits for it to show again or end.
 */
export function dropSavedDraft(talk: AskConversation, draft: AskDraft): void {
  let stop = () => {};
  const settle = (): boolean => {
    const now = talk.read();
    if (now.kind !== "closed" && (now.kind !== "ready" || now.view !== "open"))
      return false;
    stop();
    dropDraft(talk, draft);
    return true;
  };
  if (!settle()) stop = talk.subscribe(settle);
}

/** A draft open in the create form, and the conversation that checked it. */
export interface AskReview {
  talk: AskConversation;
  draft: AskDraft;
  saved: () => void;
}

/**
 * The review while its reader still holds. Another account, site or set of
 * roles has another conversation; one that lost access was ended by the server.
 */
export function standingReview(
  review: AskReview | null,
  talk: AskConversation,
  mayDraft: boolean,
): AskReview | null {
  if (!review || !mayDraft || review.talk !== talk) return null;
  const now = talk.read();
  const lost =
    now.kind === "closed" && now.ended !== null && now.ended !== "ai_off";
  return lost ? null : review;
}

/** Closes a conversation with nothing in it, and minimizes any other. */
export function putAway(talk: AskConversation): void {
  const now = talk.read();
  if (
    now.kind === "closed" ||
    (now.kind === "ready" && now.view === "open" && now.turns.length === 0)
  )
    talk.end();
  else talk.minimize();
}

/** The header button: open here, restore the original, or put it away. */
export function pressAsk(talk: AskConversation, start: () => void): void {
  const now = talk.read();
  if (now.kind === "closed") start();
  else if (now.view === "minimized") talk.restore();
  else putAway(talk);
}

/** `x` and `y` are how far the panel sits from the lower right of its room. */
export interface PanelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PanelPlace {
  rect: PanelRect;
  /** The size to go back to while the panel is expanded. */
  before: PanelRect | null;
}

export interface PanelRoom {
  width: number;
  height: number;
}

export const PANEL = {
  width: 392,
  height: 620,
  minWidth: 320,
  minHeight: 320,
  wide: 640,
} as const;

export const openingPlace: PanelPlace = {
  rect: { x: 0, y: 0, width: PANEL.width, height: PANEL.height },
  before: null,
};

const between = (value: number, low: number, high: number) =>
  Math.max(Math.min(low, high), Math.min(high, value));

/** The rectangle kept whole inside its room, smaller when the room is. */
export function fitRect(rect: PanelRect, room: PanelRoom): PanelRect {
  const width = between(rect.width, PANEL.minWidth, room.width);
  const height = between(rect.height, PANEL.minHeight, room.height);
  return {
    x: between(rect.x, 0, room.width - width),
    y: between(rect.y, 0, room.height - height),
    width,
    height,
  };
}

export const fitPlace = (place: PanelPlace, room: PanelRoom): PanelPlace => ({
  ...place,
  rect: fitRect(place.rect, room),
});

/** Moves by a pointer's travel: right and down are positive. */
export const movePlace = (
  place: PanelPlace,
  dx: number,
  dy: number,
  room: PanelRoom,
): PanelPlace => ({
  ...place,
  rect: fitRect(
    { ...place.rect, x: place.rect.x - dx, y: place.rect.y - dy },
    room,
  ),
});

/** Drags the upper left corner; the lower right one stays where it is. */
export function resizePlace(
  { rect }: PanelPlace,
  dx: number,
  dy: number,
  room: PanelRoom,
): PanelPlace {
  return {
    rect: {
      ...rect,
      width: between(rect.width - dx, PANEL.minWidth, room.width - rect.x),
      height: between(rect.height - dy, PANEL.minHeight, room.height - rect.y),
    },
    before: null,
  };
}

export function toggleExpanded(
  { rect, before }: PanelPlace,
  room: PanelRoom,
): PanelPlace {
  if (before) return { rect: fitRect(before, room), before: null };
  return {
    rect: fitRect(
      { ...rect, y: 0, width: PANEL.wide, height: room.height },
      room,
    ),
    before: rect,
  };
}

export function otherSide(place: PanelPlace, room: PanelRoom): PanelPlace {
  const far = Math.max(0, room.width - place.rect.width);
  return {
    ...place,
    rect: { ...place.rect, x: place.rect.x > far / 2 ? 0 : far },
  };
}

/** Where a dragged sheet settles; `dy` is how far down it went, in `ms`. */
export function sheetRelease({
  dy,
  ms,
  height,
  full,
}: {
  dy: number;
  ms: number;
  height: number;
  full: boolean;
}): "full" | "partial" | "away" {
  const flick = Math.abs(dy) / Math.max(1, ms) > 0.5;
  if (dy < 0) return full || flick || dy < -60 ? "full" : "partial";
  if (dy > height * 0.45 || (flick && dy > 0 && !full)) return "away";
  if (flick || dy > 60) return "partial";
  return full ? "full" : "partial";
}
