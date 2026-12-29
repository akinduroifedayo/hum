import {
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  isFirstWeekInstall,
  isFirstWeekStep,
  parseFirstWeek,
  parseFirstWeekSuggestion,
} from "@hum/session";
import { storeFileName } from "../sync/person-store.ts";

/**
 * The first week list as Hum last gave it, and the choices Hum doesn't have
 * yet (#1517), in one file per server and person. Signing out forgets the
 * list, its suggestion and whether Ask Hum was on; the choices stay, as queued
 * work does, until that person is back. So does the site of a list Today would
 * show, and nothing else about it.
 */

export type Choice =
  | { kind: "step"; step: FirstWeekStep; skipped: boolean }
  | { kind: "visibility"; hidden: boolean }
  | { kind: "completion-seen" }
  | { kind: "report"; report: string | null };

/** The list a choice was made on, and by whom. It never changes. */
export interface Made {
  /** The mark of the Hum that made the list. */
  install: string;
  site: string;
  person: string;
}

/** It is only ever sent to the list it was made about. */
export interface Waiting {
  choice: Choice;
  made: Made;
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

/** The AI's suggestion as Hum last gave it, for the list it was written about. */
export interface HeldSuggestion {
  /** The install, site, step and counts it is about. */
  key: string;
  suggestion: FirstWeekSuggestion;
  /** When Hum answered, in ms since the epoch. */
  fetchedAt: number;
  /** A sync changed what the steps count, and the list isn't read since. */
  unread: boolean;
}

/** A key-value file; a kv-store file in the app, a Map in tests. */
export interface FirstWeekFile {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface FirstWeekSaved {
  person: string;
  signedIn(): boolean;
  list(): SavedList | null;
  queue(): Waiting[];
  saveList(saved: SavedList | null): void;
  saveQueue(queue: readonly Waiting[]): void;
  /** The site of a list Today would show, where this phone knows of one. */
  known(): string | null;
  saveKnown(site: string | null): void;
  held(): HeldSuggestion | null;
  saveHeld(held: HeldSuggestion | null): void;
  /** The site where Ask Hum was last known to be on. */
  askHum(): string | null;
  saveAskHum(site: string | null): void;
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

function madeOf(value: unknown): Made | null {
  if (!isObject(value)) return null;
  const { install, site, person } = value;
  return isFirstWeekInstall(install) &&
    typeof site === "string" &&
    typeof person === "string"
    ? { install, site, person }
    : null;
}

function waitingOf(value: unknown): Waiting[] {
  if (!isObject(value)) return [];
  const choice = choiceOf(value.choice);
  const made = madeOf(value.made);
  return choice && made ? [{ choice, made }] : [];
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
      // An answer that lands after signing out keeps nothing.
      const signedIn = () => (forgotten.get(name) ?? 0) === since;
      return {
        person,
        signedIn,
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
          return Array.isArray(value)
            ? value
                .flatMap(waitingOf)
                .filter(({ made }) => made.person === person)
            : [];
        },
        saveList(saved) {
          if (signedIn()) write("list", saved);
        },
        saveQueue: (queue) => write("queue", queue),
        known() {
          const site = read("known");
          return typeof site === "string" ? site : null;
        },
        saveKnown(site) {
          if (signedIn()) write("known", site);
        },
        held() {
          const value = read("suggestion");
          if (
            !isObject(value) ||
            typeof value.key !== "string" ||
            typeof value.fetchedAt !== "number"
          )
            return null;
          try {
            const suggestion = parseFirstWeekSuggestion(value);
            return (
              suggestion && {
                key: value.key,
                suggestion,
                fetchedAt: value.fetchedAt,
                unread: value.unread !== false,
              }
            );
          } catch {
            return null;
          }
        },
        saveHeld(held) {
          if (signedIn()) write("suggestion", held);
        },
        askHum() {
          const site = read("ask-hum");
          return typeof site === "string" ? site : null;
        },
        saveAskHum(site) {
          if (signedIn()) write("ask-hum", site);
        },
      };
    },
    forgetList(server: string, person: string) {
      const name = nameOf(server, person);
      forgotten.set(name, (forgotten.get(name) ?? 0) + 1);
      for (const key of ["list", "suggestion", "ask-hum"])
        open(name)?.set(key, "null");
    },
    /** For a person who is no longer an Admin anywhere. What waits stays, for when they are again. */
    forget(server: string, person: string) {
      this.forgetList(server, person);
      open(nameOf(server, person))?.set("known", "null");
    },
  };
}
