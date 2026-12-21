import {
  type AssetActivity,
  type AssetChanges,
  type AssetCommand,
  type AssetCommandKind,
  type AssetDetail,
  type AssetRow,
  type AssetsView,
  type AssetType,
  buildAssetTree,
  type NewAssetRequest,
  type PlaceRef,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { writeSignal } from "../api-call.ts";
import type { AssetTypesApi } from "../asset-types-api.ts";
import type { AssetsApi, AssetsResult } from "../assets-api.ts";
import {
  type AssetFormTarget,
  type RegisterPlace,
  replayLoad,
} from "../assets-model.ts";
import type { NodeId } from "../locations-model.ts";
import type { Locations } from "./useLocations.ts";

const noRows = [] as const;
const signedOut = (failure: { error: string }) =>
  failure.error === "signed_out" || failure.error === "session_ended";

export type Assets = ReturnType<typeof useAssets>;

/** The command dialog open over the asset page (#71). */
export interface AssetDialog {
  kind: AssetCommandKind;
  id: string;
}

const noMoves = [] as const;

export function useAssets({
  api,
  typesApi,
  locations,
  siteId,
  roleMayEdit,
  online,
  onSessionChanged,
  active,
  timeZone,
  personName,
}: {
  api: AssetsApi;
  typesApi: AssetTypesApi;
  locations: Locations;
  siteId: string;
  roleMayEdit: boolean;
  online: boolean;
  onSessionChanged: () => void;
  active: boolean;
  /** The site's: Activity and Moved out times show in it. */
  timeZone: string;
  personName: string;
}) {
  const [view, setView] = useState<AssetsResult<AssetsView> | null>(null);
  const [catalog, setCatalog] = useState<readonly AssetType[] | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [register, setRegister] = useState<RegisterPlace | null>(null);
  /** The asset a return reopens (#768), until it opens or is not there. */
  const [reopening, setReopening] = useState<string | null>(null);
  /** The open place was reached by Back or Forward (#768). */
  const [placing, setPlacing] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [detail, setDetail] = useState<{
    id: string;
    result: AssetsResult<AssetDetail>;
  } | null>(null);
  const [form, setForm] = useState<AssetFormTarget | null>(null);
  const [dialog, setDialog] = useState<AssetDialog | null>(null);
  const [railTab, setRailTab] = useState<"details" | "activity">("details");
  const [activity, setActivity] = useState<{
    key: string;
    result: AssetsResult<AssetActivity>;
  } | null>(null);
  const [activityReloadCount, setActivityReloadCount] = useState(0);
  const reloadActivity = () => setActivityReloadCount((count) => count + 1);
  const writes = useSyncExternalStore(
    writeSignal.subscribe,
    writeSignal.current,
  );
  const [reloadCount, setReloadCount] = useState(0);
  const [detailReloadCount, setDetailReloadCount] = useState(0);
  const reload = () => setReloadCount((count) => count + 1);
  const reloadDetail = () => setDetailReloadCount((count) => count + 1);

  const visit = useRef(0);
  const listSequence = useRef(0);
  const formRef = useRef(form);
  formRef.current = form;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const onlineRef = useRef(online);
  onlineRef.current = online;

  useLayoutEffect(() => {
    void siteId;
    visit.current++;
    setView(null);
    setCatalog(null);
    setCatalogFailed(false);
    setSelected(null);
    setRegister(null);
    setReopening(null);
    setPlacing(false);
    setExpanded(new Set());
    setDetail(null);
    setForm(null);
    setDialog(null);
    setActivity(null);
    return () => {
      visit.current++;
    };
  }, [siteId]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const seq = ++listSequence.current;
    void reloadCount;
    void online;
    api.list(siteId).then((result) => {
      if (!live || seq !== listSequence.current) return;
      if (!result.ok && signedOut(result.error)) onSessionChanged();
      setView((previous) =>
        previous?.ok &&
        !result.ok &&
        (result.error.error === "no_connection" ||
          result.error.error === "server_error")
          ? previous
          : result,
      );
    });
    typesApi.list(siteId).then((result) => {
      if (!live) return;
      if (result.ok) {
        setCatalog(result.value.types);
        setCatalogFailed(false);
      } else {
        if (signedOut(result.error)) onSessionChanged();
        setCatalogFailed(true);
      }
    });
    return () => {
      live = false;
    };
  }, [active, api, typesApi, siteId, online, reloadCount, onSessionChanged]);

  useEffect(() => {
    if (!active || selected === null) return;
    let live = true;
    void detailReloadCount;
    void online;
    api.detail(selected).then((result) => {
      if (!live) return;
      if (!result.ok && signedOut(result.error)) onSessionChanged();
      setDetail((previous) => {
        if (previous?.id === selected && previous.result.ok) {
          if (!result.ok && result.error.error === "no_connection")
            return previous;
          if (result.ok && previous.result.value.version > result.value.version)
            return previous;
        }
        return { id: selected, result };
      });
    });
    return () => {
      live = false;
    };
  }, [active, api, selected, online, detailReloadCount, onSessionChanged]);

  // Activity follows the open record: the asset, else the location, and
  // loads again after every write Hum answers.
  const placeKind: PlaceRef["kind"] | null =
    selected !== null
      ? "asset"
      : locations.state.selected !== null
        ? "location"
        : null;
  const placeId = selected ?? locations.state.selected;
  const placeKey = placeKind ? `${placeKind}:${placeId}` : null;

  useEffect(() => {
    if (!active || placeKind === null || placeId === null) return;
    let live = true;
    const key = `${placeKind}:${placeId}`;
    void activityReloadCount;
    void writes;
    void online;
    api.activity({ kind: placeKind, id: placeId }).then((result) => {
      if (!live) return;
      if (!result.ok && signedOut(result.error)) onSessionChanged();
      setActivity((previous) =>
        previous?.key === key &&
        previous.result.ok &&
        !result.ok &&
        result.error.error === "no_connection"
          ? previous
          : { key, result },
      );
    });
    return () => {
      live = false;
    };
  }, [
    active,
    api,
    placeKind,
    placeId,
    online,
    activityReloadCount,
    writes,
    onSessionChanged,
  ]);

  const rows = view?.ok ? view.value.assets : noRows;
  const recentMoves = view?.ok ? view.value.recent_moves : noMoves;
  const locationRows =
    locations.state.load.kind === "loaded" ? locations.state.load.rows : noRows;
  const tree = useMemo(
    () => buildAssetTree(locationRows, rows),
    [locationRows, rows],
  );
  const assetTypes = useMemo(
    () => new Map(catalog?.map((type) => [type.id, type])),
    [catalog],
  );
  const activeAsset = selected === null ? undefined : tree.get(selected);
  const activeDetail = detail?.id === selected ? detail.result : null;
  const mayEdit = roleMayEdit && view?.ok === true && view.value.may_edit;
  const editable = online && mayEdit;
  const activeActivity = activity?.key === placeKey ? activity.result : null;
  // What the open asset's page offers now: the server's answer for this
  // person and this asset, and a connection (the web keeps no unsent changes).
  const detailNow = activeDetail?.ok ? activeDetail.value : null;
  const mayMove =
    online && view?.ok === true && view.value.may_move && !!detailNow?.may_move;
  const mayRetire =
    online &&
    view?.ok === true &&
    view.value.may_retire &&
    !!detailNow?.may_retire;
  const mayScore =
    online &&
    view?.ok === true &&
    view.value.may_score &&
    !!detailNow?.may_score;

  const openLocation = (id: NodeId) => {
    if (id !== locations.state.selected)
      locations.dispatch({ type: "cancelled" });
    setSelected(null);
    setReopening(null);
    setPlacing(false);
    setForm(null);
    locations.dispatch({ type: "selected", id });
    const path = id === null ? [] : tree.locations.path(id);
    locations.dispatch({
      type: "revealed",
      ids: [null, ...path.map((row) => row.id)],
    });
  };

  const revealAsset = (asset: AssetRow) => {
    locations.dispatch({ type: "cancelled" });
    locations.dispatch({ type: "selected", id: asset.location_id });
    locations.dispatch({
      type: "revealed",
      ids: [
        null,
        ...tree.locations.path(asset.location_id).map((row) => row.id),
        asset.location_id,
      ],
    });
    const parents = asset.parent_id
      ? [...tree.parents(asset.parent_id).map((row) => row.id), asset.parent_id]
      : [];
    setExpanded((previous) =>
      parents.every((id) => previous.has(id))
        ? previous
        : new Set([...previous, ...parents]),
    );
    setSelected(asset.id);
    setReopening(null);
    setPlacing(false);
  };
  const openAsset = (asset: AssetRow, place?: RegisterPlace) => {
    setRegister(place ?? null);
    setForm(null);
    setDialog(null);
    revealAsset(asset);
  };
  const toggleAsset = (id: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startCreate = (locationId: NodeId, parent: AssetRow | null = null) => {
    if (!editable || parent?.state === "retired") return;
    locations.closeMenu();
    locations.dispatch({ type: "cancelled" });
    if (parent) revealAsset(parent);
    else openLocation(locationId);
    setForm({
      kind: "create",
      id: crypto.randomUUID(),
      locationId: locationId ?? "",
      parent,
    });
  };
  const startEdit = () => {
    if (!editable || !activeDetail?.ok || !activeDetail.value.may_edit) return;
    setForm({ kind: "edit", detail: activeDetail.value });
  };
  const closeForm = useCallback(() => setForm(null), []);
  const openDialog = (kind: AssetCommandKind) => {
    if (!activeAsset) return;
    const may =
      kind === "retire" || kind === "restore"
        ? mayRetire
        : kind === "score"
          ? mayScore
          : mayMove;
    if (!may) return;
    locations.closeMenu();
    setDialog({ kind, id: activeAsset.id });
  };
  const closeDialog = useCallback(() => setDialog(null), []);

  /** Sends one command; the list and the page reload with what it did. */
  const runCommand = async (
    id: string,
    command: AssetCommand,
  ): Promise<AssetsResult<AssetDetail> | null> => {
    if (!onlineRef.current)
      return { ok: false, error: { error: "no_connection" } };
    const visitAt = visit.current;
    const result = await api.command(id, command);
    if (visit.current !== visitAt) return null;
    if (!result.ok) {
      if (signedOut(result.error) || result.error.error === "role_refused")
        onSessionChanged();
      if (result.error.error !== "no_connection") {
        reload();
        reloadDetail();
      }
      return result;
    }
    if (selectedRef.current === id) {
      setDetail({ id, result });
      if (command.kind === "move") revealAsset(result.value);
    }
    if (command.kind === "score") {
      listSequence.current++;
      setView((previous) =>
        previous?.ok
          ? {
              ok: true,
              value: {
                ...previous.value,
                assets: previous.value.assets.map((row) =>
                  row.id === id
                    ? { ...row, criticality: result.value.criticality }
                    : row,
                ),
              },
            }
          : previous,
      );
    }
    reload();
    return result;
  };

  /**
   * Forgets the list, the open asset or place and its Activity, and reads
   * them again for a return to asset `id` (#768). Assets shows only its
   * loading state until a fresh read has checked access and `id` opens, or
   * `reopened` says it is not there.
   */
  const recheck = (id: string) => {
    listSequence.current++;
    openLocation(null);
    setReopening(id);
    setView(null);
    setDetail(null);
    setActivity(null);
    reload();
    reloadDetail();
    reloadActivity();
  };

  /**
   * Forgets the places, the assets and anything open, and reads them again
   * for a return to place `id` or the root (#768). Assets shows only its
   * loading state until the fresh reads are in.
   */
  const recheckPlace = (id: NodeId) => {
    listSequence.current++;
    locations.dispatch({ type: "cancelled" });
    setSelected(null);
    setReopening(null);
    setForm(null);
    setView(null);
    setDetail(null);
    setActivity(null);
    setPlacing(true);
    locations.dispatch({ type: "replayed", id });
    reload();
  };

  const nameplateAvailability = useCallback(
    () => api.nameplateAvailability(siteId),
    [api, siteId],
  );
  const readNameplate = useCallback(
    (photo: string, signal: AbortSignal) =>
      api.readNameplate(siteId, { photo }, signal),
    [api, siteId],
  );

  const save = async (
    target: AssetFormTarget,
    write:
      | { kind: "create"; body: NewAssetRequest }
      | { kind: "edit"; body: AssetChanges },
    afterCreate?: (asset: AssetDetail) => Promise<void>,
  ): Promise<AssetsResult<AssetDetail> | null> => {
    if (!onlineRef.current)
      return { ok: false, error: { error: "no_connection" } };
    if (!mayEdit || formRef.current !== target)
      return { ok: false, error: { error: "role_refused" } };
    const visitAt = visit.current;
    const result =
      write.kind === "edit" && target.kind === "edit"
        ? await api.edit(target.detail.id, write.body)
        : write.kind === "create"
          ? await api.create(siteId, write.body)
          : null;
    if (visit.current !== visitAt || !result) return null;
    if (!result.ok) {
      if (signedOut(result.error) || result.error.error === "role_refused")
        onSessionChanged();
      if (result.error.error !== "no_connection") {
        reload();
        reloadDetail();
      }
      return result;
    }

    const confirmed = result.value;
    if (write.kind === "create" && afterCreate) await afterCreate(confirmed);
    if (visit.current !== visitAt) return null;
    listSequence.current++;
    setView((previous) => {
      if (!previous?.ok) return previous;
      const current = previous.value.assets;
      const assets = current.some((row) => row.id === confirmed.id)
        ? current.map((row) => (row.id === confirmed.id ? confirmed : row))
        : [...current, confirmed];
      return { ok: true, value: { ...previous.value, assets } };
    });
    if (formRef.current === target) {
      setDetail({ id: confirmed.id, result });
      revealAsset(confirmed);
      setForm(null);
    }
    reload();
    return result;
  };

  const replay = replayLoad({
    reopening,
    place: placing,
    view,
    locations: locations.state.load.kind,
  });
  return {
    rows,
    locationRows,
    tree,
    view,
    catalog,
    catalogFailed,
    assetTypes,
    activeAsset,
    register,
    activeDetail,
    expanded,
    form,
    roleMayEdit,
    mayEdit,
    editable,
    online,
    openLocation,
    openAsset,
    toggleAsset,
    startCreate,
    startEdit,
    closeForm,
    reload,
    reloadDetail,
    recheck,
    recheckPlace,
    reopened: () => setReopening(null),
    replayLoad: replay,
    rechecking: replay === "loading",
    save,
    timeZone,
    recentMoves,
    activity: activeActivity,
    reloadActivity,
    railTab,
    setRailTab,
    mayMove,
    mayRetire,
    mayScore,
    personName,
    dialog,
    openDialog,
    closeDialog,
    runCommand,
    nameplateAvailability,
    readNameplate,
  };
}
