import {
  isAssignedTo,
  type MainPhoto,
  mainPhotoOf,
  mainPhotoPath,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import type { Fetch } from "../auth/api.ts";
import { crewsOf } from "../work-orders/store.ts";

/** An asset on open work assigned to the person, and the main photo it shows. */
export interface KeptPicture {
  assetId: string;
  photo: MainPhoto;
}

/** The files of one person's kept pictures; `write` puts a whole file in place. */
export interface PictureShelf {
  names(): string[];
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): void;
}

const ENDED = new Set(["closed", "cancelled"]);

export function pictureFileName(assetId: string, photo: MainPhoto): string {
  return `${assetId}_${photo.kind}_${photo.id}.img`;
}

const ids = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];

/** The main photos of assets on open work the person leads, is on, or their crew holds (WO rule 8). */
export function picturesToKeep(
  store: DeviceStore,
  personId: string,
): KeptPicture[] {
  const crews = new Map<string, ReturnType<typeof crewsOf>>();
  const assets = new Set<string>();
  for (const order of store.records("work_order")) {
    const d = order.data;
    if (d.deleted_at != null || typeof d.asset_id !== "string") continue;
    if (typeof d.status !== "string" || ENDED.has(d.status)) continue;
    const siteCrews = crews.get(order.site_id) ?? crewsOf(store, order.site_id);
    crews.set(order.site_id, siteCrews);
    const plan = {
      lead_id: typeof d.lead_id === "string" ? d.lead_id : null,
      assignee_ids: ids(d.assignee_ids),
      crew_id: typeof d.crew_id === "string" ? d.crew_id : null,
    };
    if (isAssignedTo(plan, personId, siteCrews)) assets.add(d.asset_id);
  }
  return [...assets].sort().flatMap((assetId) => {
    const data = store.record("asset", assetId)?.data;
    if (!data || data.deleted_at != null) return [];
    const photo = mainPhotoOf(data.main_photo);
    return photo ? [{ assetId, photo }] : [];
  });
}

export function planPictures(
  keep: readonly KeptPicture[],
  names: readonly string[],
): { fetch: KeptPicture[]; drop: string[] } {
  const wanted = new Set(keep.map((p) => pictureFileName(p.assetId, p.photo)));
  const held = new Set(names);
  return {
    fetch: keep.filter((p) => !held.has(pictureFileName(p.assetId, p.photo))),
    drop: names.filter((name) => !wanted.has(name)),
  };
}

/**
 * Brings the shelf to the store's current pictures: deletes the ones no
 * longer wanted, then downloads each missing one from Hum. A photo Hum no
 * longer serves under that id, or a lost connection, is skipped and tried
 * again on the next run; nothing half-written is ever kept.
 */
export async function keepPictures(options: {
  store: DeviceStore;
  personId: string;
  server: string;
  token: string;
  send: Fetch;
  shelf: PictureShelf;
}): Promise<void> {
  const { shelf } = options;
  const plan = planPictures(
    picturesToKeep(options.store, options.personId),
    shelf.names(),
  );
  for (const name of plan.drop) shelf.remove(name);
  const headers = { authorization: `Bearer ${options.token}` };
  for (const { assetId, photo } of plan.fetch) {
    const url = `${options.server}${mainPhotoPath(assetId, photo)}`;
    let bytes: Uint8Array;
    try {
      const res = await options.send(url, { headers });
      if (!res.ok) continue;
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch {
      return;
    }
    if (bytes.byteLength > 0)
      await shelf.write(pictureFileName(assetId, photo), bytes);
  }
}
