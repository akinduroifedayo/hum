import type { DeviceStore } from "@hum/sync/device";

export function requestUpdates(
  store: Pick<DeviceStore, "confirmedRecords">,
  siteId: string,
  personId: string,
): ReadonlyMap<string, readonly string[]> {
  const updates = new Map<string, string[]>();
  for (const { id, site_id, data } of store.confirmedRecords("request")) {
    if (site_id !== siteId || data.created_by !== personId) continue;
    const event = data.requester_update_id;
    updates.set(id, typeof event === "string" ? [event] : []);
  }
  if (!updates.size) return updates;

  const requests = new Map<string, string>();
  for (const { id, site_id, data } of store.confirmedRecords("comment")) {
    if (
      site_id === siteId &&
      data.to_requester === true &&
      typeof data.request_id === "string" &&
      updates.has(data.request_id)
    )
      requests.set(id, data.request_id);
  }
  for (const { site_id, data } of store.confirmedRecords("comment_version")) {
    if (
      site_id !== siteId ||
      data.comment_current !== true ||
      data.kind === "withdraw" ||
      typeof data.comment_id !== "string" ||
      typeof data.requester_update_id !== "string"
    )
      continue;
    const request = requests.get(data.comment_id);
    if (request) updates.get(request)?.push(data.requester_update_id);
  }
  return updates;
}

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
      if (updates.length) storage.set(key(requestId), JSON.stringify(updates));
    },
  };
}
