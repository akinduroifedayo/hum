import {
  type HomeAudience,
  type HomeDefault,
  type HomeDefaultWidget,
  type HomeLayout,
  homePinSettings,
  homeScreen,
  type MonitorPin,
  type MonitorSlot,
  monitorRefusal,
  parseSaveHomeDefault,
  type ReportAudience,
  SavedViewProblem,
  type SaveHomeDefault,
} from "@hum/session";
import type { createHomeDefaultsApi } from "../home-defaults-api.ts";
import { audienceKey } from "../reports/library/report-library-model.ts";

export type DefaultAuthorApi = Pick<
  ReturnType<typeof createHomeDefaultsApi>,
  "list" | "publish" | "withdraw"
>;

export const MAX_DEFAULT_SUMMARY = 200;

/** What the layout on show could publish. */
export interface DefaultSource {
  /** The layout's own name; empty for the original Home. */
  readonly name: string;
  readonly widgets: readonly HomeDefaultWidget[];
  /** Widgets of a kind the site can't be given. */
  readonly left: number;
  /** Widgets that haven't loaded, so what they show isn't known. */
  readonly unread: number;
}

interface ShownPin {
  id: string;
  slot: Pick<MonitorSlot<MonitorPin>, "value">;
}

/** The layout's saved views in reading order, through every tab, filtered as Home shows them now. */
export function defaultSourceOf(
  name: string,
  pins: readonly ShownPin[],
  layout: HomeLayout,
): DefaultSource {
  const { layout_id, design } = layout;
  const tabs: (string | null)[] =
    design.tabs.length > 0 ? design.tabs.map(({ id }) => id) : [null];
  const placed = tabs.flatMap(
    (tab_id) =>
      homeScreen(pins, layout, { layout_id, tab_id, folded: {} })?.groups ?? [],
  );
  const widgets: HomeDefaultWidget[] = [];
  let left = 0;
  let unread = 0;
  for (const { pin: shown, size, title } of placed.flatMap(
    (group) => group.widgets,
  )) {
    const data = shown.slot.value?.data;
    if (!data) {
      unread += 1;
      continue;
    }
    const { home } = data;
    const pin = "pin" in data ? data.pin : null;
    if (pin?.state !== "available") {
      left += 1;
      continue;
    }
    const look = { name: title ?? pin.name, size };
    widgets.push(
      pin.kind === "backlog"
        ? { kind: pin.kind, ...look, settings: homePinSettings(pin, home) }
        : { kind: pin.kind, ...look, settings: homePinSettings(pin, home) },
    );
  }
  return { name, widgets, left, unread };
}

/** The same audience as reports name it, for the words and choices they share. */
export function reportAudienceOf(audience: HomeAudience): ReportAudience {
  switch (audience.level) {
    case "team":
      return { kind: "crew", crew_id: audience.crew_id };
    case "role":
      return { kind: "role", role: audience.role };
    case "site":
      return { kind: "site" };
  }
}

export function homeAudienceOf(audience: ReportAudience): HomeAudience {
  switch (audience.kind) {
    case "crew":
      return { level: "team", crew_id: audience.crew_id };
    case "role":
      return { level: "role", role: audience.role };
    case "site":
      return { level: "site" };
  }
}

/** The other layouts for exactly this audience: its people have to pick one. */
export function tiedDefaults(
  defaults: readonly HomeDefault[],
  audience: HomeAudience,
  id: string,
): HomeDefault[] {
  const key = audienceKey(reportAudienceOf(audience));
  return defaults.filter(
    (each) =>
      each.id !== id && audienceKey(reportAudienceOf(each.audience)) === key,
  );
}

export interface DefaultDraft {
  readonly id: string;
  /** 0 until it is published. */
  readonly revision: number;
  readonly name: string;
  readonly summary: string;
  /** Fixed once published. */
  readonly audience: HomeAudience | null;
  /** The widgets it has now; null for a new one. */
  readonly kept: readonly HomeDefaultWidget[] | null;
  /** Whether the layout on show replaces `kept`. */
  readonly replace: boolean;
}

export type DefaultProblem =
  | "load"
  | "name"
  | "summary"
  | "audience"
  | "widgets"
  /** Published again elsewhere since it was opened here. */
  | "changed"
  | "withdraw_changed"
  /** Withdrawn elsewhere. */
  | "gone"
  /** An earlier try did publish it, with other settings. */
  | "landed"
  | "not_here"
  | "no_connection"
  | "failed";

export interface DefaultAuthorState {
  /** Null until read. */
  readonly defaults: readonly HomeDefault[] | null;
  readonly draft: DefaultDraft | null;
  readonly busy: boolean;
  readonly problem: DefaultProblem | null;
  /** The person can't publish here any more, so nothing is kept. */
  readonly closed: boolean;
}

const START: DefaultAuthorState = {
  defaults: null,
  draft: null,
  busy: false,
  problem: null,
  closed: false,
};

/** Whether the draft can't be published any more, only left. */
export const isStuck = (problem: DefaultProblem | null): boolean =>
  problem === "changed" || problem === "gone";

/** What publishing the draft would send. */
export const draftWidgets = (
  { kept, replace }: Pick<DefaultDraft, "kept" | "replace">,
  shown: readonly HomeDefaultWidget[],
): readonly HomeDefaultWidget[] => (kept && !replace ? kept : shown);

function bodyOf(
  { revision, name, summary, audience, ...draft }: DefaultDraft,
  shown: readonly HomeDefaultWidget[],
): { body: SaveHomeDefault } | { problem: DefaultProblem } {
  if (!audience) return { problem: "audience" };
  try {
    const widgets = draftWidgets(draft, shown);
    const given = { revision, name, summary, audience, widgets };
    return { body: parseSaveHomeDefault(given) };
  } catch (err) {
    if (!(err instanceof SavedViewProblem)) throw err;
    const { field } = err;
    return {
      problem: field === "name" || field === "summary" ? field : "widgets",
    };
  }
}

const sameLayout = (a: SaveHomeDefault, b: SaveHomeDefault): boolean => {
  const told = ({ name, summary, audience, widgets }: SaveHomeDefault) =>
    JSON.stringify([name, summary, audience, widgets]);
  return told(a) === told(b);
};

function problemOf(error: string): DefaultProblem {
  switch (error) {
    case "home_default_changed":
    case "home_default_audience_kept":
      return "changed";
    case "home_default_not_at_site":
      return "not_here";
    case "no_connection":
      return "no_connection";
    default:
      return "failed";
  }
}

/** One Admin's session over the site's published layouts. Nothing reaches anyone until `publish`. */
export function createDefaultAuthor({
  site,
  api,
  newId = () => crypto.randomUUID(),
}: {
  site: string;
  api: DefaultAuthorApi;
  newId?: () => string;
}) {
  const listeners = new Set<() => void>();
  let state = START;
  let disposed = false;
  const now = () => state;

  function set(change: Partial<DefaultAuthorState>) {
    if (disposed) return;
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  async function read(): Promise<"read" | "unread" | "closed"> {
    const res = await api.list(site);
    if (res.ok) {
      set({ defaults: res.value });
      return "read";
    }
    if (monitorRefusal(res.error.error).kind !== "lost") return "unread";
    set({ ...START, closed: true });
    return "closed";
  }

  const others = (id: string) =>
    (now().defaults ?? []).filter((each) => each.id !== id);

  return {
    current: now,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async load(): Promise<void> {
      if (state.busy || state.closed) return;
      set({ busy: true, problem: null });
      const answer = await read();
      if (answer !== "closed")
        set({ busy: false, problem: answer === "unread" ? "load" : null });
    },

    /** Starts a new layout, or changes to a published one. */
    open(from?: HomeDefault, name = "") {
      if (state.busy || state.closed) return;
      set({
        problem: null,
        draft: from
          ? {
              id: from.id,
              revision: from.revision,
              name: from.name,
              summary: from.summary,
              audience: from.audience,
              kept: from.widgets,
              replace: false,
            }
          : {
              id: newId(),
              revision: 0,
              name,
              summary: "",
              audience: null,
              kept: null,
              replace: false,
            },
      });
    },

    edit(
      change: Partial<
        Pick<DefaultDraft, "name" | "summary" | "audience" | "replace">
      >,
    ) {
      const { draft, busy, problem } = state;
      if (!draft || busy) return;
      set({
        draft: { ...draft, ...change },
        problem: isStuck(problem) ? problem : null,
      });
    },

    leave() {
      if (!state.busy) set({ draft: null, problem: null });
    },

    /** The layout as published; null when it couldn't be, with the problem shown. */
    async publish(
      shown: readonly HomeDefaultWidget[],
    ): Promise<HomeDefault | null> {
      const { draft } = state;
      if (!draft || state.busy || isStuck(state.problem)) return null;
      const sent = bodyOf(draft, shown);
      if ("problem" in sent) {
        set({ problem: sent.problem });
        return null;
      }
      set({ busy: true, problem: null });
      const res = await api.publish(site, draft.id, sent.body);
      if (res.ok) {
        const defaults = [...others(draft.id), res.value].sort((a, b) =>
          a.name.localeCompare(b.name),
        );
        set({ defaults, draft: null, busy: false });
        return res.value;
      }
      const { error } = res.error;
      const answer = await read();
      if (answer === "closed") return null;
      const landed =
        draft.revision === 0 && answer === "read"
          ? now().defaults?.find(({ id }) => id === draft.id)
          : undefined;
      if (landed && sameLayout(landed, sent.body)) {
        set({ draft: null, busy: false });
        return landed;
      }
      if (landed) {
        const { revision, audience } = landed;
        set({
          busy: false,
          problem: "landed",
          draft: { ...draft, revision, audience },
        });
        return null;
      }
      const gone = error === "not_found" && answer === "read";
      set({ busy: false, problem: gone ? "gone" : problemOf(error) });
      return null;
    },

    /** True once it is gone, whoever withdrew it. */
    async withdraw({
      id,
      revision,
    }: Pick<HomeDefault, "id" | "revision">): Promise<boolean> {
      if (state.busy || state.closed) return false;
      set({ busy: true, problem: null });
      const res = await api.withdraw(site, id, revision);
      if (!res.ok) {
        const answer = await read();
        if (answer === "closed") return false;
        const there = now().defaults?.some((each) => each.id === id);
        if (answer === "unread" || there) {
          const problem = problemOf(res.error.error);
          set({
            busy: false,
            problem: problem === "changed" ? "withdraw_changed" : problem,
          });
          return false;
        }
      }
      set({ defaults: others(id), busy: false });
      return true;
    },

    close() {
      disposed = true;
      listeners.clear();
    },
  };
}

export type DefaultAuthor = ReturnType<typeof createDefaultAuthor>;
