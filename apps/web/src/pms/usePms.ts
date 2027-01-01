import {
  type AssetRow,
  documentPowersIn,
  type LocationRow,
  type PmAfterSave,
  type PmStateFilter,
  pmCapabilities,
  type RouteDetail,
  type Session,
  type SiteCrew,
  type WorkSubType,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Result } from "../api-call.ts";
import type { AssetsApi } from "../assets-api.ts";
import type { DocumentsApi } from "../documents-api.ts";
import type { LocationsApi } from "../locations-api.ts";
import {
  createPmsApi,
  isRouteDetail,
  type PmAnswer,
  type PmDetail,
} from "../pms-api.ts";
import type { PmContentRow, PmScreen } from "../pms-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

const api = createPmsApi();

interface Saved<T> {
  value: T;
  at: string;
}

interface ReadAccess {
  cache: object;
}

interface SavedRead<T> extends Saved<T> {
  access?: ReadAccess;
  /** The key's `change` when this answer was asked for. */
  change?: number;
}

/** Online evidence must come from this opening; offline copies stay in their access scope. */
export function savedPmRead<T>(
  saved: SavedRead<T> | undefined,
  access: ReadAccess | undefined,
  online: boolean,
): Saved<T> | undefined {
  if (!access) return saved;
  return (
    online
      ? saved?.access === access
      : saved?.access?.cache === access.cache
  )
    ? saved
    : undefined;
}

export const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];
const REFUSED = ["role_refused", "not_found"];

/** One read, kept per key so a saved copy shows offline and after a failed refresh. */
export function usePmRead<T>(
  key: string,
  enabled: boolean,
  online: boolean,
  load: () => Promise<Result<T, { error: string }>>,
  onSignedOut: () => void,
  opening?: ReadAccess,
) {
  const [saved, setSaved] = useState(new Map<string, SavedRead<T>>());
  const [failed, setFailed] = useState<{
    key: string;
    error: string;
    access: ReadAccess | undefined;
    change: number;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // How often each key was changed by a write whose answer didn't hold it. Only
  // a read asked for after the latest change confirms the key.
  const [changes, setChanges] = useState<ReadonlyMap<string, number>>(
    new Map(),
  );
  const latest = useRef(changes);
  const change = changes.get(key) ?? 0;
  const access = useMemo(() => {
    void attempt;
    return opening && { cache: opening.cache };
  }, [opening, attempt]);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => {
    setFailed(null);
    setAttempt((n) => n + 1);
  }, []);

  // What is open now, for a callback that answers after its own key or access was left.
  const current = useRef({ key, opening });
  useLayoutEffect(() => {
    current.current = { key, opening };
  }, [key, opening]);
  const isCurrent = useCallback(
    () => current.current.key === key && current.current.opening === opening,
    [key, opening],
  );
  /** `reload`, unless another key or access has opened since. */
  const reloadCurrent = useCallback(() => {
    if (isCurrent()) reload();
  }, [isCurrent, reload]);

  const invalidate = useCallback(() => {
    latest.current = new Map(latest.current).set(
      key,
      (latest.current.get(key) ?? 0) + 1,
    );
    setChanges(latest.current);
  }, [key]);

  useEffect(() => {
    void attempt;
    if (!enabled || !online) return;
    let live = true;
    setBusy(true);
    void load().then((result) => {
      if (!live) return;
      setBusy(false);
      if (result.ok) {
        setFailed(null);
        setSaved((was) =>
          new Map(was).set(key, {
            value: result.value,
            at: new Date().toISOString(),
            change,
            ...(access && { access }),
          }),
        );
        return;
      }
      const error = result.error.error;
      const signedOut = SIGNED_OUT.includes(error);
      if (signedOut) onSignedOut();
      if (REFUSED.includes(error) || (access && signedOut))
        setSaved((was) => {
          if (access) return new Map();
          const next = new Map(was);
          next.delete(key);
          return next;
        });
      setFailed({ key, error, access, change });
    });
    return () => {
      live = false;
    };
  }, [access, attempt, change, enabled, key, load, online, onSignedOut]);

  /**
   * Keeps an answer asked for while this `put` was current, unless a later
   * change is already confirmed. If the key changed since and is still open, it
   * waits for a new read.
   */
  const put = useCallback(
    (value: T) => {
      if (current.current.opening !== opening) return;
      setSaved((was) =>
        (was.get(key)?.change ?? 0) > change
          ? was
          : new Map(was).set(key, {
              value,
              at: new Date().toISOString(),
              change,
            }),
      );
      if (isCurrent() && (latest.current.get(key) ?? 0) !== change)
        invalidate();
    },
    [key, opening, change, isCurrent, invalidate],
  );

  return {
    saved: enabled ? savedPmRead(saved.get(key), access, online) : undefined,
    failed:
      failed?.key === key &&
      failed.access === access &&
      failed.change === change
        ? failed.error
        : null,
    busy: enabled && online && busy,
    reload,
    reloadCurrent,
    put,
    change,
    /** The `change` the saved answer was asked for after. */
    confirmed: saved.get(key)?.change ?? 0,
    invalidate,
  };
}

/** The opened PM by what its answer says it is: an asset's, or a route (#522). */
function openedOf(saved: Saved<PmAnswer> | undefined): {
  detail?: Saved<PmDetail>;
  route?: Saved<RouteDetail>;
} {
  if (!saved) return {};
  const { value, at } = saved;
  return isRouteDetail(value)
    ? { route: { value, at } }
    : { detail: { value, at } };
}

/** The list's kind control: every PM, or one kind (#522). */
export type PmKindFilter = "all" | "asset" | "route";

interface PmLookups {
  assets: AssetRow[];
  locations: LocationRow[];
  subTypes: WorkSubType[];
  crews: SiteCrew[];
  assetsFailed: boolean;
  locationsFailed: boolean;
  workFailed: boolean;
}

export function usePms({
  session,
  siteId,
  active,
  online,
  onSignedOut,
  assetsApi,
  locationsApi,
  workOrdersApi,
  documentsApi,
  onSetupLeft,
}: {
  session: Session;
  siteId: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
  assetsApi: Pick<AssetsApi, "list">;
  locationsApi: Pick<LocationsApi, "list">;
  workOrdersApi?: Pick<WorkOrdersApi, "list" | "checklistTemplates">;
  /** A PM's work instructions, where documents are on. */
  documentsApi?: DocumentsApi;
  onSetupLeft?: (assetId: string) => void;
}) {
  const allowed = pmCapabilities(
    session.rolesAt[session.currentSiteCode] ?? [],
    session.guest !== undefined,
  );
  const [denied, setDenied] = useState<{
    session: Session;
    right: "build" | "apply";
  } | null>(null);
  const may =
    denied?.session === session
      ? { ...allowed, [denied.right]: false }
      : allowed;
  const [intervalEvidenceReturn, setIntervalEvidenceReturn] = useState<{
    siteId: string;
    proposalId: string;
    orderId: string;
    from: "approval" | "readings";
    scrollTop: number;
  } | null>(null);
  const [screen, setScreen] = useState<PmScreen>({ kind: "list" });
  const [query, setQuery] = useState("");
  const [dueFirst, setDueFirst] = useState(false);
  const [filter, setFilter] = useState<PmStateFilter>("all");
  const [kind, setKind] = useState<PmKindFilter>("all");
  /** The list's scroll, put back when the person comes back to it. */
  const listScroll = useRef(0);
  /** The row it was left from, focused again on the way back. */
  const leftFrom = useRef<string | null>(null);
  /** Where the setup returns: the PM it edits, or the list. */
  const [setupFrom, setSetupFrom] = useState<PmScreen>({ kind: "list" });
  const [skipping, setSkipping] = useState(false);
  const [lookups, setLookups] = useState<{
    key: string;
    value: PmLookups;
  } | null>(null);
  const [lookupAttempt, setLookupAttempt] = useState(0);

  const siteWas = useRef(siteId);
  useEffect(() => {
    if (siteWas.current === siteId) return;
    siteWas.current = siteId;
    setScreen({ kind: "list" });
    setIntervalEvidenceReturn(null);
    setQuery("");
    setDueFirst(false);
    setFilter("all");
    setKind("all");
    setSkipping(false);
    listScroll.current = 0;
    leftFrom.current = null;
  }, [siteId]);

  // Leaving the destination discards an open setup; the PM page stays.
  useEffect(() => {
    if (!active) leftFrom.current = null;
    if (!active && (screen.kind === "setup" || screen.kind === "new_route")) {
      setScreen(setupFrom);
      setSkipping(false);
    }
  }, [active, screen.kind, setupFrom]);

  const onList = screen.kind === "list" || screen.kind === "stale";
  const pmId = "id" in screen ? (screen.id ?? "") : "";
  const versionNumber = screen.kind === "version" ? screen.number : 0;
  const enabled = active && may.read;
  const loadList = useCallback(() => api.list(siteId), [siteId]);
  const loadRoutes = useCallback(() => api.routes(siteId), [siteId]);
  const loadDetail = useCallback(
    () => api.detail(siteId, pmId),
    [siteId, pmId],
  );
  const loadShare = useCallback(() => api.tolerance(siteId), [siteId]);
  const pmRows = usePmRead(siteId, enabled, online, loadList, onSignedOut);
  const routes = usePmRead(siteId, enabled, online, loadRoutes, onSignedOut);
  const { reload: reloadPms } = pmRows;
  const { reload: reloadRoutes } = routes;
  const reloadList = useCallback(() => {
    reloadPms();
    reloadRoutes();
  }, [reloadPms, reloadRoutes]);
  const answer = usePmRead<PmAnswer>(
    `${siteId}/${pmId}`,
    enabled && pmId !== "",
    online,
    loadDetail,
    onSignedOut,
  );
  const { detail, route } = useMemo(
    () => openedOf(answer.saved),
    [answer.saved],
  );
  const share = usePmRead(siteId, enabled, online, loadShare, onSignedOut);
  const loadVersions = useCallback(
    () => api.versions(siteId, pmId),
    [siteId, pmId],
  );
  const loadVersion = useCallback(
    () => api.version(siteId, pmId, versionNumber),
    [siteId, pmId, versionNumber],
  );
  const versions = usePmRead(
    `${siteId}/${pmId}`,
    enabled && screen.kind === "versions",
    online,
    loadVersions,
    onSignedOut,
  );
  const version = usePmRead(
    `${siteId}/${pmId}/${versionNumber}`,
    enabled && screen.kind === "version",
    online,
    loadVersion,
    onSignedOut,
  );
  const [afterSave, setAfterSave] = useState<{
    pmId: string;
    outcome: Exclude<PmAfterSave, { kind: "none" }>;
  } | null>(null);

  const needsLookups = enabled && !onList;
  useEffect(() => {
    void lookupAttempt;
    if (!needsLookups || !online) return;
    let live = true;
    void Promise.all([
      assetsApi.list(siteId),
      // Only for its crews and sub-types: nobody sees a work order here.
      workOrdersApi ? workOrdersApi.list(siteId, true) : null,
      locationsApi.list(siteId),
    ]).then(([assets, work, places]) => {
      if (!live) return;
      setLookups((was) => {
        const kept = was?.key === siteId ? was.value : null;
        return {
          key: siteId,
          value: {
            assets: assets.ok ? assets.value.assets : (kept?.assets ?? []),
            locations: places.ok
              ? places.value.locations
              : (kept?.locations ?? []),
            subTypes: work?.ok
              ? work.value.sub_types.filter((s) => s.work_type === "preventive")
              : (kept?.subTypes ?? []),
            crews: work?.ok ? work.value.crews : (kept?.crews ?? []),
            locationsFailed: !places.ok && !kept?.locations.length,
            assetsFailed: !assets.ok && !kept?.assets.length,
            workFailed: !work?.ok && !kept?.crews.length,
          },
        };
      });
    });
    return () => {
      live = false;
    };
  }, [
    needsLookups,
    online,
    siteId,
    assetsApi,
    locationsApi,
    workOrdersApi,
    lookupAttempt,
  ]);

  const openList = useCallback(() => {
    setSkipping(false);
    setScreen({ kind: "list" });
    setIntervalEvidenceReturn(null);
  }, []);
  const openStale = useCallback(() => {
    setSkipping(false);
    setScreen({ kind: "stale" });
  }, []);
  const openPm = useCallback((id: string, from?: "pm-compliance") => {
    setSkipping(false);
    leftFrom.current = id;
    setScreen({ kind: "page", id, ...(from ? { from } : {}) });
  }, []);
  const openSetup = useCallback(
    (id: string | null, asset?: string, section?: PmContentRow) => {
      setSkipping(false);
      setSetupFrom(id ? { kind: "page", id } : screen);
      setScreen({
        kind: "setup",
        id,
        ...(asset ? { asset } : {}),
        ...(section ? { section } : {}),
      });
    },
    [screen],
  );
  const openNewRoute = useCallback(() => {
    setSkipping(false);
    setSetupFrom({ kind: "list" });
    setScreen({ kind: "new_route" });
  }, []);
  const closeSetup = useCallback(() => {
    setScreen(setupFrom);
    if (screen.kind === "setup" && screen.asset) onSetupLeft?.(screen.asset);
  }, [setupFrom, screen, onSetupLeft]);
  const openVersions = useCallback(
    (id: string) => setScreen({ kind: "versions", id }),
    [],
  );
  const openVersion = useCallback(
    (
      id: string,
      number: number,
      from?: { workOrderId: string; code: string },
    ) => setScreen({ kind: "version", id, number, ...(from ? { from } : {}) }),
    [],
  );

  return {
    api,
    workOrdersApi,
    documentsApi,
    mayApproveSafety: documentPowersIn(session, "pm").approve,
    siteId,
    intervalEvidenceReturn,
    setIntervalEvidenceReturn,
    online,
    may,
    deny: (right: "build" | "apply") => setDenied({ session, right }),
    screen,
    /** The PM the screen opens, or empty. */
    pmId,
    openList,
    openStale,
    openPm,
    openSetup,
    openNewRoute,
    closeSetup,
    openVersions,
    openVersion,
    versions,
    version,
    afterSave: afterSave?.pmId === pmId ? afterSave.outcome : null,
    setAfterSave,
    query,
    setQuery,
    dueFirst,
    setDueFirst,
    filter,
    setFilter,
    kind,
    setKind,
    listScroll,
    leftFrom,
    list: { ...pmRows, reload: reloadList },
    routes,
    /** The opened PM, when it is an asset's; `route` holds it when it is a route. */
    detail: { ...answer, saved: detail, reload: answer.reloadCurrent },
    route,
    siteShare: share.saved?.value ?? null,
    reloadShare: share.reload,
    lookups: lookups?.key === siteId ? lookups.value : null,
    reloadLookups: () => setLookupAttempt((n) => n + 1),
    skipping: skipping && screen.kind === "page",
    setSkipping,
    onSignedOut,
  };
}

export type Pms = ReturnType<typeof usePms>;
