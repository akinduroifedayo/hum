import type { HealthResponse } from "@hum/server/health";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useHumAppearance } from "./src/appearance";
import { resolveApiBaseUrl } from "./src/config";
import { TokensSample } from "./src/TokensSample";
import { openPhoneStore } from "./src/sync";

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

export function App() {
  const [showTokens, setShowTokens] = useState(false);
  const { colors } = useHumAppearance();
  const [state, setState] = useState<HealthState>({ status: "checking" });

  const check = useCallback(() => {
    setState({ status: "checking" });
    fetchHealth().then(setState);
  }, []);

  useEffect(check, [check]);

  // Opens the sync store at start, so the bundle carries it; no screen shows
  // it until the phone shell (#62) and offline records (#75) land.
  useEffect(() => {
    try {
      const store = openPhoneStore();
      console.log(`phone store ready, ${store.pendingCount()} changes waiting`);
      return () => store.close();
    } catch (err) {
      console.error("phone store failed to open:", err);
    }
  }, []);

  const server =
    state.status === "checking"
      ? "Checking..."
      : state.status === "loaded"
        ? "Reachable"
        : "Unreachable";
  const database =
    state.status === "loaded"
      ? state.body.database === "reachable"
        ? "Reachable"
        : "Unreachable"
      : state.status === "checking"
        ? "Checking..."
        : "Unknown";

  if (showTokens) {
    return (
      <>
        <StatusBar style="auto" />
        <TokensSample onClose={() => setShowTokens(false)} />
      </>
    );
  }

  const text = { color: colors.textPrimary };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <StatusBar style="auto" />
      <View style={styles.content}>
        <Text style={[styles.title, text]}>Hum</Text>
        <Text style={text}>Server: {server}</Text>
        <Text style={text}>Database: {database}</Text>
        {state.status === "failed" ? (
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Can't reach {apiBaseUrl} ({state.error}). Is pnpm dev running?
          </Text>
        ) : null}
        <Pressable
          onPress={check}
          disabled={state.status === "checking"}
          style={styles.button}
        >
          <Text style={{ color: colors.focus }}>Re-check</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowTokens(true)}
          style={styles.button}
        >
          <Text style={{ color: colors.focus }}>Design tokens</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 24, gap: 8 },
  title: { fontSize: 28, fontWeight: "600" },
  hint: { marginTop: 8 },
  button: { marginTop: 16, paddingVertical: 8 },
});
