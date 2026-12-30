import { can, type Role } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { AppState } from "react-native";
import {
  upgradeJourney,
  upgradeList,
  upgradeReader,
} from "../inbox/upgrade-orders.ts";
import type { Notifications } from "../inbox/useNotifications.ts";
import { approvalApi } from "./api.ts";
import { labourSeen } from "./labour.ts";
import { approvalStore } from "./store.ts";

export type PhoneApprovals = NonNullable<ReturnType<typeof useApprovals>>;
export function useApprovals(options: {
  notifications: Notifications;
  server: string;
  token: string;
  personId: string;
  refreshOrders: (() => void) | undefined;
  siteId: string | null;
  held: readonly Role[];
  /** What this phone synced, read again with each `revision`. */
  device: Pick<DeviceStore, "confirmedRecords"> | null;
  revision: number;
  /** The sites whose every page has come in. */
  wholeSites: readonly string[];
  online: boolean;
  syncedAt: number | string | null;
}) {
  const {
    server,
    token,
    personId,
    siteId,
    held,
    device,
    revision,
    wholeSites,
    online,
    syncedAt,
    refreshOrders,
  } = options;
  const accessLost = !!options.notifications.accessLost;
  const enabled =
    !accessLost && held.some((r) => can(r, "decideWorkOrderApproval"));
  const roles = [...held].sort().join();
  const store = useMemo(
    () =>
      approvalStore(
        approvalApi(server, token),
        siteId ?? "",
        personId,
        refreshOrders,
      ),
    [server, token, siteId, personId, refreshOrders, accessLost],
  );
  const queue = useSyncExternalStore(
    store.subscribe,
    () => store.state().queue,
  );
  useLayoutEffect(() => store.activate(), [store]);
  useLayoutEffect(() => store.setRoles(held), [store, held]);
  const labour = useMemo(() => {
    void revision;
    return device && siteId
      ? labourSeen(device, siteId, { roles: held }, wholeSites.includes(siteId))
      : null;
  }, [device, siteId, held, wholeSites, revision]);
  useLayoutEffect(() => store.setLabour(labour), [store, labour]);
  const connected = !!siteId && enabled && online;
  useLayoutEffect(() => store.connect(connected), [store, connected]);
  useEffect(() => {
    if (!connected) return;
    void syncedAt;
    void roles;
    const refresh = () => {
      if (AppState.currentState === "background") return;
      void store.queue();
      void store.load();
    };
    refresh();
    const subscription = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    const timer = setInterval(() => {
      if (store.state().id) refresh();
    }, 15000);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [store, connected, syncedAt, roles]);
  const { refresh, state } = options.notifications;
  const permitted = !!siteId && enabled;
  const journey = useMemo(() => {
    // A new identity or lost permission ends even a pending site switch.
    void server;
    void token;
    void personId;
    void permitted;
    return upgradeJourney();
  }, [server, token, personId, permitted]);
  useLayoutEffect(() => journey.forget, [journey]);
  const lastGrant = useRef({ siteId, roles });
  useLayoutEffect(() => {
    // Switching to the row's site can itself change the roles held there.
    if (
      lastGrant.current.siteId === siteId &&
      lastGrant.current.roles !== roles
    )
      journey.forget();
    lastGrant.current = { siteId, roles };
  }, [journey, siteId, roles]);
  const upgrades = useMemo(
    () =>
      upgradeList(
        upgradeReader(server, token),
        refresh,
        () => void store.queue(),
      ),
    [server, token, refresh, store],
  );
  const list = useSyncExternalStore(upgrades.subscribe, upgrades.snapshot);
  useLayoutEffect(() => {
    // A role holder can lose this grant and still approve other work.
    void roles;
    if (!permitted) upgrades.close();
    return upgrades.close;
  }, [upgrades, permitted, roles]);
  useLayoutEffect(() => upgrades.connect(connected), [upgrades, connected]);
  // A new snapshot can be just a local read mark or a badge recount.
  // Only a successful feed refresh advances savedAt.
  const lastFeed = useRef(state.saved?.savedAt);
  useLayoutEffect(() => {
    const saved = state.saved;
    const refreshed = saved?.savedAt !== lastFeed.current;
    lastFeed.current = saved?.savedAt;
    void upgrades.reconcile(saved?.rows ?? [], refreshed);
  }, [upgrades, state.saved]);
  return siteId
    ? {
        store,
        queue,
        upgrades: permitted ? { store: upgrades, list, journey } : undefined,
      }
    : null;
}
