// Standalone simulator entry only. Never imported by index.ts.
import { registerRootComponent } from "expo";
import { type ContextType, useEffect, useState } from "react";
import { ActivityIndicator, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { authApi } from "./src/auth/api";
import { newDeviceId } from "./src/auth/device-id";
import { newProfile, type Profile } from "./src/auth/profile";
import { PurchaseHarness } from "./src/parts/PurchaseFixtureScreen";
import { SignedIn } from "./src/SignedIn";

const server = "http://127.0.0.1:5186";
type Harness = NonNullable<ContextType<typeof PurchaseHarness>>;
async function connect() {
  const reply = await fetch(server + "/fixture", {
    method: "POST",
    headers: { "x-hum-phone": "1110" },
  });
  if (!reply.ok) throw Error("bootstrap");
  const { token, personId, siteId, binId, jobId, offer } = await reply.json();
  const session = () => authApi(server).session(token);
  const first = await session();
  if (first.kind !== "ok" || first.value.person.id !== personId)
    throw Error("session");
  const seen = new WeakSet();
  const harness: Harness = {
    personId,
    port: {
      siteId,
      binId,
      jobId,
      comments: {
        personId: () => personId,
        newId: newDeviceId,
        async request(path, body) {
          const response = await fetch(server + "/api" + path, {
            method: body === undefined ? "GET" : "POST",
            headers: {
              authorization: "Bearer " + token,
              "content-type": "application/json",
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          });
          const result = await response.json();
          if (!response.ok) throw Error(result.error);
          return result;
        },
      },
      photos: {
        async putPart(id, index, bytes, digest) {
          const response = await fetch(
            `${server}/api/media/${encodeURIComponent(id)}/parts/${index}`,
            {
              method: "PUT",
              headers: {
                authorization: "Bearer " + token,
                "content-type": "application/octet-stream",
                "x-hum-part-sha256": digest,
              },
              body: new Uint8Array(bytes).buffer,
            },
          );
          if (!response.ok) throw Error("photo_upload");
        },
        content: (id) => ({
          uri: `${server}/api/media/${encodeURIComponent(id)}/content`,
          headers: { authorization: "Bearer " + token },
        }),
      },
      offerIds: new Map([["north-box", offer]]),
      async request(path, method, body) {
        const response = await fetch(server + "/api" + path, {
          method,
          headers: {
            authorization: "Bearer " + token,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw Error("refused");
        return (await response.json()).request;
      },
    },
    open(enter) {
      enter?.();
    },
    async ready(client, writes, refresh) {
      if (seen.has(client)) return;
      seen.add(client);
      const id = await writes.submit({ ...client.draft(), jobUnits: "2" });
      const request = client.rows.find((row) => row.id === id);
      if (!request) return;
      client.as("Manager");
      const approved = await writes.act(request, "approve");
      client.as("Storekeeper");
      const approvedRequest = client.rows.find((row) => row.id === id);
      if (approved && approvedRequest)
        await writes.act(approvedRequest, "create");
      refresh();
    },
  };
  return { token, session, harness, profile: newProfile(server, first.value) };
}
function Fixture() {
  const [state, set] = useState<Awaited<ReturnType<typeof connect>>>();
  const [error, fail] = useState("");
  useEffect(() => {
    connect()
      .then(set)
      .catch((e) => fail(e.message));
  }, []);
  const change = (fn: (p: Profile) => Profile) =>
    set((old) => old && { ...old, profile: fn(old.profile) });
  const session = state?.session;
  useEffect(() => {
    if (!session) return;
    const timer = setInterval(async () => {
      const answer = await session();
      if (answer.kind === "ok") change((p) => ({ ...p, view: answer.value }));
      else fail("session lost");
    }, 1500);
    return () => clearInterval(timer);
  }, [session]);
  if (error || !state)
    return <ActivityIndicator accessibilityLabel={error || "Connecting"} />;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PurchaseHarness.Provider value={state.harness}>
          <SignedIn
            platform={Platform.OS === "ios" ? "ios" : "android"}
            profile={state.profile}
            token={state.token}
            via="sign-in"
            onProfile={change}
            onLost={() => fail("lost")}
            onSignOut={() => fail("signed out")}
            onDesignTokens={() => {}}
          />
        </PurchaseHarness.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
registerRootComponent(Fixture);
