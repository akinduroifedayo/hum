import {
  type CloseOutSetting,
  type GuestError,
  type GuestInvited,
  type GuestWork,
  type InviteGuestRequest,
  parseCloseOutSetting,
  parseGuestError,
  parseGuestInvited,
  parseGuestWork,
  parseMediaParts,
  parseSiteGuests,
  type SiteGuest,
} from "@hum/session";
import * as api from "./api-call.ts";
import {
  type DraftPhoto,
  missingParts,
  partOf,
  sha256Hex,
} from "./requests-model.ts";

/** Why a photo didn't attach: Hum refused it (with its reason), or the connection. */
export type PhotoFailure =
  | { error: "refused"; reason: string }
  | api.Failure<GuestError>;

/**
 * Contractor guests (#176): a guest's own work, the close-out lists and
 * photos of a work order assigned to them, and inviting and listing guests
 * at a site.
 */
export interface GuestsApi {
  work(): Promise<api.Result<GuestWork, GuestError>>;
  /** The close-out setting of the work order's site, from the assigned-only route. */
  closeOutSetting(
    workOrderId: string,
  ): Promise<api.Result<CloseOutSetting, GuestError>>;
  /**
   * Attaches a photo to a work order: the create (the same id applies once,
   * so a retry is safe), then each part Hum doesn't hold yet.
   */
  addPhoto(
    siteId: string,
    workOrderId: string,
    photo: DraftPhoto,
  ): Promise<{ ok: true } | { ok: false; error: PhotoFailure }>;
  list(siteId: string): Promise<api.Result<SiteGuest[], GuestError>>;
  invite(
    siteId: string,
    request: InviteGuestRequest,
  ): Promise<api.Result<GuestInvited, GuestError>>;
}

function settingOf(body: unknown): CloseOutSetting {
  const setting = parseCloseOutSetting(body);
  if (!setting) throw new Error("close-out setting does not read");
  return setting;
}

function receiptOf(body: unknown): { applied: boolean; reason: string } {
  const receipt =
    typeof body === "object" && body !== null && "receipts" in body
      ? (body as { receipts: unknown[] }).receipts[0]
      : undefined;
  const outcome =
    typeof receipt === "object" && receipt !== null
      ? (receipt as { outcome?: unknown; reason?: unknown; detail?: unknown })
      : {};
  return {
    applied: outcome.outcome === "applied",
    reason: String(outcome.detail ?? outcome.reason ?? "refused"),
  };
}

export function createGuestsApi(
  fetchImpl: api.Fetch = api.humFetch,
): GuestsApi {
  const call = api.createCaller(fetchImpl, parseGuestError);
  const sitePath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/guests`;
  const mediaPath = (id: string) => `/api/media/${encodeURIComponent(id)}`;

  async function putPart(
    id: string,
    index: number,
    bytes: Uint8Array,
  ): Promise<boolean> {
    try {
      const res = await fetchImpl(`${mediaPath(id)}/parts/${index}`, {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": await sha256Hex(bytes),
        },
        body: bytes as Uint8Array<ArrayBuffer>,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  return {
    work: () =>
      call("/api/guest/work-orders", { method: "GET" }, parseGuestWork),
    closeOutSetting: (workOrderId) =>
      call(
        `/api/work-orders/${encodeURIComponent(workOrderId)}/close-out-settings`,
        { method: "GET" },
        settingOf,
      ),
    async addPhoto(siteId, workOrderId, photo) {
      const bytes = new Uint8Array(await photo.file.arrayBuffer());
      const partCount = Math.max(
        1,
        Math.ceil(photo.byte_size / photo.part_size),
      );
      const pushed = await call(
        "/api/sync/push",
        {
          method: "POST",
          body: {
            changes: [
              {
                change_id: `web-photo-${photo.id}`,
                table: "media",
                record_id: photo.id,
                site_id: siteId,
                op: "create",
                fields: {
                  work_order_id: workOrderId,
                  kind: "photo",
                  mime_type: "image/jpeg",
                  byte_size: photo.byte_size,
                  part_size: photo.part_size,
                  part_count: partCount,
                  duration_ms: null,
                  digest: photo.digest,
                },
                base: {},
                made_at: new Date().toISOString(),
              },
            ],
          },
        },
        receiptOf,
      );
      if (!pushed.ok) return pushed;
      if (!pushed.value.applied)
        return {
          ok: false,
          error: { error: "refused", reason: pushed.value.reason },
        };
      const held = await call(
        `${mediaPath(photo.id)}/parts`,
        { method: "GET" },
        (body) => parseMediaParts(body) ?? { received: [], verified_at: null },
      );
      const received = held.ok ? held.value.received : [];
      for (const index of missingParts(
        photo.byte_size,
        photo.part_size,
        received,
      ))
        if (
          !(await putPart(
            photo.id,
            index,
            partOf(bytes, index, photo.part_size),
          ))
        )
          return { ok: false, error: { error: "no_connection" } };
      return { ok: true };
    },
    list: (siteId) =>
      call(sitePath(siteId), { method: "GET" }, parseSiteGuests),
    invite: (siteId, request) =>
      call(
        sitePath(siteId),
        { method: "POST", body: request },
        parseGuestInvited,
      ),
  };
}
