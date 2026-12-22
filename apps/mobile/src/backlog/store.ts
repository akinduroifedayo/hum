import {
  type Backlog,
  type BacklogView,
  currentSite,
  mayHere,
  openingBacklogView,
  type Session,
} from "@hum/session";
import { accessKey } from "../audit/memory.ts";
import type { LoadStatus } from "../pm-compliance/model.ts";
import type { Slot } from "../pm-compliance/store.ts";
import { readStatus } from "../pms/contents.ts";
import type { BacklogApi } from "./api.ts";

export interface BacklogStore {
  read(): Slot<Backlog>;
  load(): Promise<LoadStatus>;
  view(): BacklogView;
  show(view: BacklogView): void;
  /**
   * A site setting saved, so an answer to a read sent before it no longer
   * counts. Asks again, unless nothing has asked for Backlog yet.
   */
  settingSaved(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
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

export function backlogStore({
  api,
  now,
  onLost,
}: {
  api: BacklogApi;
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): BacklogStore {
  const listeners = new Set<() => void>();
  let slot: Slot<Backlog> = { saved: null, status: "idle" };
  let view = openingBacklogView;
  let running: Promise<LoadStatus> | null = null;
  let version = 0;
  let closed = false;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const set = (next: Slot<Backlog>): LoadStatus => {
    slot = next;
    if (next.status === "gone") view = openingBacklogView;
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
    load: () => running ?? ask(),
    settingSaved: () => {
      if (slot.status !== "idle") void ask();
    },
    view: () => view,
    show: (next) => {
      view = next;
      changed();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      closed = true;
      listeners.clear();
    },
  };
}
