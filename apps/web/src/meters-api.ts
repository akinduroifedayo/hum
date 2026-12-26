import type { Meter, MeterHistory, MeterSummary } from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  type Result,
  readingAgentWrites,
} from "./api-call.ts";

export interface NewReading {
  id: string;
  value: number;
  source: "typed";
  recorded_at: string;
}

export interface MeterFields {
  name: string;
  kind?: Meter["kind"];
  unit?: string;
  flag_multiple?: number;
  starting_reading?: NewReading;
}

export type MeterDecision =
  | { kind: "confirm"; reading_id: string }
  | { kind: "void"; reading_id: string; reason: string }
  | {
      kind: "rollover" | "replacement";
      reading_id?: string;
      old_final: number;
      new_start: number;
      effective_at: string;
    };

interface MeterError {
  error: string;
}

export type MeterResult<T> = Result<T, MeterError>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createMetersApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(readingAgentWrites(fetchImpl), (body) =>
    isObject(body) && typeof body.error === "string"
      ? { error: body.error }
      : null,
  );
  const sitePath = (site: string) => `/api/sites/${encodeURIComponent(site)}`;
  const meters = (site: string, asset: string) =>
    `${sitePath(site)}/assets/${encodeURIComponent(asset)}/meters`;
  const meter = (site: string, id: string) =>
    `${sitePath(site)}/meters/${encodeURIComponent(id)}`;
  return {
    list: (site: string, asset: string) =>
      call(meters(site, asset), { method: "GET" }, (body) => {
        if (!isObject(body) || !Array.isArray(body.meters))
          throw new Error("meters");
        return body.meters as MeterSummary[];
      }),
    detail: (site: string, id: string) =>
      call(meter(site, id), { method: "GET" }, (body) => {
        if (
          !isObject(body) ||
          !isObject(body.meter) ||
          !Array.isArray(body.readings) ||
          !Array.isArray(body.decisions) ||
          !Array.isArray(body.confirmed)
        )
          throw new Error("meter");
        return {
          ...(body as unknown as MeterHistory),
          pm_plans: Array.isArray(body.pm_plans) ? body.pm_plans : [],
        };
      }),
    save: (site: string, asset: string, id: string | null, body: MeterFields) =>
      call(
        id ? meter(site, id) : meters(site, asset),
        { method: id ? "PATCH" : "POST", body },
        () => null,
      ),
    record: (site: string, id: string, body: NewReading) =>
      call(`${meter(site, id)}/readings`, { method: "POST", body }, () => null),
    recordAsset: (
      site: string,
      asset: string,
      readings: (NewReading & { meter_id: string })[],
    ) =>
      call(
        `${meters(site, asset)}/readings`,
        { method: "POST", body: { readings } },
        () => null,
      ),
    decide: (site: string, id: string, body: MeterDecision) =>
      call(
        `${meter(site, id)}/decisions`,
        { method: "POST", body },
        () => null,
      ),
  };
}
