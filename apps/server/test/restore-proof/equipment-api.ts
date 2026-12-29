import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mediaDigest, sha256 } from "@hum/sync";
import type pg from "pg";
import type { AiGateway } from "../../src/ai.ts";
import { createApp } from "../../src/app.ts";
import { createAssetTypesService } from "../../src/asset-types.ts";
import { sweepIntervalProposals } from "../../src/pm-interval-look.ts";
import { createPmIntervalProposalsService } from "../../src/pm-interval-proposal.ts";
import { createPmsService, runPmSweep } from "../../src/pms.ts";
import { type SyncHarness, services } from "../sync-harness.ts";
import { Answer, installOf } from "./answer.ts";

const DAY_MS = 86_400_000;

/** How many days the plant has run: day 0 is this long ago, the last day is today. */
export const LAST_DAY = 60;

/** Hum's sweeps walk every site. This pool offers them one site's PMs, so another data set's PMs stay as they were. */
export function onlySite(pool: pg.Pool, site: string): pg.Pool {
  const query = async (text: string, values?: unknown[]) => {
    const result = await pool.query(text, values);
    return {
      ...result,
      rows: result.rows.filter((r) => !("site_id" in r) || r.site_id === site),
    };
  };
  return new Proxy(pool, {
    get(target, key) {
      if (key === "query") return query;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The real API at one site on the plant's own clock, which only moves forward. */
export function plantApi(h: SyncHarness, site: string) {
  const start = Date.now() - LAST_DAY * DAY_MS;
  let today = 0;
  let proposal: object = {};
  const at = (day: number) => new Date(start + day * DAY_MS);
  const now = () => at(today).getTime();
  const pool = onlySite(h.appPool, site);
  const gateway: AiGateway = {
    ready: async (id) => id === site,
    send: async () => ({ sent: true, status: 200, body: { proposal } }),
  };
  const plant = services(h.appPool, undefined, undefined, now);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...plant,
      assetTypes: createAssetTypesService({ pool: h.appPool }),
      pmIntervalProposals: createPmIntervalProposalsService({
        pool: h.appPool,
        gateway,
        pms: createPmsService(h.appPool, now),
      }),
    },
  });

  async function send(
    token: string,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> {
    const raw = body instanceof Uint8Array;
    const res = await app.request(`http://hum.test/api${path}`, {
      method,
      headers: {
        ...h.bearer(token),
        "content-type": raw ? "application/octet-stream" : "application/json",
        ...headers,
      },
      ...(body !== undefined && { body: raw ? body : JSON.stringify(body) }),
    });
    const json = res.headers.get("content-type")?.includes("json");
    const answer = json ? await res.json() : null;
    assert.ok(
      res.ok,
      `${method} ${path}: ${res.status} ${JSON.stringify(answer)}`,
    );
    return new Answer(answer, `${method} ${path}`);
  }

  return {
    at,
    send,
    post: (token: string, path: string, body: unknown = {}) =>
      send(token, "POST", path, body),
    date: (day: number) => at(day).toISOString().slice(0, 10),

    /** Moves the clock and runs the scheduler's tick, which works out the days between. */
    async day(to: number) {
      assert.ok(to >= today && to <= LAST_DAY);
      today = to;
      await runPmSweep(pool, at(to));
    },

    /** Lets the AI look at the ended cycles, with this proposal as its answer. */
    async lookAtIntervals(answer: object) {
      proposal = { check: null, reading: null, work_orders: [], ...answer };
      const kept = await sweepIntervalProposals(pool, gateway, at(today), 50);
      assert.equal(kept, 1);
    },

    async phone(token: string, path: string, change: object) {
      const answer = await send(token, "POST", path, {
        changes: [
          {
            change_id: randomUUID(),
            site_id: site,
            base: {},
            made_at: at(today).toISOString(),
            queued_install: await installOf(pool),
            ...change,
          },
        ],
      });
      return answer.get("receipts").get(0);
    },

    /** Makes review decisions final once their Undo time is over. The clock is weeks behind, so another data set's are not due yet. */
    settleReviews: () => plant.sync.finalizeDue(),

    async addDocument(token: string, document: object, bytes: Uint8Array) {
      const digest = mediaDigest([sha256(bytes)]);
      const made = await send(token, "POST", "/documents", {
        ...document,
        file: {
          version_id: randomUUID(),
          file_name: "procedure.pdf",
          mime_type: "application/pdf",
          byte_size: bytes.length,
          part_size: 64 * 1024,
          part_count: 1,
          digest,
        },
      });
      const id = made.get("version_id").text();
      const version = `/document-versions/${id}`;
      await send(token, "PUT", `${version}/parts/0`, bytes, {
        "x-hum-part-sha256": createHash("sha256").update(bytes).digest("hex"),
      });
      return { id: made.get("document_id").text(), version, digest };
    },
  };
}
