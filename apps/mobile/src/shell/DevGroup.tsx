import { t } from "@hum/i18n/mobile";
import type { HealthResponse } from "@hum/server/health";
import { useCallback, useEffect, useState } from "react";
import { humFetch } from "../auth/server.ts";
import { type StoreStatus, sheet, storeLine } from "./copy.ts";
import { SheetButton, SheetSection } from "./SiteSheet";

type HealthState =
  | { status: "checking" }
  | { status: "loaded"; body: HealthResponse }
  | { status: "failed"; error: string };

async function fetchHealth(server: string): Promise<HealthState> {
  try {
    const res = await humFetch(`${server}/health`, {});
    return { status: "loaded", body: (await res.json()) as HealthResponse };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function healthLine(server: string, state: HealthState): string {
  switch (state.status) {
    case "checking":
      return t("mobile.shell.DevGroup.healthLine");
    case "failed":
      return t("mobile.shell.DevGroup.healthLine.2", {
        server,
        error: state.error,
      });
    case "loaded":
      return t("mobile.shell.DevGroup.healthLine.5", {
        value:
          state.body.database === "reachable"
            ? t("mobile.shell.DevGroup.healthLine.3")
            : t("mobile.shell.DevGroup.healthLine.4"),
      });
  }
}

export function DevGroup({
  server,
  role,
  syncState,
  store,
  onNextRole,
  onNextSyncState,
  onDesignTokens,
}: {
  server: string;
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
    fetchHealth(server).then(setHealth);
  }, [server]);
  useEffect(check, [check]);

  return (
    <SheetSection title={sheet.devGroup}>
      <SheetButton label={sheet.devRole(role)} onPress={onNextRole} />
      <SheetButton label={sheet.devSync(syncState)} onPress={onNextSyncState} />
      <SheetButton label={sheet.designTokens} onPress={onDesignTokens} />
      <SheetButton
        label={healthLine(server, health)}
        chevron={false}
        onPress={check}
      />
      <SheetButton label={storeLine(store)} chevron={false} />
    </SheetSection>
  );
}
