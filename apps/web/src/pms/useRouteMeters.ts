import type { MeterSummary } from "@hum/session";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createMetersApi } from "../meters-api.ts";
import { pmFailure } from "../pms-model.ts";

const api = createMetersApi();

export interface StopMeters {
  meters: MeterSummary[];
  failed: boolean;
}

/**
 * The live meters of a route's assets, by asset id (#522): the page names a
 * stop's readings with them and the builder picks from them. An asset that
 * isn't in the map yet is still loading.
 */
export function useRouteMeters({
  siteId,
  assetIds,
  online,
  onSignedOut,
}: {
  siteId: string;
  assetIds: readonly string[];
  online: boolean;
  onSignedOut: () => void;
}) {
  const [byAsset, setByAsset] = useState<ReadonlyMap<string, StopMeters>>(
    new Map(),
  );
  const asked = useRef(new Set<string>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(
    async (asset: string) => {
      asked.current.add(asset);
      const result = await api.list(siteId, asset);
      if (!live.current) return;
      if (!result.ok && pmFailure(result.error) === "signed_out")
        return onSignedOut();
      if (!result.ok) asked.current.delete(asset);
      setByAsset((was) =>
        new Map(was).set(
          asset,
          result.ok
            ? {
                meters: result.value,
                failed: false,
              }
            : { meters: was.get(asset)?.meters ?? [], failed: true },
        ),
      );
    },
    [siteId, onSignedOut],
  );

  const key = assetIds.join(",");
  useEffect(() => {
    if (!online) return;
    for (const asset of key ? key.split(",") : [])
      if (!asked.current.has(asset)) void load(asset);
  }, [key, online, load]);

  return useMemo(() => ({ byAsset, reload: load }), [byAsset, load]);
}

export type RouteMeters = ReturnType<typeof useRouteMeters>;
