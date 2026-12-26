import { can, type Role } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { AppState } from "react-native";
import { approvalApi } from "./api.ts";
import { labourSeen } from "./labour.ts";
import { approvalStore } from "./store.ts";

export type PhoneApprovals = NonNullable<ReturnType<typeof useApprovals>>;
export function useApprovals(options: {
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
  const enabled = held.some((r) => can(r, "decideWorkOrderApproval"));
  const roles = held.join();
  const store = useMemo(
    () =>
      approvalStore(
        approvalApi(server, token),
        siteId ?? "",
        personId,
        refreshOrders,
      ),
    [server, token, siteId, personId, refreshOrders],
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
      ? labourSeen(
          device,
          siteId,
          { roles: roles ? (roles.split(",") as Role[]) : [] },
          wholeSites.includes(siteId),
        )
      : null;
  }, [device, siteId, roles, wholeSites, revision]);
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
  return siteId ? { store, queue } : null;
}
