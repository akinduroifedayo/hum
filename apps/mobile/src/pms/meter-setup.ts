import type { MeterSummary } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import type { MeterAsset, MetersContext } from "../meters/context.ts";
import {
  type Me,
  metersOf,
  type PhoneMeterActions,
  phoneMeterActions,
} from "../meters/data.ts";

/** What the trigger setup reads about an asset's meters, and `Add meter`. */
export interface PmSetupMeters {
  /** The asset's meters on this phone; null while the first sync runs. */
  of: (assetId: string) => readonly MeterSummary[] | null;
  /** The first sync failed: the phone has no meters to offer. */
  failed: boolean;
  retry: () => void;
  /** The #517 sheet's needs, for someone who may add a meter online; else null. */
  add: (asset: MeterAsset) => {
    context: MetersContext;
    asset: MeterAsset;
    actions: PhoneMeterActions;
  } | null;
}

export function pmSetupMeters(
  store: DeviceStore,
  siteId: string,
  me: Me,
  context: ((notify: MetersContext["notify"]) => MetersContext) | null,
): PmSetupMeters {
  const known = context?.(() => {}) ?? null;
  return {
    of: (assetId) =>
      known?.load === "loading"
        ? null
        : metersOf(store, siteId, assetId, me).map((view) => view.summary),
    failed: known?.load === "failed",
    retry: () => known?.retry(),
    add: (asset) => {
      if (!known) return null;
      const actions = phoneMeterActions(known.session, known.online, false);
      return actions.edit ? { context: known, asset, actions } : null;
    },
  };
}
