import {
  type HomeChoice,
  type HomeDefaultCard,
  type HomeLayoutNames,
  type HomeOpening,
  type HomeStartAnswer,
  type MonitorRead,
  monitorRefusal,
  openHome,
  openingBacklogView,
  type StartingHomeLayout,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { ComplianceApi } from "../pm-compliance/api.ts";
import type { ArrangeLoss } from "./arrange.ts";
import type { HomeDefaultsApi } from "./defaults-api.ts";
import type { HomeLayoutApi } from "./layout-api.ts";
import {
  createPublishedBoard,
  type PublishedBoard,
} from "./published-board.ts";

export type StartProblem =
  | "failed"
  /** Withdrawn, removed, or no longer for this person. */
  | "gone"
  /** Published again since the person last saw it. */
  | "changed"
  /** The shared start changed, but this phone still has its own. */
  | "phone_kept";

interface Opened {
  start: HomeStartAnswer;
  names: HomeLayoutNames;
}

export interface PhoneStartState {
  status: "loading" | "ready" | "failed" | "lost";
  opened: Opened | null;
  /** What Home opens with on this phone. */
  shown: HomeOpening | null;
  /** The published layout in `shown`. */
  board: PublishedBoard | null;
  preview: PublishedBoard | null;
  busy: boolean;
  problem: StartProblem | null;
}

export interface PhoneStartApi {
  defaults: HomeDefaultsApi;
  layouts: Pick<HomeLayoutApi, "names" | "startPhone">;
  summary: ComplianceApi["summary"];
}

type Refused = Exclude<Answer<unknown, { error: string }>, { kind: "ok" }>;

/** Whether Home shows the person's own widgets, rather than a published layout. */
export const showsOwnHome = ({
  status,
  shown,
}: Pick<PhoneStartState, "status" | "shown">): boolean =>
  shown
    ? shown.kind === "own" || shown.kind === "role"
    : status === "failed" || status === "lost";

/** How Home opens on this phone for one person at one site, and the ways to change it. */
export function createPhoneStart({
  siteId,
  api,
  may,
  onLost,
  onChanged,
}: {
  siteId: string;
  api: PhoneStartApi;
  /** Whether the person may still open Home here, asked before each preview and save. */
  may: () => boolean;
  onLost: (error: ArrangeLoss) => void;
  /** A save landed, so another of the person's own layouts may show. */
  onChanged: () => void;
}) {
  let state: PhoneStartState = {
    status: "loading",
    opened: null,
    shown: null,
    board: null,
    preview: null,
    busy: false,
    problem: null,
  };
  let closed = false;
  let turn = 0;
  const listeners = new Set<() => void>();
  const ended = () => closed || state.status === "lost";

  function show(next: Partial<PhoneStartState>) {
    if (closed) return;
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function dropBoards() {
    state.board?.close();
    state.preview?.close();
  }

  function end(error: ArrangeLoss | null) {
    if (ended()) return;
    dropBoards();
    show({
      status: "lost",
      opened: null,
      shown: null,
      board: null,
      preview: null,
      busy: false,
      problem: null,
    });
    if (error) onLost(error);
  }

  /** What a refusal means; null when it ended the session. */
  function refusal(answer: Refused): StartProblem | null {
    if (answer.kind === "unreachable") return "failed";
    const { error } = answer.error;
    if (error === "home_default_changed") return "changed";
    const meaning = monitorRefusal(error);
    if (meaning.kind === "failed") return "failed";
    if (meaning.loss === "access") return "gone";
    end(error === "signed_out" ? "signed_out" : "session_ended");
    return null;
  }

  const reading = <T>(answer: Answer<T, { error: string }>): MonitorRead<T> =>
    answer.kind === "ok"
      ? {
          kind: "ok",
          value: {
            site_id: siteId,
            as_of: new Date().toISOString(),
            filters: openingBacklogView.filters,
            data: answer.value,
          },
        }
      : monitorRefusal(
          answer.kind === "refused" ? answer.error.error : "no_connection",
        );

  const boardFor = (id: string): PublishedBoard =>
    createPublishedBoard({
      id,
      reads: {
        layout: async (wanted) => reading(await api.defaults.preview(wanted)),
        compliance: async ({ range, filters }) =>
          reading(await api.summary(range, filters)),
      },
      onLost: (loss) => {
        if (loss === "session") end("session_ended");
        else void load();
      },
    });

  /** The board already open for this layout, read again when it was republished. */
  function keptBoard(
    board: PublishedBoard | null,
    card: HomeDefaultCard | undefined,
  ): PublishedBoard | null {
    if (board && board.id !== card?.id) board.close();
    if (!card) return null;
    if (board?.id !== card.id) return boardFor(card.id);
    const seen = board.state().layout.value?.data.revision;
    if (seen !== undefined && seen !== card.revision) void board.refresh();
    return board;
  }

  function apply(opened: Opened) {
    if (ended()) return;
    const { start, names } = opened;
    const shown = openHome(start.start, names, null, "phone");
    const { preview } = state;
    const previewed = start.defaults.find(({ id }) => id === preview?.id);
    show({
      status: "ready",
      opened,
      shown,
      board: keptBoard(
        state.board,
        shown.kind === "default" ? shown.default : undefined,
      ),
      preview: keptBoard(preview, previewed),
      problem: preview && !previewed ? "gone" : state.problem,
    });
  }

  function unread(answer: Refused): null {
    const problem = refusal(answer);
    if (problem === "gone") end(null);
    else if (problem) show({ status: "failed" });
    return null;
  }

  async function read(): Promise<Opened | null> {
    turn += 1;
    const mine = turn;
    const [start, names] = await Promise.all([
      api.defaults.start(),
      api.layouts.names(),
    ]);
    if (ended() || mine !== turn) return null;
    if (start.kind !== "ok") return unread(start);
    if (names.kind !== "ok") return unread(names);
    const opened = { start: start.value, names: names.value };
    apply(opened);
    return opened;
  }

  async function load(): Promise<void> {
    if (ended() || state.busy) return;
    if (!state.opened) show({ status: "loading" });
    await read();
  }

  /** Reads the person's rights and choices again, then makes one change to them. */
  async function change(
    make: (now: Opened) => Promise<Opened | StartProblem | null>,
  ): Promise<boolean> {
    if (ended() || state.busy || !state.opened || !may()) return false;
    show({ busy: true, problem: null });
    const now = await read();
    if (ended()) return false;
    if (!may()) {
      show({ busy: false });
      return false;
    }
    const result = now ? await make(now) : "failed";
    if (ended()) return false;
    if (result !== null && typeof result === "object") {
      state.preview?.close();
      show({ busy: false, preview: null, problem: null });
      apply(result);
      onChanged();
      return true;
    }
    show({ busy: false, problem: result });
    if (result === "gone" || result === "changed") await read();
    return false;
  }

  /** A phone's own start would hide the choice, so it goes once the choice is saved. */
  const adopt = (choice: HomeChoice) =>
    change(async ({ start, names }) => {
      if (choice.kind === "default") {
        const card = start.defaults.find(({ id }) => id === choice.id);
        if (!card) return "gone";
        if (card.revision !== choice.revision) return "changed";
      }
      const chosen = await api.defaults.choose(choice);
      if (chosen.kind !== "ok") return refusal(chosen);
      if (names.phone_starting === null) return { start: chosen.value, names };
      const shared = await api.layouts.startPhone(null);
      if (shared.kind === "ok")
        return { start: chosen.value, names: shared.value };
      apply({ start: chosen.value, names });
      return refusal(shared) && "phone_kept";
    });

  return {
    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    /** As `load`, and reads the published widgets on screen again. */
    async refresh(): Promise<void> {
      await Promise.all([
        load(),
        state.board?.refresh(),
        state.preview?.refresh(),
      ]);
    },
    /** Shows a published layout without choosing it; null closes the preview. */
    preview(id: string | null): void {
      if (ended() || state.busy || !may()) return;
      const card = state.opened?.start.defaults.find((each) => each.id === id);
      state.preview?.close();
      show({ preview: card ? boardFor(card.id) : null, problem: null });
    },
    /** Opens a published layout on every device, at the revision the person saw. */
    use(card: HomeDefaultCard): Promise<boolean> {
      const seen =
        state.preview?.id === card.id
          ? state.preview.state().layout.value?.data.revision
          : undefined;
      return adopt({
        kind: "default",
        id: card.id,
        revision: seen ?? card.revision,
      });
    },
    /** Goes back from a published layout to the person's own, on every device. */
    useOwn: () => adopt({ kind: "own" }),
    /** This phone's own start; null shares the one every device opens with. */
    startPhone: (own: StartingHomeLayout | null) =>
      change(async ({ start, names }) => {
        const id = own?.layout_id ?? null;
        if (id !== null && !names.layouts.some((each) => each.id === id))
          return "gone";
        const saved = await api.layouts.startPhone(own);
        return saved.kind === "ok"
          ? { start, names: saved.value }
          : refusal(saved);
      }),
    close(): void {
      dropBoards();
      closed = true;
      turn += 1;
      listeners.clear();
    },
  };
}

export type PhoneStart = ReturnType<typeof createPhoneStart>;
