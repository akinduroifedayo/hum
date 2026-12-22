import {
  type Backlog,
  type BacklogView,
  currentSite,
  mayHere,
  openingBacklogView,
  type Session,
} from "@hum/session";
import { accessKey } from "../audit/memory.ts";
import type { Answer } from "../auth/api.ts";
import type { LoadStatus } from "../pm-compliance/model.ts";
import type { Slot } from "../pm-compliance/store.ts";
import { readStatus } from "../pms/contents.ts";
import type { BacklogError } from "./api.ts";

/** One answer kept for one reader, whichever Backlog read it came from. */
export interface BacklogCopyStore<T> {
  read(): Slot<T>;
  /** `fresh` asks again even while a read is running, and drops that read. */
  load(fresh?: boolean): Promise<LoadStatus>;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

export interface BacklogStore extends BacklogCopyStore<Backlog> {
  view(): BacklogView;
  show(view: BacklogView): void;
  /** Shows a Home pin's view until `leave` puts back the one before it. */
  visit(view: BacklogView): void;
  leave(): void;
  /**
   * A site setting saved, so an answer to a read sent before it no longer
   * counts. Asks again, unless nothing has asked for Backlog yet.
   */
  settingSaved(): void;
}

interface OwnedCopyStore<T> extends BacklogCopyStore<T> {
  changed(): void;
}

interface CopyOptions<T> {
  api: { read(): Promise<Answer<T, BacklogError>> };
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}

/** Who one Backlog copy is for: another person, site or set of roles starts empty. */
export function backlogScope(
  session: Session | null,
  personId: string,
): string | null {
  if (!session || session.guest || !mayHere(session, "readSiteRecords"))
    return null;
  return JSON.stringify([
    personId,
    currentSite(session).id,
    accessKey(
      session.companyRole,
      session.rolesAt[session.currentSiteCode] ?? [],
    ),
  ]);
}

export function backlogCopyStore<T>({
  api,
  now,
  onLost,
  onGone,
}: CopyOptions<T> & { onGone?: () => void }): OwnedCopyStore<T> {
  const listeners = new Set<() => void>();
  let slot: Slot<T> = { saved: null, status: "idle" };
  let running: Promise<LoadStatus> | null = null;
  let version = 0;
  let closed = false;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const set = (next: Slot<T>): LoadStatus => {
    slot = next;
    if (next.status === "gone") onGone?.();
    changed();
    return next.status;
  };
  const ask = (): Promise<LoadStatus> => {
    if (slot.status === "idle" || slot.status === "failed")
      set({ ...slot, status: "loading" });
    const asked: Promise<LoadStatus> = api.read().then((answer) => {
      if (closed) return "idle";
      if (running !== asked) return running ?? slot.status;
      running = null;
      if (answer.kind === "ok")
        return set({
          saved: { value: answer.value, savedAt: now() },
          status: "ok",
        });
      const status = readStatus(answer);
      if (status === "signed_out")
        onLost(
          answer.kind === "refused" && answer.error.error === "session_ended"
            ? "session_ended"
            : "signed_out",
        );
      return set(
        status === "gone"
          ? { saved: null, status: "gone" }
          : { saved: slot.saved, status: "failed" },
      );
    });
    running = asked;
    return asked;
  };
  return {
    read: () => slot,
    load: (fresh = false) => (running && !fresh ? running : ask()),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    changed,
    close: () => {
      closed = true;
      listeners.clear();
    },
  };
}

export function backlogStore(options: CopyOptions<Backlog>): BacklogStore {
  let view = openingBacklogView;
  let before: BacklogView | null = null;
  const { changed, ...copy } = backlogCopyStore({
    ...options,
    onGone: () => {
      view = openingBacklogView;
      before = null;
    },
  });
  const show = (next: BacklogView) => {
    view = next;
    changed();
  };
  return {
    ...copy,
    view: () => view,
    show,
    visit: (next) => {
      before ??= view;
      show(next);
    },
    leave: () => {
      if (!before) return;
      const back = before;
      before = null;
      show(back);
    },
    settingSaved: () => {
      if (copy.read().status !== "idle") void copy.load(true);
    },
  };
}
