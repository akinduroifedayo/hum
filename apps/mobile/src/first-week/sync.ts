import type { PullResponse, SyncedTableName } from "@hum/sync";

/**
 * The synced tables the server reads for the six steps
 * (apps/server/src/first-week.ts). All of them belong to one site.
 */
export const countedTables = [
  "site",
  "asset",
  "label_print",
  "site_member",
  "site_guest",
  "pm",
  "work_order",
  "work_order_event",
] as const satisfies readonly SyncedTableName[];

/** A site a pull brought rows for, and of which tables. */
export interface Pulled {
  site: string;
  tables: string[];
}

export const pulledFrom = ({ pages }: PullResponse): Pulled[] =>
  pages
    .filter(({ rows }) => rows.length > 0)
    .map(({ site_id, rows }) => ({
      site: site_id,
      tables: [...new Set(rows.map(({ table }) => table))],
    }));

const counted: ReadonlySet<string> = new Set(countedTables);

export const countsIn = ({ tables }: Pulled): boolean =>
  tables.some((table) => counted.has(table));

/**
 * Hears the app come back from the background. A call or Control Centre only
 * makes it inactive, and it was never away.
 */
export function onReturn(
  app: {
    addEventListener(
      type: "change",
      hear: (now: string) => void,
    ): { remove(): void };
  },
  back: () => void,
): () => void {
  let away = false;
  const heard = app.addEventListener("change", (now) => {
    if (now === "background") away = true;
    if (now !== "active" || !away) return;
    away = false;
    back();
  });
  return () => heard.remove();
}
