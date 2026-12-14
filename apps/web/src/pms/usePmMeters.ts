import type { AssetRow, Session } from "@hum/session";
import { useState } from "react";
import { useMeters } from "../meters/useMeters.ts";

const noop = () => {};

/** The meters of the asset a PM's setup or version names (#519). */
export function usePmMeters(at: {
  session: Session;
  available: boolean;
  scope: string;
  site: string;
  assets: readonly AssetRow[];
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const [assetId, setAssetId] = useState("");
  const asset = at.assets.find((a) => a.id === assetId) ?? null;
  const meters = useMeters({
    session: at.session,
    available: at.available,
    scope: at.scope,
    site: at.site,
    asset,
    active: at.active,
    online: at.online,
    onSignedOut: at.onSignedOut,
    onSaved: noop,
  });
  return { meters, assetId, setAssetId };
}

export type PmMeters = ReturnType<typeof usePmMeters>;
