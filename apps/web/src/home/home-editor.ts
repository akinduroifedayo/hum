import {
  arrangeHomePins,
  type HomeLayout,
  type HomeLayoutContent,
  monitorRefusal,
  plainHomeDesign,
} from "@hum/session";
import type { createHomeLayoutApi } from "../home-layout-api.ts";

export type HomeEditorApi = Pick<
  ReturnType<typeof createHomeLayoutApi>,
  "read" | "save" | "draft" | "saveDraft" | "discardDraft"
>;

/** `changed`: the layout or its widgets moved on elsewhere, so nothing was overwritten. */
export type HomeEditorProblem =
  | "load"
  | "draft"
  | "save"
  | "discard"
  | "changed";

export interface HomeEditorState {
  /** Home as saved. It stays on show until Save succeeds. */
  layout: HomeLayout | null;
  /** The preview; null while not editing. */
  editing: HomeLayoutContent | null;
  busy: boolean;
  problem: HomeEditorProblem | null;
  /** Access ended, so nothing is kept. */
  lost: boolean;
}

const START: HomeEditorState = {
  layout: null,
  editing: null,
  busy: false,
  problem: null,
  lost: false,
};

/** One person's arrangement of one layout. Changes go to a private draft; only `save` changes Home. */
export function createHomeEditor({
  api,
  site,
  layoutId,
}: {
  api: HomeEditorApi;
  site: string;
  layoutId: string | null;
}) {
  const listeners = new Set<() => void>();
  let state = START;
  let revision = 0;
  let unsent = false;
  let sending: Promise<void> | null = null;
  let closed = false;
  const now = () => state;

  function show(next: Partial<HomeEditorState>) {
    if (closed) return;
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function refused(code: string, problem: HomeEditorProblem) {
    if (monitorRefusal(code).kind === "lost") {
      unsent = false;
      show({ ...START, lost: true });
      return;
    }
    const moved =
      code === "home_layout_changed" || code === "home_pins_changed";
    show({ busy: false, problem: moved ? "changed" : problem });
  }

  function keep(layout: HomeLayout) {
    revision = layout.revision;
    unsent = false;
    show({ layout, editing: null, busy: false, problem: null });
  }

  async function load(): Promise<void> {
    show({ busy: true, problem: null });
    const res = await api.read(site, layoutId);
    if (res.ok) keep(res.value);
    else refused(res.error.error, "load");
  }

  async function send(): Promise<void> {
    while (unsent && state.editing) {
      unsent = false;
      const { placements, design } = state.editing;
      const res = await api.saveDraft(
        site,
        { revision, placements, design },
        layoutId,
      );
      if (!res.ok) {
        unsent = state.editing !== null;
        refused(res.error.error, "draft");
        return;
      }
      revision = res.value.revision;
      if (state.layout)
        show({
          layout: { ...state.layout, revision, has_draft: true },
          problem: null,
        });
    }
  }

  function flush(): Promise<void> {
    sending ??= send().finally(() => {
      sending = null;
    });
    return sending;
  }

  /** Every widget on Home now, once: the server refuses a layout that places any other. */
  const placedIn = (
    { placements, design }: HomeLayoutContent,
    pins: readonly { id: string }[],
  ): HomeLayoutContent => ({
    placements: arrangeHomePins(pins, placements).map(({ pin, size }) => ({
      pin_id: pin.id,
      size,
    })),
    design: {
      ...design,
      widgets: design.widgets.filter(({ pin_id }) =>
        pins.some(({ id }) => id === pin_id),
      ),
    },
  });

  function change(edit: (content: HomeLayoutContent) => HomeLayoutContent) {
    if (!state.editing || state.busy) return;
    const editing = edit(state.editing);
    if (editing === state.editing) return;
    unsent = true;
    show({ editing });
    // After a conflict nothing more is sent: the person reloads first.
    if (state.problem !== "changed") void flush();
  }

  async function discard(): Promise<boolean> {
    show({ busy: true });
    unsent = false;
    await sending;
    const { lost, layout } = now();
    if (lost) return false;
    show({ busy: true });
    if (!layout?.has_draft) {
      show({ editing: null, busy: false, problem: null });
      return true;
    }
    const res = await api.discardDraft(site, revision, layoutId);
    if (res.ok) keep(res.value);
    else refused(res.error.error, "discard");
    return res.ok;
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    start(pins: readonly { id: string }[]) {
      if (state.layout && !state.busy)
        show({ editing: placedIn(state.layout, pins), problem: null });
    },
    /** Opens the draft left last time, on the widgets Home has now. */
    async resume(pins: readonly { id: string }[]): Promise<void> {
      show({ busy: true, problem: null });
      const res = await api.draft(site, layoutId);
      if (!res.ok) return refused(res.error.error, "load");
      revision = res.value.revision;
      show({ editing: placedIn(res.value, pins), busy: false });
    },
    change,
    /** Puts everything back to the plain arrangement, still only as a preview. */
    reset() {
      change(({ placements }) => ({
        placements: placements.map((each) => ({ ...each, size: "medium" })),
        design: plainHomeDesign,
      }));
    },
    async save(): Promise<boolean> {
      const { editing } = state;
      if (!editing || state.busy || state.problem === "changed") return false;
      show({ busy: true });
      unsent = false;
      await sending;
      // A draft still on its way may have met a conflict or lost access.
      const { lost, problem } = now();
      if (lost || problem === "changed") return false;
      show({ busy: true });
      const res = await api.save(site, { revision, ...editing }, layoutId);
      if (res.ok) keep(res.value);
      else {
        unsent = true;
        refused(res.error.error, "save");
      }
      return res.ok;
    },
    discard,
    /** Leaves the editor. Home stays as saved and the draft waits. */
    leave() {
      if (!state.busy) show({ editing: null, problem: null });
    },
    close() {
      closed = true;
      listeners.clear();
    },
  };
}

export type HomeEditor = ReturnType<typeof createHomeEditor>;
