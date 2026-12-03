import {
  currentRole,
  currentSite,
  pickableAssetTypes,
  type Role,
  roles,
  sessionFromView,
} from "@hum/session";
import { type DeviceStore, httpTransport, SyncEngine } from "@hum/sync/device";
import type { NativePlatform } from "@hum/tokens";
import { useNetworkState } from "expo-network";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, StyleSheet, View } from "react-native";
import { AssetTypesScreen } from "./asset-types/AssetTypesScreen";
import { assetTypesApi } from "./asset-types/api.ts";
import { phoneTypesCache } from "./asset-types/storage.ts";
import { authApi } from "./auth/api.ts";
import { firstRun, noSite, signOut } from "./auth/copy.ts";
import type { Profile } from "./auth/profile.ts";
import { credentialFetch, devBuild } from "./auth/server.ts";
import {
  type CheckEvent,
  nextCheck,
  RECHECK_MS,
  type SessionCheck,
} from "./auth/session-check.ts";
import { AuthFrame, PrimaryButton } from "./auth/ui";
import type { LocationsData } from "./locations/AssetsTab";
import { editLocations, locationsOf } from "./locations/store.ts";
import { newPeopleMemory } from "./people/model.ts";
import { PeopleScreen } from "./people/PeopleScreen";
import type { StoreStatus } from "./shell/copy";
import { DevGroup } from "./shell/DevGroup";
import { PhoneShell } from "./shell/PhoneShell";
import { previewAs } from "./shell/session";
import type { ManageOverlay } from "./shell/sheet.ts";
import {
  type Connection,
  liveStatus,
  type Preview,
  previewStatuses,
} from "./shell/sync";
import { ShellProvider } from "./shell/ui";
import { notOnDevice } from "./sites/copy.ts";
import { mayOpenSite, withSavedSite } from "./sites/open.ts";
import { SitesScreen } from "./sites/SitesScreen";
import { openPhoneStore } from "./sync";
import { watchSession } from "./sync/person-store.ts";

const next = <T,>(items: readonly T[], item: T) =>
  items[(items.indexOf(item) + 1) % items.length] as T;

/**
 * The shell for a signed-in person, on their own sync store. When it opens it
 * pushes then pulls once; opened at launch, it also asks the server whether
 * the session still stands, staying in the shell when no answer comes and
 * asking again on foreground and every minute until one does.
 */
export function SignedIn({
  platform,
  profile,
  token,
  via,
  onProfile,
  onLost,
  onSignOut,
  onDesignTokens,
}: {
  platform: NativePlatform;
  profile: Profile;
  token: string;
  via: "boot" | "sign-in" | "setup";
  onProfile: (change: (profile: Profile) => Profile) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onSignOut: () => void;
  onDesignTokens: () => void;
}) {
  const { server } = profile;
  const personId = profile.view.person.id;
  const store = useRef<DeviceStore | null>(null);
  const [storeStatus, setStoreStatus] = useState<StoreStatus>({
    status: "opening",
  });
  const [serverConnection, setServerConnection] =
    useState<Connection>("online");
  const network = useNetworkState();
  const networkDown = network.isConnected === false;
  const connection = networkDown ? "offline" : serverConnection;
  const [syncFailed, setSyncFailed] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [screen, setScreen] = useState<ManageOverlay | null>(null);
  const people = useRef(newPeopleMemory());
  /** Live asset types at the open site, by site id, as the phone last saw them. */
  const [typesCounts, setTypesCounts] = useState<Record<string, number>>({});
  /** Bumped after every local write and sync, so screens read the store again. */
  const [revision, setRevision] = useState(0);
  const refresh = useRef(() => {});
  const syncNow = useRef(() => {});
  const wasOffline = useRef(networkDown);
  useEffect(() => {
    if (wasOffline.current && !networkDown) refresh.current();
    wasOffline.current = networkDown;
  }, [networkDown]);
  const callbacks = useRef({ onProfile, onLost });
  callbacks.current = { onProfile, onLost };

  useEffect(() => {
    let live = true;
    let opened: DeviceStore;
    try {
      opened = openPhoneStore(server, personId);
    } catch (err) {
      console.error("phone store failed to open:", err);
      setStoreStatus({
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    store.current = opened;
    setStoreStatus({ status: "ready", pending: opened.pendingCount() });
    const lost = (error: "signed_out" | "session_ended") => {
      if (live) callbacks.current.onLost(error);
    };
    const engine = new SyncEngine(
      opened,
      watchSession(
        httpTransport({
          baseUrl: server,
          token: () => token,
          fetch: credentialFetch(server, devBuild),
        }),
        lost,
      ),
    );

    // One push and pull at a time; a change made meanwhile goes up right after.
    let running = false;
    let again = false;
    const sync = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const pushed = await engine.push();
        const pulled = pushed && (await engine.pull());
        if (!live) return;
        setStoreStatus({ status: "ready", pending: opened.pendingCount() });
        if (pulled) {
          setServerConnection("online");
          setSyncFailed(false);
          callbacks.current.onProfile((p) => ({ ...p, syncedAt: Date.now() }));
        } else setServerConnection("offline");
      } catch (err) {
        if (!live) return;
        console.error("sync failed:", err);
        setStoreStatus({ status: "ready", pending: opened.pendingCount() });
        setSyncFailed(true);
      } finally {
        running = false;
        if (live) setRevision((r) => r + 1);
      }
      if (again && live) {
        again = false;
        sync();
      }
    };
    sync();
    syncNow.current = sync;

    let check: SessionCheck = "done";
    let timer: ReturnType<typeof setInterval> | undefined;
    const ask = () =>
      authApi(server)
        .session(token)
        .then((answer) => {
          if (!live) return;
          if (answer.kind === "ok") {
            setServerConnection("online");
            callbacks.current.onProfile((p) => ({ ...p, view: answer.value }));
          } else if (answer.kind === "unreachable")
            setServerConnection("offline");
          else if (
            answer.error.error === "session_ended" ||
            answer.error.error === "signed_out"
          )
            lost(answer.error.error);
          move({ type: "answer", answer });
        });
    const move = (event: CheckEvent) => {
      const was = check;
      check = nextCheck(check, event);
      if (check === "failing")
        timer ??= setInterval(() => move({ type: "tick" }), RECHECK_MS);
      else {
        clearInterval(timer);
        timer = undefined;
      }
      if (check === "due" && was !== "due") ask();
    };
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") move({ type: "foreground" });
    });
    if (via === "boot") {
      check = "due";
      ask();
    }
    refresh.current = () => {
      sync();
      ask();
    };

    return () => {
      live = false;
      foreground.remove();
      clearInterval(timer);
      refresh.current = () => {};
      syncNow.current = () => {};
      store.current = null;
      opened.close();
    };
  }, [server, personId, token, via]);

  const confirmSignOut = () => {
    const pending = store.current?.pendingCount() ?? 0;
    if (pending === 0) return onSignOut();
    Alert.alert(signOut.title(pending), signOut.body, [
      { text: signOut.cancel, style: "cancel" },
      { text: signOut.confirm, onPress: onSignOut },
    ]);
  };

  const session = sessionFromView(profile.view, profile.siteCode ?? undefined);
  const siteId = session ? currentSite(session).id : null;
  const ready = storeStatus.status === "ready";
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks a write or sync the store ref can't show
  const nodes = useMemo(
    () =>
      ready && siteId && store.current
        ? locationsOf(store.current, siteId)
        : [],
    [ready, siteId, revision],
  );
  const typesScope = `${server}|${personId}|${siteId}`;
  const typeCache = useMemo(
    () => (siteId ? phoneTypesCache({ server, personId, siteId }) : null),
    [server, personId, siteId],
  );
  const savedTypesCount = useMemo(() => {
    const saved = typeCache?.list();
    return saved ? pickableAssetTypes(saved.value.types).length : null;
  }, [typeCache]);
  const mayReadTypes = session !== null && currentRole(session) !== "Requester";
  useEffect(() => {
    if (
      !siteId ||
      !typeCache ||
      !mayReadTypes ||
      connection !== "online" ||
      typeCache.list()
    )
      return;
    let current = true;
    void assetTypesApi(server, token, siteId)
      .list(true)
      .then((answer) => {
        if (!current || answer.kind !== "ok" || typeCache.list()) return;
        typeCache.saveList(answer.value, Date.now());
        const count = pickableAssetTypes(answer.value.types).length;
        setTypesCounts((counts) => ({ ...counts, [typesScope]: count }));
      });
    return () => {
      current = false;
    };
  }, [connection, mayReadTypes, server, siteId, token, typeCache, typesScope]);
  if (!session)
    return (
      <ShellProvider platform={platform}>
        <NoSite onSignOut={confirmSignOut} />
      </ShellProvider>
    );
  const shown = __DEV__ && role ? previewAs(role, session) : session;
  const typesSite = currentSite(session);
  const typesCount = typesCounts[typesScope] ?? savedTypesCount;

  const openSite = (code: string): boolean => {
    const site = session.sites.find((s) => s.code === code);
    if (!site) return false;
    const onDevice = store.current?.record("site", site.id) !== undefined;
    if (!mayOpenSite({ onDevice }, connection)) {
      Alert.alert(
        notOnDevice.title(site.name),
        notOnDevice.body(currentSite(session).name),
        [{ text: notOnDevice.ok }],
      );
      return false;
    }
    onProfile((p) => ({ ...p, siteCode: code }));
    if (!onDevice) refresh.current();
    return true;
  };
  const opened = store.current;
  const locations: LocationsData = {
    nodes,
    loading:
      storeStatus.status === "opening" ||
      (opened?.record("site", currentSite(session).id) === undefined &&
        connection === "online" &&
        !syncFailed),
    edit: opened
      ? (edit) => {
          const result = editLocations(opened, currentSite(session).id, edit);
          if (result.ok) {
            setStoreStatus({ status: "ready", pending: opened.pendingCount() });
            setRevision((r) => r + 1);
            syncNow.current();
          }
          return result;
        }
      : null,
  };
  const live = liveStatus({
    pending: storeStatus.status === "ready" ? storeStatus.pending : 0,
    connection,
    syncedAt: profile.syncedAt,
    failed: syncFailed,
    now: Date.now(),
  });
  const shellStatus = preview?.status ?? live;

  return (
    <View style={styles.fill}>
      <PhoneShell
        platform={platform}
        session={shown}
        status={shellStatus}
        openingMessage={
          via === "setup"
            ? firstRun.done(
                profile.view.organisation.name,
                currentSite(session).name,
              )
            : undefined
        }
        onSiteChange={openSite}
        screen={screen}
        onOpenScreen={setScreen}
        typesCount={typesCount}
        onSignOut={confirmSignOut}
        locations={locations}
        sheetFooter={
          __DEV__ ? (
            <DevGroup
              server={server}
              role={role ?? currentRole(session)}
              syncState={preview?.name ?? "Live"}
              store={storeStatus}
              onNextRole={() =>
                setRole(next(roles, role ?? currentRole(session)))
              }
              onNextSyncState={() =>
                setPreview(
                  preview === previewStatuses.at(-1)
                    ? null
                    : preview
                      ? next(previewStatuses, preview)
                      : previewStatuses[0],
                )
              }
              onDesignTokens={onDesignTokens}
            />
          ) : null
        }
      />
      {screen === "asset-types" ? (
        <ShellProvider platform={platform}>
          <AssetTypesScreen
            view={profile.view}
            site={typesSite}
            server={server}
            token={token}
            connection={connection}
            status={shellStatus}
            onCount={(n) =>
              setTypesCounts((was) =>
                was[typesScope] === n ? was : { ...was, [typesScope]: n },
              )
            }
            onLost={onLost}
            onClose={() => setScreen(null)}
          />
        </ShellProvider>
      ) : null}
      {screen === "sites" ? (
        <ShellProvider platform={platform}>
          <SitesScreen
            view={profile.view}
            currentCode={session.currentSiteCode}
            server={server}
            token={token}
            connection={connection}
            onChanged={(saved) => {
              if (saved)
                onProfile((p) => {
                  const next = withSavedSite(
                    p.view,
                    session.currentSiteCode,
                    saved,
                  );
                  return { ...p, view: next.view, siteCode: next.openCode };
                });
              refresh.current();
            }}
            onLost={onLost}
            onClose={() => setScreen(null)}
          />
        </ShellProvider>
      ) : null}
      {screen === "people" ? (
        <ShellProvider platform={platform}>
          <PeopleScreen
            view={profile.view}
            site={currentSite(session)}
            server={server}
            token={token}
            connection={connection}
            status={shellStatus}
            memory={people.current}
            onChanged={() => refresh.current()}
            onLost={onLost}
            onClose={() => setScreen(null)}
          />
        </ShellProvider>
      ) : null}
    </View>
  );
}

/** A person who belongs to no site yet (choosing and joining sites are #65 and #66). */
function NoSite({ onSignOut }: { onSignOut: () => void }) {
  return (
    <AuthFrame
      title={noSite.title}
      help={noSite.body}
      primary={<PrimaryButton label={signOut.confirm} onPress={onSignOut} />}
    >
      {null}
    </AuthFrame>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
