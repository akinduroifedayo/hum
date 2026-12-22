import type { Session } from "./sample-session.ts";

/** A signed-in Requester's own requests on web and phones (#1309): unread marks, filter and whose Home they are. */

export type RequestFilter = "all" | "unread";

/** Whether My requests is the person's whole Home: Requester and nothing else at the current site. */
export function requesterOnly(session: Session): boolean {
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  return (
    !session.guest &&
    held.length > 0 &&
    held.every((role) => role === "Requester")
  );
}

/** The rows a filter shows, in the order given. `kept` stays: the request being read. */
export function filterRequests<T extends { id: string }>(
  rows: readonly T[],
  filter: RequestFilter,
  unread: ReadonlySet<string>,
  kept: string | null = null,
): T[] {
  return rows.filter(
    ({ id }) => filter === "all" || unread.has(id) || id === kept,
  );
}

/** Which updates a person has seen, kept on this device for one account on one server. */
export function requestReadMarks(
  storage: {
    get(key: string): string | null;
    set(key: string, value: string): void;
  },
  server: string,
  personId: string,
) {
  const key = (requestId: string) =>
    `request-read:${JSON.stringify([server, personId, requestId])}`;
  return {
    unread(requestId: string, updates: readonly string[]): boolean {
      if (!updates.length) return false;
      try {
        const seen: unknown = JSON.parse(storage.get(key(requestId)) ?? "[]");
        return !Array.isArray(seen) || updates.some((id) => !seen.includes(id));
      } catch {
        return true;
      }
    },
    markRead(requestId: string, updates: readonly string[]): void {
      if (!updates.length) return;
      try {
        storage.set(key(requestId), JSON.stringify(updates));
      } catch {
        // A device that can't save the mark still opens the request; it stays unread.
      }
    },
  };
}

export type RequestReadMarks = ReturnType<typeof requestReadMarks>;
