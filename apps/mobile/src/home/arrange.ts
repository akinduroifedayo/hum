import {
  addHomePin,
  arrangeHomePins,
  type HomeLayout,
  type HomeLayoutDraft,
  type HomePinSize,
  homePinPlace,
  moveOnHome,
  resizeHomePin,
  returnToHome,
  type SaveHomeLayout,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { HomeLayoutApi } from "./layout-api.ts";

export type ArrangeProblem =
  /** Another device changed this Home, or a widget on it went. */
  "changed" | "failed" | "draft_failed";

export interface HomeEditing {
  /** `asking`: unfinished changes from before, to resume or discard. */
  phase: "asking" | "editing";
  draft: HomeLayoutDraft;
  /** The draft differs from Home as saved. */
  dirty: boolean;
  busy: boolean;
  problem: ArrangeProblem | null;
}

export interface ArrangeState {
  status: "loading" | "ready" | "failed" | "lost";
  /** Home as saved. A draft never shows here. */
  saved: HomeLayout | null;
  editing: HomeEditing | null;
  /** How the last edit ended, until another starts. */
  ended: "saved" | "discarded" | null;
}

export type ArrangeLoss = "signed_out" | "session_ended";

type LayoutApi = Pick<
  HomeLayoutApi,
  "names" | "read" | "save" | "draft" | "saveDraft" | "discardDraft"
>;

const LOST_SESSION: ReadonlySet<string> = new Set([
  "signed_out",
  "session_ended",
]);
const LOST_ACCESS: ReadonlySet<string> = new Set([
  "not_found",
  "role_refused",
  "guest_access_ended",
]);
const CHANGED: ReadonlySet<string> = new Set([
  "home_layout_changed",
  "home_pins_changed",
]);

const contentOf = ({
  revision,
  placements,
  design,
}: HomeLayoutDraft): SaveHomeLayout => ({ revision, placements, design });

const sameLayout = (a: HomeLayoutDraft, b: HomeLayoutDraft): boolean =>
  JSON.stringify([a.placements, a.design]) ===
  JSON.stringify([b.placements, b.design]);

const draftOf = ({
  inherited: _,
  has_draft: __,
  ...draft
}: HomeLayout): HomeLayoutDraft => draft;

/**
 * One person's phone arrangement at one site. Changes are kept as their own
 * draft on Hum; Home follows only a save.
 */
export function createHomeArrange({
  api,
  onLost,
}: {
  api: LayoutApi;
  onLost: (error: ArrangeLoss) => void;
}) {
  let state: ArrangeState = {
    status: "loading",
    saved: null,
    editing: null,
    ended: null,
  };
  let closed = false;
  let turn = 0;
  let drafting: Promise<void> | null = null;
  let undrafted = false;
  const listeners = new Set<() => void>();

  function show(next: Partial<ArrangeState>) {
    if (closed) return;
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  const edit = (change: Partial<HomeEditing>) => {
    if (state.editing) show({ editing: { ...state.editing, ...change } });
  };

  /** What a refusal means; null when it ended this Home. */
  function refusal(
    answer: Exclude<Answer<unknown, { error: string }>, { kind: "ok" }>,
  ): "changed" | "failed" | null {
    if (answer.kind === "unreachable") return "failed";
    const { error } = answer.error;
    if (LOST_SESSION.has(error)) {
      show({ status: "lost", saved: null, editing: null });
      onLost(error === "session_ended" ? "session_ended" : "signed_out");
      return null;
    }
    if (LOST_ACCESS.has(error)) {
      show({ status: "lost", saved: null, editing: null });
      return null;
    }
    return CHANGED.has(error) ? "changed" : "failed";
  }

  async function load(): Promise<void> {
    if (closed || state.editing || state.status === "lost") return;
    turn += 1;
    const mine = turn;
    if (!state.saved) show({ status: "loading" });
    const names = await api.names();
    if (closed || mine !== turn) return;
    if (names.kind !== "ok") {
      if (refusal(names)) show({ status: "failed" });
      return;
    }
    const { layout_id } = returnToHome(names.value, null, "phone");
    const read = await api.read(layout_id);
    if (closed || mine !== turn) return;
    if (read.kind === "ok") show({ status: "ready", saved: read.value });
    else if (refusal(read)) show({ status: "failed" });
  }

  function start(): void {
    const { saved, status } = state;
    if (!saved || status !== "ready" || state.editing) return;
    turn += 1;
    undrafted = false;
    show({
      ended: null,
      editing: {
        phase: saved.has_draft ? "asking" : "editing",
        draft: draftOf(saved),
        dirty: false,
        busy: false,
        problem: null,
      },
    });
  }

  async function resume(): Promise<void> {
    const { saved, editing } = state;
    if (!saved || editing?.phase !== "asking" || editing.busy) return;
    edit({ busy: true, problem: null });
    const answer = await api.draft(saved.layout_id);
    if (closed || !state.editing) return;
    if (answer.kind === "ok")
      edit({
        phase: "editing",
        draft: answer.value,
        dirty: !sameLayout(answer.value, saved),
        busy: false,
      });
    else {
      const problem = refusal(answer);
      if (problem) edit({ busy: false, problem });
    }
  }

  /** Keeps the latest change on Hum, one request at a time. */
  async function keepDraft(): Promise<void> {
    while (undrafted && state.editing) {
      undrafted = false;
      const sent = state.editing.draft;
      const answer = await api.saveDraft(contentOf(sent), sent.layout_id);
      if (closed || !state.editing) return;
      if (answer.kind === "ok") {
        const { revision } = answer.value;
        edit({
          draft: { ...state.editing.draft, revision },
          problem:
            state.editing.problem === "draft_failed"
              ? null
              : state.editing.problem,
        });
        continue;
      }
      const problem = refusal(answer);
      if (problem)
        edit({ problem: problem === "changed" ? "changed" : "draft_failed" });
      return;
    }
  }

  function change(next: (draft: HomeLayoutDraft) => HomeLayoutDraft): boolean {
    const { editing, saved } = state;
    if (!saved || editing?.phase !== "editing" || editing.busy) return false;
    const draft = next(editing.draft);
    if (sameLayout(draft, editing.draft)) return false;
    edit({ draft, dirty: !sameLayout(draft, saved) });
    undrafted = true;
    drafting ??= keepDraft().finally(() => {
      drafting = null;
    });
    return true;
  }

  async function settled(): Promise<void> {
    while (drafting) await drafting;
  }

  async function save(): Promise<boolean> {
    if (state.editing?.phase !== "editing" || state.editing.busy) return false;
    edit({ busy: true });
    await settled();
    if (closed || !state.editing) return false;
    const { draft } = state.editing;
    const answer = await api.save(contentOf(draft), draft.layout_id);
    if (closed || !state.editing) return false;
    if (answer.kind === "ok") {
      show({ saved: answer.value, editing: null, ended: "saved" });
      return true;
    }
    const problem = refusal(answer);
    if (problem) edit({ busy: false, problem });
    return false;
  }

  async function discard(): Promise<boolean> {
    const { saved, editing } = state;
    if (!saved || !editing || editing.busy) return false;
    undrafted = false;
    edit({ busy: true });
    await settled();
    if (closed || !state.editing) return false;
    const { draft } = state.editing;
    if (!saved.has_draft && draft.revision === saved.revision) {
      show({ editing: null, ended: "discarded" });
      return true;
    }
    const answer = await api.discardDraft(draft.revision, draft.layout_id);
    if (closed || !state.editing) return false;
    if (answer.kind === "ok") {
      show({ saved: answer.value, editing: null, ended: "discarded" });
      return true;
    }
    const problem = refusal(answer);
    if (problem) edit({ busy: false, problem });
    return false;
  }

  return {
    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    start,
    resume,
    save,
    discard,
    move: (pinId: string, to: "earlier" | "later"): boolean =>
      change((draft) => moveOnHome(draft, pinId, { to })),
    resize: (pinId: string, size: HomePinSize): boolean =>
      change((draft) => ({
        ...draft,
        placements: resizeHomePin(draft.placements, pinId, size),
      })),
    /** Places a widget web already shows at the end of this phone's Home. */
    add: (pinId: string): boolean =>
      change((draft) =>
        addHomePin(draft, pinId, {
          section_id: null,
          position: draft.placements.length + 1,
        }),
      ),
    /** The order the widgets were added in, at their first size. */
    reset: (pinIds: readonly string[]): boolean =>
      change((draft) => {
        const placed = new Set(draft.placements.map(({ pin_id }) => pin_id));
        const placements = arrangeHomePins(
          pinIds.filter((id) => placed.has(id)).map((id) => ({ id })),
          [],
        ).map(({ pin, size }) => ({ pin_id: pin.id, size }));
        const known = new Set(placements.map(({ pin_id }) => pin_id));
        return {
          ...draft,
          placements: [
            ...placements,
            ...draft.placements.filter(({ pin_id }) => !known.has(pin_id)),
          ],
        };
      }),
    /** After another device's change: drops this edit and reads Home again. */
    async reload(): Promise<void> {
      if (state.editing?.busy) return;
      undrafted = false;
      await settled();
      show({ editing: null });
      await load();
    },
    close() {
      closed = true;
      turn += 1;
      listeners.clear();
    },
  };
}

export type HomeArrange = ReturnType<typeof createHomeArrange>;

/** Where a widget sits, for its buttons and what is said after a move. */
export function arrangePlace(draft: HomeLayoutDraft, pinId: string) {
  const place = homePinPlace(draft, pinId);
  return (
    place && {
      position: place.position,
      count: place.count,
      earlier: place.moves.some(({ to }) => to === "earlier"),
      later: place.moves.some(({ to }) => to === "later"),
    }
  );
}

/** A phone has one column: small is a summary, any larger size is whole. */
export const isCompact = (size: HomePinSize): boolean => size === "small";
