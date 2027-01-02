import { t } from "@hum/i18n/web";
import {
  type AskConversation,
  type AskDates,
  type AskDraft,
  type AskFilterSource,
  type AskReader,
  type AskScope,
  type AskState,
  askBacklogScope,
  askCopy,
  askDatesOf,
  askGroupFilter,
  askHasFilters,
  askSelectionQuestions,
  type BacklogChangeAnswer,
  type BacklogFilters,
  type BacklogView,
  cites,
  currentSite,
  type FirstWeekQuestion,
  type FirstWeekStep,
  firstWeekQuestions,
  type MonitorContext,
  type MonitorPin,
  openingBacklogView,
  type ReportPick,
  type ReportResult,
  type Session,
} from "@hum/session";
import type { BacklogRange } from "../backlog-api.ts";
import type { Board } from "../requests/TriagePage.tsx";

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

/** The Backlog report's jobs as filtered, on the two dates its change shows. */
export const backlogChangeScope = (
  { from, to }: BacklogRange,
  filters: BacklogFilters,
  view: Pick<BacklogView, "listed" | "presentation"> = openingBacklogView,
): AskScope => askBacklogScope({ ...view, filters }, { from, to });

/**
 * What the Backlog report's own list is asked on: the dates it was opened with
 * from Home, else now, compared with the date its change shows.
 */
export function backlogAskDates({
  range,
  answer,
}: {
  range: BacklogRange | null;
  answer: BacklogChangeAnswer | null;
}): AskDates {
  if (range) return { from: range.from, to: range.to };
  return {
    from: answer?.before.state === "available" ? answer.before.as_of : null,
  };
}

/** The change Home shows, on its two dates, or Home as it stands without one. */
export const homeChangeScope = (
  change: Pick<MonitorContext, "filters" | "from" | "to"> | null,
): AskScope =>
  change
    ? {
        source: "home",
        filters: change.filters,
        from: change.from,
        to: change.to,
      }
    : wholeSiteScope("home");

/**
 * A chart's filters and the times its figures were counted at. Null where Ask
 * Hum can't take on all of them, the chosen group included: it answers about
 * Backlog jobs alone.
 */
export function chartAskScope(
  source: "home" | "reports",
  result: ReportResult,
  choice: ReportPick | null = null,
): AskScope | null {
  if (result.source !== "backlog" || result.chart.calculation) return null;
  if (result.period && result.period.dates.state !== "dated") return null;
  const chosen = choice && askGroupFilter(choice, result.chart.filters);
  if (choice && !chosen) return null;
  return {
    source,
    filters: { ...result.chart.filters, ...chosen },
    ...askDatesOf(result),
  };
}

/** Where the chart was on show when the person asked. */
export type ChartOrigin =
  | { kind: "report"; report: string; chart: string }
  | { kind: "run"; run: string; chart: string }
  | {
      kind: "pin";
      pin: string;
      /** The person's own name for the pin, when they gave it one. */
      title: string | null;
      /** The published chart it showed. The same pin can be given another. */
      source: LinkedChart | null;
    };

export interface LinkedChart {
  report: string;
  chart: string;
}

/** The published chart a pin shows; null for a widget or a saved view. */
export const linkedChart = (shown: MonitorPin): LinkedChart | null =>
  "report_pin" in shown
    ? { report: shown.report_pin.report_id, chart: shown.report_pin.chart_id }
    : null;

export const pinOrigin = (
  pin: string,
  shown: MonitorPin,
  title: string | null,
): ChartOrigin => ({ kind: "pin", pin, title, source: linkedChart(shown) });

/** What a conversation started from: one chart, or a page or record without. */
export interface AskStart {
  origin: ChartOrigin | null;
  scope: AskScope;
}

export interface AskedChart extends AskStart {
  origin: ChartOrigin;
}

/** What is on screen as Ask Hum tells pages, boards and records apart. */
export function askPlace({
  page,
  board,
  reportView,
  orderId,
  assetId,
}: {
  page: string;
  board: Board;
  reportView: string;
  orderId: string | null;
  assetId: string | null;
}): string {
  if (page === "work-orders")
    return JSON.stringify([
      page,
      board,
      board === "work_orders" ? orderId : null,
    ]);
  if (page === "reports") return JSON.stringify([page, reportView]);
  return JSON.stringify([page, page === "assets" ? assetId : null]);
}

/** When an answer was checked: any change here needs another check. */
export interface AskMoment {
  session: Session;
  place: string;
  online: boolean;
}

/**
 * Holds back what the server verified for an earlier moment. `arrive` runs
 * before the browser paints; until it has, `read` gives nothing protected.
 */
export function askGate(talk: AskConversation) {
  let checked: AskMoment | null = null;
  const current = (now: AskMoment) =>
    checked !== null &&
    checked.session === now.session &&
    checked.place === now.place &&
    checked.online === now.online;
  return {
    read(now: AskMoment): AskState {
      const state = talk.read();
      if (state.kind === "closed") return state;
      if (!now.online) return { kind: "unverified", view: state.view };
      return state.kind !== "ready" || current(now)
        ? state
        : { kind: "checking", view: state.view };
    },
    arrive(now: AskMoment): void {
      if (current(now)) return;
      checked = now;
      if (now.online) talk.recheck();
    },
  };
}

/** What the page on screen is about: its open record, else its whole list. */
export function askContext({
  page,
  board,
  orderId,
  assetId,
  backlog,
}: {
  page: string;
  /** The Work board showing: only `work_orders` shows the open work order. */
  board: Board;
  orderId: string | null;
  assetId: string | null;
  /** The Backlog report's filters and dates, while it is showing. */
  backlog: Omit<Extract<AskScope, { source: "backlog" }>, "source"> | null;
}): AskScope {
  if (page === "work-orders" && board === "work_orders" && orderId)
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
      a.to === b.to &&
      (a.source === "backlog" ? a.listed : undefined) ===
        (b.source === "backlog" ? b.listed : undefined) &&
      a.filters.asset === b.filters.asset &&
      a.filters.location === b.filters.location &&
      a.filters.priority === b.filters.priority &&
      a.filters.assignee === b.filters.assignee
    );
  return !("filters" in b) && a.source === b.source && a.id === b.id;
}

/** Two charts with the same filters and dates are still two subjects. */
export const sameStart = (a: AskStart, b: AskStart): boolean =>
  JSON.stringify(a.origin) === JSON.stringify(b.origin) &&
  sameScope(a.scope, b.scope);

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
  next?: FirstWeekStep | null,
): AskStarter[] {
  if (scope.source === "first_week" && next === "pms")
    return Object.values(firstWeekQuestions)
      .filter((text) => text !== asked)
      .map((text) => ({ text }));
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
          ...(scope.source === "backlog"
            ? [
                { text: askSelectionQuestions.inspect },
                ...(askHasFilters(scope)
                  ? [{ text: askSelectionQuestions.clear }]
                  : []),
              ]
            : []),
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

/** A checked citation or a draft's source, including across a leave prompt. */
export type Asked = { talk: AskConversation } & (
  | { orderId: string; review: AskReview | null; source?: never }
  | {
      orderId: null;
      review: null;
      source: { kind: FirstWeekQuestion; id: string };
    }
);

/** What holds in the shell at this moment. */
export interface AskNow {
  talk: AskConversation;
  online: boolean;
  mayDraft: boolean;
}

/** Whether `asked` could open now, before asking the server. */
export const mayOpenAsked = (asked: Asked, now: AskNow): boolean =>
  now.online &&
  now.talk === asked.talk &&
  asked.talk.read().kind !== "closed" &&
  (asked.review === null || now.mayDraft);

/**
 * Whether what a leave prompt held back may still open. Access can go while the
 * prompt waits, so the server is asked again before any edits are dropped.
 */
export async function askedStillStands(
  asked: Asked,
  now: () => AskNow,
): Promise<boolean> {
  if (!mayOpenAsked(asked, now())) return false;
  const { review } = asked;
  const supported = await asked.talk.confirm((answer) =>
    review
      ? answer.kind === "draft" && sameDraft(answer.draft, review.draft)
      : asked.source
        ? cites(answer, asked.source.id, asked.source.kind)
        : cites(answer, asked.orderId),
  );
  return supported && mayOpenAsked(asked, now());
}

/** Why `asked` didn't open. Null for another reader, who never asked for it. */
export function askedRefusal(asked: Asked, now: AskNow): string | null {
  const state = asked.talk.read();
  if (state.kind === "closed")
    return state.ended ? askCopy.ended[state.ended] : null;
  if (now.talk !== asked.talk) return null;
  if (!now.online || state.kind !== "ready") return askCopy.unverified;
  if (asked.source) return t("web.ask.sourceGone");
  return asked.review ? t("web.ask.draftGone") : t("web.ask.citationGone");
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

/**
 * What the conversation is about now: what it started from, until its filters
 * are cleared. Then it is about the list alone, and no longer its chart.
 */
export function aboutNow(
  talk: AskConversation,
  about: AskStart | null,
): AskStart | null {
  const now = talk.subject();
  return now && about && !sameScope(now.scope, about.scope)
    ? { origin: null, scope: now.scope }
    : about;
}

/**
 * A page's own shortcut. `about` is what the conversation started from, known
 * even while a check withholds it, so a shortcut never drops a thread about
 * the same thing.
 */
export function openAsk(
  talk: AskConversation,
  about: AskStart | null,
  next: AskStart,
  start: (next: AskStart) => void,
): void {
  const now = talk.read();
  const held = aboutNow(talk, about);
  if (now.kind === "closed" || !held || !sameStart(held, next)) start(next);
  else if (now.view === "minimized") talk.restore();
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
  // Under a finger the header is five 44px targets beside the title.
  minWidth: 352,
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
