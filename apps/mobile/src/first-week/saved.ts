import {
  type FirstWeek,
  type FirstWeekStep,
  isFirstWeekStep,
  parseFirstWeek,
} from "@hum/session";
import { storeFileName } from "../sync/person-store.ts";

/**
 * The first week list as Hum last gave it, and the choices Hum doesn't have
 * yet (#1517), in one file per server and person. Signing out forgets the
 * list; the choices stay, as queued work does, until that person is back.
 */

export type Choice =
  | { kind: "step"; step: FirstWeekStep; skipped: boolean }
  | { kind: "visibility"; hidden: boolean }
  | { kind: "completion-seen" }
  | { kind: "report"; report: string | null };

/** A choice and where it was made, so it never reaches another list. */
export interface Waiting {
  choice: Choice;
  site: string;
  /** The Hum behind the address, or null when the phone couldn't tell. */
  install: string | null;
}

export interface Count {
  done: number;
  skipped: number;
}

export interface SavedList {
  list: FirstWeek;
  /** When Hum answered, in ms since the epoch. */
  readAt: number;
  /** The head's count when all six were last known. */
  lastCount: Count | null;
}

/** A key-value file; a kv-store file in the app, a Map in tests. */
export interface FirstWeekFile {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface FirstWeekSaved {
  list(): SavedList | null;
  queue(): Waiting[];
  saveList(saved: SavedList | null): void;
  saveQueue(queue: readonly Waiting[]): void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown): value is Count =>
  isObject(value) &&
  typeof value.done === "number" &&
  typeof value.skipped === "number";

function choiceOf(value: unknown): Choice | null {
  if (!isObject(value)) return null;
  const { kind, step, skipped, hidden, report } = value;
  if (kind === "step" && isFirstWeekStep(step) && typeof skipped === "boolean")
    return { kind, step, skipped };
  if (kind === "visibility" && typeof hidden === "boolean")
    return { kind, hidden };
  if (kind === "completion-seen") return { kind };
  if (kind === "report" && (report === null || typeof report === "string"))
    return { kind, report };
  return null;
}

function waitingOf(value: unknown): Waiting[] {
  if (!isObject(value) || typeof value.site !== "string") return [];
  const { site, install } = value;
  const choice = choiceOf(value.choice);
  return choice && (install === null || typeof install === "string")
    ? [{ choice, site, install }]
    : [];
}

export function firstWeekShelf(open: (name: string) => FirstWeekFile | null) {
  const forgotten = new Map<string, number>();
  const nameOf = (server: string, person: string) =>
    storeFileName(server, person).replace(/^hum-sync-/, "hum-firstweek-");
  return {
    open(server: string, person: string): FirstWeekSaved {
      const name = nameOf(server, person);
      const since = forgotten.get(name) ?? 0;
      // File names hold a short hash of the server, so the body names it too.
      const read = (key: string): unknown => {
        try {
          const body: unknown = JSON.parse(open(name)?.get(key) ?? "null");
          return isObject(body) &&
            body.server === server &&
            body.person === person
            ? body.value
            : null;
        } catch {
          return null;
        }
      };
      const write = (key: string, value: unknown) =>
        open(name)?.set(key, JSON.stringify({ server, person, value }));
      return {
        list() {
          const value = read("list");
          if (!isObject(value) || typeof value.readAt !== "number") return null;
          try {
            return {
              list: parseFirstWeek(value.list),
              readAt: value.readAt,
              lastCount: isCount(value.lastCount) ? value.lastCount : null,
            };
          } catch {
            return null;
          }
        },
        queue() {
          const value = read("queue");
          return Array.isArray(value) ? value.flatMap(waitingOf) : [];
        },
        saveList(saved) {
          // An answer that lands after signing out keeps nothing.
          if ((forgotten.get(name) ?? 0) === since) write("list", saved);
        },
        saveQueue: (queue) => write("queue", queue),
      };
    },
    forgetList(server: string, person: string) {
      const name = nameOf(server, person);
      forgotten.set(name, (forgotten.get(name) ?? 0) + 1);
      open(name)?.set("list", "null");
    },
    /** For a person who is no longer an Admin anywhere: nothing waits. */
    forget(server: string, person: string) {
      this.forgetList(server, person);
      open(nameOf(server, person))?.set("queue", "null");
    },
  };
}
