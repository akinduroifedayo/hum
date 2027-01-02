import {
  type CostPageAnswer,
  type CostPlace,
  costPageQuery,
  openingCostPlace,
} from "@hum/session/cost-page";
import type { LabourSeen } from "../approvals/labour.ts";
import { readStatus } from "../pms/contents.ts";
import type { CostApi } from "./cost-api.ts";

/** The figures on the phone, and the dates they were asked for. */
export interface CostShown {
  readonly asked: string;
  readonly value: CostPageAnswer;
  readonly savedAt: number;
}

export interface CostState {
  /**
   * The last answer, until another replaces it whole. It may be for the dates
   * before the ones chosen: `waiting` says so while those are on their way.
   */
  readonly shown: CostShown | null;
  readonly status: "idle" | "loading" | "ok" | "failed" | "gone";
  readonly waiting: boolean;
}

/** How far down the page and its charges were read, for the way back. */
export interface CostScroll {
  readonly page: { current: number };
  readonly charges: { current: number };
}

/**
 * The Cost page's choices and figures, for one person's access at one site.
 * They are in memory only, so a sign-out or another access leaves none behind.
 */
export interface CostStore {
  place(): CostPlace;
  choose(next: Partial<CostPlace>): void;
  state(): CostState;
  load(): Promise<void>;
  /**
   * What this phone last synced about labour cost here. Once it closes, or
   * opens again, nothing read before stays and the page reads again.
   */
  setLabour(seen: LabourSeen): void;
  readonly scroll: CostScroll;
  /** Closes what is open, so the page opens at its top next time. */
  leave(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

export function costStore({
  api,
  now,
  onLost,
}: {
  api: CostApi;
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): CostStore {
  const listeners = new Set<() => void>();
  const scroll: CostScroll = { page: { current: 0 }, charges: { current: 0 } };
  let place = openingCostPlace;
  let shown: CostShown | null = null;
  let status: CostState["status"] = "idle";
  let running: string | null = null;
  let turn = 0;
  let version = 0;
  let closed = false;
  let labour: LabourSeen = null;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const load = async () => {
    const asked = costPageQuery(place);
    if (closed || running === asked) return;
    const mine = ++turn;
    running = asked;
    status = "loading";
    changed();
    const answer = await api.read(asked);
    // Another choice, or a closed page, has replaced this question.
    if (closed || mine !== turn) return;
    running = null;
    const read = readStatus(answer);
    if (answer.kind === "ok") {
      shown = { asked, value: answer.value, savedAt: now() };
      status = "ok";
    } else {
      // Refused or signed out, nothing read before may stay on the phone.
      if (read === "gone" || read === "signed_out") {
        shown = null;
        place = openingCostPlace;
      }
      status = read === "gone" ? "gone" : "failed";
      if (read === "signed_out")
        onLost(
          answer.kind === "refused" && answer.error.error === "session_ended"
            ? "session_ended"
            : "signed_out",
        );
    }
    changed();
  };
  const close = () => {
    place = { ...place, open: null, earlier: false };
    scroll.page.current = 0;
    scroll.charges.current = 0;
  };
  return {
    scroll,
    place: () => place,
    choose: (next) => {
      const before = costPageQuery(place);
      if (next.open !== undefined) scroll.charges.current = 0;
      place = { ...place, ...next };
      changed();
      if (costPageQuery(place) !== before) void load();
    },
    state: () => ({
      shown,
      status,
      waiting: shown !== null && shown.asked !== costPageQuery(place),
    }),
    load,
    setLabour: (seen) => {
      const before = labour;
      if (!seen || closed) return;
      labour = seen;
      // The version tells of a setting that opened and closed between two syncs.
      const same = seen.cost
        ? before?.cost !== false
        : before?.cost === false && before.version === seen.version;
      if (same) return;
      // Whatever is still being read began before this, so it never lands.
      turn += 1;
      running = null;
      shown = null;
      status = "idle";
      close();
      place = { ...place, asset: null, location: null };
      changed();
    },
    leave: () => {
      close();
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
      shown = null;
      listeners.clear();
    },
  };
}
