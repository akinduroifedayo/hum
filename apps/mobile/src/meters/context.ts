import type { Session } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import type { MetersApi } from "./api.ts";
import type { Me } from "./data.ts";
import type { MeterLoad, Scan } from "./view.ts";

/** What the meter screens need from the signed-in phone (#517). */
export interface MetersContext {
  store: DeviceStore;
  session: Session;
  siteId: string;
  me: Me;
  timeZone: string;
  online: boolean;
  api: MetersApi;
  load: MeterLoad;
  /** When the phone last pulled from Hum, shown while it has no connection. */
  savedAt: number | null;
  /** Bumped after every local write and sync, so the meters read again. */
  revision: number;
  /** The last signed-in scan, so readings after it record as Scanned. */
  scan: Scan | null;
  retry: () => void;
  /** After readings are saved on the phone: refresh and queue the upload. */
  wrote: () => void;
  /** After Hum took a write: pull it back down. */
  synced: () => void;
  notify: (message: { text: string; body: string | null }) => void;
}

export interface MeterAsset {
  id: string;
  name: string;
  code: string | null;
}
