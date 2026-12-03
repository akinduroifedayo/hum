import { currentRole, type Role, roles, sampleSession } from "@hum/session";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useHumAppearance } from "./src/appearance";
import type { StoreStatus } from "./src/shell/copy";
import { DevGroup } from "./src/shell/DevGroup";
import { PhoneShell } from "./src/shell/PhoneShell";
import { previewAs } from "./src/shell/session";
import { previewStatuses } from "./src/shell/sync";
import { openPhoneStore } from "./src/sync";
import { TokensSample } from "./src/TokensSample";

const platform = Platform.OS === "android" ? "android" : "ios";

const next = <T,>(items: readonly T[], item: T) =>
  items[(items.indexOf(item) + 1) % items.length] as T;

export function App() {
  const { scheme } = useHumAppearance();
  const [role, setRole] = useState<Role>(currentRole(sampleSession));
  const [preview, setPreview] = useState(previewStatuses[0]);
  const [showTokens, setShowTokens] = useState(false);
  const [storeStatus, setStoreStatus] = useState<StoreStatus>({
    status: "opening",
  });

  // Opens the sync store at start, so the bundle carries it; the shell shows
  // sample sync states until offline records (#75) land.
  useEffect(() => {
    try {
      const store = openPhoneStore();
      const pending = store.pendingCount();
      console.log(`phone store ready, ${pending} changes waiting`);
      setStoreStatus({ status: "ready", pending });
      return () => store.close();
    } catch (err) {
      console.error("phone store failed to open:", err);
      setStoreStatus({
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      {showTokens ? (
        <TokensSample onClose={() => setShowTokens(false)} />
      ) : (
        <PhoneShell
          platform={platform}
          session={previewAs(role)}
          status={preview.status}
          sheetFooter={
            __DEV__ ? (
              <DevGroup
                role={role}
                syncState={preview.name}
                store={storeStatus}
                onNextRole={() => setRole(next(roles, role))}
                onNextSyncState={() =>
                  setPreview(next(previewStatuses, preview))
                }
                onDesignTokens={() => setShowTokens(true)}
              />
            ) : null
          }
        />
      )}
    </SafeAreaProvider>
  );
}
