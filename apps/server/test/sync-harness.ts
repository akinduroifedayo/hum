import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRecord, type Site, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { PLACEHOLDER_HEADERS, type SyncedTable } from "@hum/sync";
import {
  DeviceStore,
  httpTransport,
  SyncEngine,
  type Transport,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import type pg from "pg";
import { createApp } from "../src/app.ts";
import { placeholderIdentity } from "../src/identity.ts";
import { createSyncService } from "../src/sync.ts";

// Invented sample data only.
export const ADMIN = "person:ada-admin";

export interface Device {
  store: DeviceStore;
  engine: SyncEngine;
  transport: Transport;
  dbPath: string;
  /** Closes the store without warning and opens it again, like a force-killed app. */
  restart(): void;
}

/**
 * A migrated database, the sync server running as a non-superuser role, and
 * devices that talk to it in-process over HTTP.
 */
export async function startSyncHarness(
  options: { registry?: readonly SyncedTable[]; pageSize?: number } = {},
) {
  const db = await freshDatabase();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hum-sync-server-"));
  const sync = createSyncService({ pool: db.appPool, ...options });
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    sync,
    identify: placeholderIdentity,
  });
  const org = await withActor(db.pool, ADMIN, (tx) =>
    createRecord(tx, "organisation", { name: "Example Foods Ltd" }),
  );
  const stores: DeviceStore[] = [];

  const harness = {
    ...db,
    app,
    sync,
    headers: (person: string, device: string) => ({
      [PLACEHOLDER_HEADERS.person]: person,
      [PLACEHOLDER_HEADERS.device]: device,
    }),

    async createSite(name: string, members: string[]): Promise<Site> {
      return withActor(db.pool, ADMIN, async (tx) => {
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name,
          time_zone: "Europe/Berlin",
          currency: "EUR",
        });
        for (const person of members)
          await createRecord(tx, "site_member", {
            site_id: site.id,
            person_id: person,
          });
        return site;
      });
    },

    httpTransport(person: string, device: string): Transport {
      return httpTransport({
        baseUrl: "http://hum.test",
        headers: harness.headers(person, device),
        fetch: async (url, init) => app.request(url, init),
      });
    },

    device(
      person: string,
      deviceId: string,
      wrap: (t: Transport) => Transport = (t) => t,
    ): Device {
      const dbPath = path.join(tmp, `${deviceId}.sqlite`);
      const transport = wrap(harness.httpTransport(person, deviceId));
      const open = () => {
        const store = DeviceStore.open(nodeSqliteDriver(dbPath));
        stores.push(store);
        return { store, engine: new SyncEngine(store, transport) };
      };
      const device: Device = {
        ...open(),
        transport,
        dbPath,
        restart() {
          try {
            device.store.close();
          } catch {
            // A kill in the middle of a sync already closed it.
          }
          Object.assign(device, open());
        },
      };
      return device;
    },

    async close() {
      for (const store of stores) {
        try {
          store.close();
        } catch {
          // Already closed by a restart.
        }
      }
      fs.rmSync(tmp, { recursive: true, force: true });
      await db.close();
    },
  };
  return harness;
}

export type SyncHarness = Awaited<ReturnType<typeof startSyncHarness>>;

export async function count(
  pool: pg.Pool,
  sql: string,
  params: unknown[] = [],
): Promise<number> {
  const res = await pool.query<{ n: string }>(sql, params);
  return Number(res.rows[0]?.n ?? 0);
}
