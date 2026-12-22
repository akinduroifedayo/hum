import { t } from "@hum/i18n/mobile";
import {
  type AskDraft,
  type AskFilterSource,
  type AskReader,
  type AskScope,
  type AskState,
  type AskView,
  askConversation,
  askCopy,
  askScopeText,
  type BacklogFilters,
  openingBacklogView,
  type WorkOrderDraft,
} from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import { chip, largeTextScale } from "../shell/layout.ts";

const CLOSED: AskState = { kind: "closed", ended: null };

/** The whole site as seen from Home, Reports or Backlog. */
export const askWholeSite = (
  source: AskFilterSource,
  from: string | null = null,
): AskScope => ({
  source,
  filters: openingBacklogView.filters,
  from,
});

/** What the page on top is about: a job covers a report, which covers a tab. */
export function askScopeHere({
  order,
  report,
  filters,
  asset,
}: {
  order: string | null;
  report: "backlog" | "reports" | null;
  /** The report's own filters, once it has any. */
  filters: BacklogFilters | undefined;
  asset: string | null;
}): AskScope {
  if (order !== null) return { source: "work_order", id: order };
  if (report !== null) {
    return filters
      ? { source: report, filters, from: null }
      : askWholeSite(report);
  }
  return asset === null ? askWholeSite("home") : { source: "asset", id: asset };
}

export function sameAskScope(a: AskScope, b: AskScope): boolean {
  if ("id" in a || "id" in b)
    return (
      "id" in a &&
      "id" in b &&
      a.source === b.source &&
      a.id.toLowerCase() === b.id.toLowerCase()
    );
  return (
    a.source === b.source &&
    a.from === b.from &&
    a.filters.asset === b.filters.asset &&
    a.filters.location === b.filters.location &&
    a.filters.priority === b.filters.priority &&
    a.filters.assignee === b.filters.assignee
  );
}

/** Changes with the account, the site or the roles held there. */
export const askReaderOf = (
  personId: string,
  siteId: string,
  held: readonly string[],
): AskReader => ({
  key: JSON.stringify([personId, siteId, [...held].sort()]),
  siteId,
});

export interface AskReview {
  draft: AskDraft;
  /** The key of the reader it was opened for. */
  reader: string;
  /** Call once the person has saved it: the thread then drops the draft. */
  saved: () => void;
}

/** False once the reader, their right to plan work or their access changed. */
export function askReviewStands(
  review: AskReview,
  now: { reader: string; state: AskState; mayDraft: boolean } | null,
): boolean {
  if (!now?.mayDraft || now.reader !== review.reader) return false;
  return !(
    now.state.kind === "closed" &&
    (now.state.ended === "changed" || now.state.ended === "no_access")
  );
}

/** Where the create form starts. An asset this phone lacks is left to pick. */
export const askOrderDraft = (
  draft: AskDraft,
  assets: readonly { id: string }[],
): Partial<WorkOrderDraft> => ({
  on: draft.asset_id ? "asset" : "location",
  asset_id: assets.some(({ id }) => id === draft.asset_id)
    ? draft.asset_id
    : null,
  location_id: draft.location_id,
  title: draft.title,
});

/** Where the conversation shows: its sheet, the restore strip or nowhere. */
export type AskPlace = "sheet" | "strip" | null;

export type AskSession = ReturnType<typeof askSession>;

export function askSession(options: Parameters<typeof askConversation>[0]) {
  const conversation = askConversation(options);
  let reader: AskReader | null = null;
  let lastView: AskView = "open";
  // Moves on whenever a draft's index could name another turn.
  let epoch = 0;
  let savedDraft: number | null = null;

  const settle = () => {
    const state = conversation.read();
    if (state.kind === "closed") {
      savedDraft = null;
      return;
    }
    lastView = state.view;
    if (savedDraft === null || state.kind !== "ready" || state.view !== "open")
      return;
    const index = savedDraft;
    savedDraft = null;
    conversation.removeDraft(index);
  };
  conversation.subscribe(settle);

  const start = (scope: AskScope) => {
    epoch += 1;
    savedDraft = null;
    conversation.start(scope);
  };
  const end = () => {
    epoch += 1;
    conversation.end();
  };

  return {
    subscribe: conversation.subscribe,
    version: conversation.version,
    setReader(next: AskReader | null) {
      if (reader?.key !== next?.key) epoch += 1;
      reader = next;
      conversation.setReader(next);
    },
    /** Closed to anyone but the reader it was opened for, before any effect runs. */
    readFor: (key: string | null): AskState =>
      key !== null && reader?.key === key ? conversation.read() : CLOSED,
    placeOf(state: AskState): AskPlace {
      const view =
        state.kind !== "closed"
          ? state.view
          : state.ended === null
            ? null
            : lastView;
      return view === null ? null : view === "open" ? "sheet" : "strip";
    },
    start,
    /** The header button: back to the open conversation, or a new one here. */
    open(scope: AskScope) {
      if (conversation.read().kind === "closed") start(scope);
      else conversation.restore();
    },
    ask(question: string): boolean {
      const asked = conversation.ask(question);
      if (asked) epoch += 1;
      return asked;
    },
    restore: conversation.restore,
    recheck: conversation.recheck,
    end,
    /** Puts the sheet away: kept as the strip once something was asked. */
    leave() {
      const state = conversation.read();
      if (
        state.kind === "closed" ||
        (state.kind === "ready" && state.turns.length === 0)
      )
        end();
      else conversation.minimize();
    },
    follow: conversation.followCitation,
    async review(index: number): Promise<AskReview | null> {
      const mine = epoch;
      const draft = await conversation.reviewDraft(index);
      if (draft === null || reader === null || mine !== epoch) return null;
      conversation.minimize();
      return {
        draft,
        reader: reader.key,
        saved() {
          if (mine !== epoch) return;
          savedDraft = index;
          settle();
        },
      };
    },
    reject(index: number) {
      if (conversation.removeDraft(index)) epoch += 1;
    },
  };
}

/** The strip's words: the original context only once it has been checked. */
export function askRestoreText(state: AskState): string {
  if (state.kind === "ready")
    return t("mobile.ask.restore", {
      scope: askScopeText(state.scope, state.names),
    });
  return state.kind === "closed" && state.ended !== null
    ? askCopy.ended[state.ended]
    : t("mobile.ask.restoreHidden");
}

/** Offered where the page shown isn't what the conversation is about. */
export function askSwitchText(state: AskState, here: AskScope): string | null {
  if (state.kind !== "ready" || sameAskScope(state.scope, here)) return null;
  if (here.source === "work_order") return t("mobile.ask.aboutJob");
  return here.source === "asset"
    ? t("mobile.ask.aboutAsset")
    : t("mobile.ask.aboutPage");
}

export interface AskStarter {
  label: string;
  question: string;
  /** Fills the question box for the person to finish, instead of asking. */
  fills: boolean;
}

/** Only questions `readAskQuestion` can read in this scope. */
export function askStarters(scope: AskScope, mayDraft: boolean): AskStarter[] {
  const asks = (question: string): AskStarter => ({
    label: question,
    question,
    fills: false,
  });
  if (!("id" in scope))
    return [
      asks(t("mobile.ask.starter.jobs")),
      asks(t("mobile.ask.starter.p1")),
      asks(t("mobile.ask.starter.priority")),
    ];
  return [
    asks(t("mobile.ask.starter.assetJobs")),
    asks(t("mobile.ask.starter.assetP1")),
    ...(scope.source === "work_order" && mayDraft
      ? [
          {
            label: t("mobile.ask.starter.draft"),
            question: t("mobile.ask.starter.draftFill"),
            fills: true,
          },
        ]
      : []),
  ];
}

/** Rows an answer shows before `Show all`. */
export const ASK_ROWS = 4;

/** The header button's height, and its width with the icon alone. */
export const askTriggerSize = chip.height;

const narrowest: Record<NativePlatform, number> = {
  ios: 375,
  android: 360,
};

/** The icon alone where the words would crowd the site, sync, Scan or Add. */
export const askTriggerCompact = ({
  platform,
  fontScale,
  windowWidth,
  crowded,
}: {
  platform: NativePlatform;
  fontScale: number;
  windowWidth: number;
  /** The bar also shows the sync pill or its own Add. */
  crowded: boolean;
}): boolean =>
  crowded || fontScale >= largeTextScale || windowWidth < narrowest[platform];
