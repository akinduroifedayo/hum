import {
  type PmMeterInfo,
  type PmRow,
  type PmShownState,
  pmNoForecast,
  pmRowFacts,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import { type Me, metersOf } from "../meters/data.ts";

/**
 * The meters behind a site's meter and combined PMs, from the readings on
 * this phone, so due readings and forecasts show offline too. Only synced
 * confirmed readings count: one still waiting to upload moves nothing yet.
 */
export function pmMetersOf(
  store: DeviceStore,
  siteId: string,
  pms: readonly PmRow[],
  me: Me,
  at: Date = new Date(),
): Map<string, PmMeterInfo> {
  const assets = new Set(
    pms.flatMap((pm) => (pm.meter_id ? [pm.asset_id] : [])),
  );
  if (!assets.size) return new Map();
  return new Map(
    metersOf(store, siteId, assets, me, at).map((view) => {
      const { meter, summary } = view;
      const last = summary.last_confirmed;
      return [
        meter.id,
        {
          id: meter.id,
          name: meter.name,
          unit: meter.unit,
          kind: meter.kind,
          last_confirmed: last && {
            value: last.value,
            at: new Date(last.at).toISOString(),
          },
          average_per_day: view.average,
          no_forecast: pmNoForecast({
            has_readings: view.history.readings.some((r) => !r.local),
            last_confirmed: last,
            no_forecast: view.noForecast,
          }),
          readings_to_check: summary.flagged,
        },
      ];
    }),
  );
}

/** A synced PM with the facts its `Next due` rows draw from. */
export function withMeterFacts(
  pm: PmRow,
  known: {
    state: PmShownState;
    siteShare: number;
    meters: ReadonlyMap<string, PmMeterInfo>;
    open: { due_on: string | null; due_reading: number | null } | null;
    today: string;
  },
): PmRow {
  const meter = pm.meter_id ? (known.meters.get(pm.meter_id) ?? null) : null;
  return { ...pm, state: known.state, ...pmRowFacts(pm, { ...known, meter }) };
}
