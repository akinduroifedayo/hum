import { t } from "@hum/i18n/mobile";
import {
  type AskDraft,
  type AskFilterSource,
  type AskOutcome,
  type AskReader,
  type AskRequest,
  type AskScope,
  type AskSource,
  type AskState,
  type AskView,
  askBacklogScope,
  askConversation,
  askCopy,
  askHasFilters,
  askScopeText,
  askSelectionQuestions,
  type BacklogFilters,
  type BacklogView,
  cites,
  type FirstWeekQuestion,
  type FirstWeekStep,
  firstWeekQuestions,
  openingBacklogView,
  type WorkOrderDraft,
} from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import type { BacklogRange } from "../backlog/api.ts";
import { chip, largeTextScale } from "../shell/layout.ts";

const CLOSED: AskState = { kind: "closed", ended: null };

/** The whole site as seen from Home, Reports or Backlog, now or on the dates shown. */
export const askWholeSite = (
  source: AskFilterSource,
  dates: BacklogRange | null = null,
): AskScope => ({
  source,
  filters: openingBacklogView.filters,
  ...(dates ? { from: dates.from, to: dates.to } : { from: null }),
});

/** The Backlog report's jobs as filtered, on the two dates its change shows. */
export const askBacklogChange = (
  { from, to }: BacklogRange,
  filters: BacklogFilters,
  view: Pick<BacklogView, "listed" | "presentation"> = openingBacklogView,
) => askBacklogScope({ ...view, filters }, { from, to });

/**
 * What the page on top is about: a job covers a PM, which covers a report,
 * which covers a tab. A PM is asked about as its asset.
 */
export function askScopeHere({
  order,
  pmAsset = null,
  report,
  backlog,
  filters,
  asset,
}: {
  order: string | null;
  /** The asset of the PM on screen; a route has none. */
  pmAsset?: string | null;
  report: "backlog" | "reports" | null;
  backlog?: Extract<AskScope, { source: "backlog" }> | undefined;
  /** The report's own filters, once it has any. */
  filters: BacklogFilters | undefined;
  asset: string | null;
}): AskScope {
  if (order !== null) return { source: "work_order", id: order };
  if (pmAsset !== null) return { source: "asset", id: pmAsset };
  if (report === "backlog" && backlog) return backlog;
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
    a.to === b.to &&
    (a.source === "backlog" ? a.listed : undefined) ===
      (b.source === "backlog" ? b.listed : undefined) &&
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

/** How long a cited job may take to reach this phone before its row says so. */
export const CITED_WAIT_MS = 12_000;

/** Whether an answer now shown lists the job. */
export const askCites = (state: AskState, orderId: string): boolean =>
  state.kind === "ready" &&
  state.turns.some(
    ({ answer }) =>
      answer.kind === "jobs" &&
      answer.orders.some((order) => order.id === orderId),
  );

export function askSession(options: Parameters<typeof askConversation>[0]) {
  const listeners = new Set<() => void>();
  let covered = false;
  let covers = 0;
  let sends = 0;
  let access: string | null = null;
  let primed: { request: string; outcome: AskOutcome } | null = null;
  let probing = false;
  let probeAgain = false;
  const conversation = askConversation({
    ...options,
    async ask(siteId, request) {
      covered = false;
      sends += 1;
      const mine = sends;
      const known =
        primed?.request === JSON.stringify(request) ? primed.outcome : null;
      primed = null;
      const outcome = known ?? (await options.ask(siteId, request));
      if (mine === sends && outcome.state === "ready") access = outcome.access;
      return outcome;
    },
  });
  let reader: AskReader | null = null;
  let source: AskSource | null = null;
  /** What the page shown is about, and what the conversation is about. */
  let page: AskScope | null = null;
  let about: AskScope | null = null;
  let lastView: AskView = "open";
  let draftIndexGeneration = 0;
  let savedDraft: number | null = null;
  let unasked = false;
  /** What the conversation was when a cited job's check just passed. */
  let followed: number | null = null;

  const settle = () => {
    const state = conversation.read();
    if (state.kind === "closed") {
      savedDraft = null;
      if (state.ended !== null) unasked = false;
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

  const start = (scope: AskScope, from: AskSource | null = null) => {
    draftIndexGeneration += 1;
    savedDraft = null;
    unasked = true;
    source = from;
    about = scope;
    conversation.start(scope, from);
  };
  const end = () => {
    draftIndexGeneration += 1;
    conversation.end();
  };

  const read = (): AskState => {
    const state = conversation.read();
    return covered && state.kind === "ready"
      ? { kind: "checking", view: state.view }
      : state;
  };

  /** Asks the server again behind the answers shown; only a different reply replaces them. */
  const probe = async (): Promise<void> => {
    const state = conversation.read();
    if (reader === null || covered || state.kind !== "ready") return;
    const request: AskRequest = {
      scope: state.scope,
      access,
      questions: state.turns.map(({ question }) => question),
    };
    const mine = sends;
    const from = source;
    let outcome: AskOutcome;
    let sourceNames: string[] = [];
    try {
      outcome = await options.ask(reader.siteId, request);
      if (outcome.state === "ready" && from) {
        const opened = await from();
        if (opened.state === "open") sourceNames = opened.names;
        else outcome = opened;
      }
    } catch {
      outcome = { state: "unverified" };
    }
    if (mine !== sends || covered || conversation.read().kind !== "ready")
      return;
    const same =
      outcome.state === "ready" &&
      JSON.stringify([[...sourceNames, ...outcome.names], outcome.answers]) ===
        JSON.stringify([state.names, state.turns.map(({ answer }) => answer)]);
    if (same) return;
    primed = { request: JSON.stringify(request), outcome };
    conversation.recheck();
  };

  const settled = () =>
    new Promise<void>((done) => {
      if (conversation.read().kind !== "checking") {
        done();
        return;
      }
      const stop = conversation.subscribe(() => {
        if (conversation.read().kind === "checking") return;
        stop();
        done();
      });
    });

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      const stop = conversation.subscribe(listener);
      return () => {
        listeners.delete(listener);
        stop();
      };
    },
    version: () => conversation.version() + covers,
    setReader(next: AskReader | null) {
      if (reader?.key !== next?.key) {
        draftIndexGeneration += 1;
        unasked = false;
      }
      reader = next;
      conversation.setReader(next);
    },
    /** Closed to anyone but the reader it was opened for, before any effect runs. */
    readFor: (key: string | null): AskState =>
      key !== null && reader?.key === key ? read() : CLOSED,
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
    /** Call with what the page shown is about. */
    pageIs(here: AskScope) {
      page = here;
    },
    /** Asked from the first week's list, or about it. */
    forFirstWeek: () =>
      page?.source === "first_week" || about?.source === "first_week",
    /** The list has gone. Leave unrelated conversations alone. */
    endFirstWeek() {
      if (about?.source !== "first_week") return;
      about = null;
      end();
    },
    /** An empty conversation about the same thing, checked the same way. */
    startOver() {
      const state = conversation.read();
      if (state.kind === "ready") start(state.scope, source);
    },
    /** The header button: back to the open conversation, or a new one here. */
    open(scope: AskScope) {
      if (conversation.read().kind === "closed") start(scope);
      else conversation.restore();
    },
    ask(question: string): boolean {
      const asked = conversation.ask(question);
      if (asked) {
        draftIndexGeneration += 1;
        unasked = false;
        // Clearing the filters leaves the chart it started from behind.
        const now = conversation.subject();
        source = now?.source ?? null;
        about = now?.scope ?? null;
      }
      return asked;
    },
    /** Whether this conversation, or the last one, was left before a question. */
    unasked: () => unasked,
    restore: conversation.restore,
    recheck: conversation.recheck,
    /** After a sync: checks access, sources and AI settings without a flicker. */
    synced() {
      if (conversation.read().kind === "unverified") {
        conversation.recheck();
        return;
      }
      if (probing) {
        probeAgain = true;
        return;
      }
      probing = true;
      void (async () => {
        do {
          probeAgain = false;
          await probe();
        } while (probeAgain);
        probing = false;
      })();
    },
    /** Hides what is shown until the next check, as the app leaves the screen. */
    cover() {
      if (covered || conversation.read().kind === "closed") return;
      covered = true;
      covers += 1;
      for (const listener of listeners) listener();
    },
    /** Checks live that the job is still cited, and leaves the sheet open. */
    async cites(orderId: string): Promise<boolean> {
      await probe();
      await settled();
      return askCites(conversation.read(), orderId);
    },
    end,
    /** Puts the sheet away: kept as the strip once something was asked. */
    leave() {
      const state = conversation.read();
      if (
        state.kind === "closed" ||
        (state.kind === "ready" && state.turns.length === 0) ||
        (unasked && about?.source === "first_week")
      )
        end();
      else if (followed === conversation.version())
        conversation.minimizeChecked();
      else conversation.minimize();
    },
    /** Whether a record may still be opened from here: cited, asked again now. */
    async follow(id: string, kind?: FirstWeekQuestion): Promise<boolean> {
      const isOpen = () => {
        const state = conversation.read();
        return state.kind === "ready" && state.view === "open";
      };
      const cited =
        isOpen() &&
        (await conversation.confirm((answer) => cites(answer, id, kind))) &&
        isOpen();
      if (cited) followed = conversation.version();
      return cited;
    },
    async review(index: number): Promise<AskReview | null> {
      const reviewGeneration = draftIndexGeneration;
      const draft = await conversation.reviewDraft(index);
      if (
        draft === null ||
        reader === null ||
        reviewGeneration !== draftIndexGeneration
      )
        return null;
      return {
        draft,
        reader: reader.key,
        saved() {
          if (reviewGeneration !== draftIndexGeneration) return;
          savedDraft = index;
          settle();
        },
      };
    },
    reject(index: number) {
      if (conversation.removeDraft(index)) draftIndexGeneration += 1;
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

const STEP_STARTERS: Record<Exclude<FirstWeekStep, "pms">, AskQuestionKey[]> = {
  data: ["jobs", "priority"],
  labels: ["p1", "jobs"],
  people: ["priority", "p1p2", "jobs"],
  close: ["jobs", "p1", "p1p2", "priority"],
  report: ["priority", "jobs"],
};
type AskQuestionKey = "jobs" | "p1" | "p1p2" | "priority";

/**
 * Only questions `readAskQuestion` can read in this scope. From the first
 * week's list they fit its next `step`, where there is one.
 */
export function askStarters(
  scope: AskScope,
  mayDraft: boolean,
  step: FirstWeekStep | null = null,
): AskStarter[] {
  const asks = (question: string): AskStarter => ({
    label: question,
    question,
    fills: false,
  });
  if (!("id" in scope)) {
    const words = {
      jobs: t("mobile.ask.starter.jobs"),
      p1: t("mobile.ask.starter.p1"),
      p1p2: t("mobile.ask.starter.p1p2"),
      priority: t("mobile.ask.starter.priority"),
    };
    if (scope.source === "first_week" && step) {
      if (step === "pms") return Object.values(firstWeekQuestions).map(asks);
      return STEP_STARTERS[step].map((key) => asks(words[key]));
    }
    return [
      words.jobs,
      words.p1,
      words.priority,
      ...(scope.source === "backlog"
        ? [
            askSelectionQuestions.inspect,
            ...(askHasFilters(scope) ? [askSelectionQuestions.clear] : []),
          ]
        : []),
    ].map(asks);
  }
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
