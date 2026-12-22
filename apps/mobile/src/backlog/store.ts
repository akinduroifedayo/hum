import { type Backlog, currentSite, mayHere, type Session } from "@hum/session";
import { accessKey } from "../audit/memory.ts";
import type { Answer } from "../auth/api.ts";
import type { LoadStatus } from "../pm-compliance/model.ts";
import type { Slot } from "../pm-compliance/store.ts";
import { readStatus } from "../pms/contents.ts";
import type { BacklogError } from "./api.ts";

export interface BacklogStore<T = Backlog> {
  read(): Slot<T>;
  /** `fresh` asks again even while a read is running, and drops that read. */
  load(fresh?: boolean): Promise<LoadStatus>;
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

export function backlogStore<T = Backlog>({
  api,
  now,
  onLost,
}: {
  api: { read(): Promise<Answer<T, BacklogError>> };
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): BacklogStore<T> {
  const listeners = new Set<() => void>();
  let slot: Slot<T> = { saved: null, status: "idle" };
  let running: Promise<LoadStatus> | null = null;
  let latest = 0;
  let version = 0;
  let closed = false;
  const set = (next: Slot<T>): LoadStatus => {
    slot = next;
    version += 1;
    for (const listener of listeners) listener();
    return next.status;
  };
  const ask = async (): Promise<LoadStatus> => {
    latest += 1;
    const turn = latest;
    const answer = await api.read();
    if (closed) return "idle";
    if (turn !== latest) return running ?? slot.status;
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
  };
  return {
    read: () => slot,
    load: (fresh = false) => {
      if (running && !fresh) return running;
      if (slot.status === "idle" || slot.status === "failed")
        set({ ...slot, status: "loading" });
      running = ask();
      return running;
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
