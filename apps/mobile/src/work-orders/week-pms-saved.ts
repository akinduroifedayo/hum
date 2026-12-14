import { type WeekPm, weekPmsAnswerOf } from "@hum/session";
import { storeFileName } from "../sync/person-store.ts";

/**
 * The week's PM answer as Hum last gave it (#533), kept on the phone so the
 * planner's week reads offline. Each answer is kept per person, site and
 * week with when it loaded; it is read only, never worked out again here,
 * and never sent.
 */

/** Whose answers these are: one server, one person, one site. */
export interface WeekPmsScope {
  server: string;
  personId: string;
  siteId: string;
}

/** A key-value file; a kv-store file in the app, a Map in tests. */
export interface WeekPmsFile {
  get(key: string): string | null;
  set(key: string, value: string): void;
  clear(): void;
}

export interface SavedWeekPms {
  pms: WeekPm[];
  /** When Hum answered, in ms since the epoch. */
  savedAt: number;
}

export interface WeekPmsCache {
  read(weekStart: string): SavedWeekPms | null;
  save(weekStart: string, pms: WeekPm[], at: number): void;
}

/** One file per server and person, next to their sync store, never inside it. */
export function weekPmsFileName(server: string, personId: string): string {
  return storeFileName(server, personId).replace(/^hum-sync-/, "hum-weekpms-");
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The phone's saved week answers. `clear` deletes one person's file on
 * sign-out; a cache made before it saves nothing more, so a late answer
 * can't bring the file back.
 */
export function weekPmsShelf(open: (fileName: string) => WeekPmsFile | null) {
  const cleared = new Map<string, number>();
  return {
    cache(scope: WeekPmsScope): WeekPmsCache {
      const name = weekPmsFileName(scope.server, scope.personId);
      const since = cleared.get(name) ?? 0;
      const keyOf = (weekStart: string) =>
        `week-pms:${scope.siteId}:${weekStart}`;
      return {
        read(weekStart) {
          let body: unknown;
          try {
            body = JSON.parse(open(name)?.get(keyOf(weekStart)) ?? "null");
          } catch {
            return null;
          }
          if (
            !isObject(body) ||
            body.server !== scope.server ||
            body.personId !== scope.personId ||
            body.siteId !== scope.siteId ||
            body.weekStart !== weekStart ||
            typeof body.savedAt !== "number"
          )
            return null;
          const answer = weekPmsAnswerOf(body.value);
          return answer ? { pms: answer, savedAt: body.savedAt } : null;
        },
        save(weekStart, pms, at) {
          if ((cleared.get(name) ?? 0) !== since) return;
          open(name)?.set(
            keyOf(weekStart),
            JSON.stringify({
              ...scope,
              weekStart,
              savedAt: at,
              value: { pms },
            }),
          );
        },
      };
    },
    clear(server: string, personId: string) {
      const name = weekPmsFileName(server, personId);
      cleared.set(name, (cleared.get(name) ?? 0) + 1);
      open(name)?.clear();
    },
  };
}
