import type { HealthResponse } from "@hum/server/health";
import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import { resolveApiBaseUrl } from "../config";
import { type StoreStatus, sheet, storeLine } from "./copy.ts";
import { SheetButton, SheetSection } from "./SiteSheet";

const apiBaseUrl = resolveApiBaseUrl(
  Platform.OS,
  process.env.EXPO_PUBLIC_API_URL,
);

type HealthState =
  | { status: "checking" }
  | { status: "loaded"; body: HealthResponse }
  | { status: "failed"; error: string };

async function fetchHealth(): Promise<HealthState> {
  try {
    const res = await fetch(`${apiBaseUrl}/health`);
    return { status: "loaded", body: (await res.json()) as HealthResponse };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function healthLine(state: HealthState): string {
  switch (state.status) {
    case "checking":
      return "Server: Checking...";
    case "failed":
      return `Server: Unreachable (${apiBaseUrl}, ${state.error}). Is pnpm dev running?`;
    case "loaded":
      return `Server: Reachable · Database: ${
        state.body.database === "reachable" ? "Reachable" : "Unreachable"
      }`;
  }
}

export function DevGroup({
  role,
  syncState,
  store,
  onNextRole,
  onNextSyncState,
  onDesignTokens,
}: {
  role: string;
  syncState: string;
  store: StoreStatus;
  onNextRole: () => void;
  onNextSyncState: () => void;
  onDesignTokens: () => void;
}) {
  const [health, setHealth] = useState<HealthState>({ status: "checking" });
  const check = useCallback(() => {
    setHealth({ status: "checking" });
    fetchHealth().then(setHealth);
  }, []);
  useEffect(check, [check]);

  return (
    <SheetSection title={sheet.devGroup}>
      <SheetButton label={sheet.devRole(role)} onPress={onNextRole} />
      <SheetButton label={sheet.devSync(syncState)} onPress={onNextSyncState} />
      <SheetButton label={sheet.designTokens} onPress={onDesignTokens} />
      <SheetButton label={healthLine(health)} chevron={false} onPress={check} />
      <SheetButton label={storeLine(store)} chevron={false} />
    </SheetSection>
  );
}
