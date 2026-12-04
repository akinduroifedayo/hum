import {
  type AssetChanges,
  type AssetDetail,
  type AssetRow,
  type AssetsView,
  type AssetType,
  buildAssetTree,
  type NewAsset,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AssetTypesApi } from "../asset-types-api.ts";
import type { AssetsApi, AssetsResult } from "../assets-api.ts";
import type { AssetFormTarget } from "../assets-model.ts";
import type { NodeId } from "../locations-model.ts";
import type { Locations } from "./useLocations.ts";

const noRows = [] as const;
const signedOut = (failure: { error: string }) =>
  failure.error === "signed_out" || failure.error === "session_ended";

export type Assets = ReturnType<typeof useAssets>;

export function useAssets({
  api,
  typesApi,
  locations,
  siteId,
  roleMayEdit,
  online,
  onSessionChanged,
  active,
}: {
  api: AssetsApi;
  typesApi: AssetTypesApi;
  locations: Locations;
  siteId: string;
  roleMayEdit: boolean;
  online: boolean;
  onSessionChanged: () => void;
  active: boolean;
}) {
  const [view, setView] = useState<AssetsResult<AssetsView> | null>(null);
  const [catalog, setCatalog] = useState<readonly AssetType[] | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [detail, setDetail] = useState<{
    id: string;
    result: AssetsResult<AssetDetail>;
  } | null>(null);
  const [form, setForm] = useState<AssetFormTarget | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [detailReloadCount, setDetailReloadCount] = useState(0);
  const reload = () => setReloadCount((count) => count + 1);
  const reloadDetail = () => setDetailReloadCount((count) => count + 1);

  const visit = useRef(0);
  const listSequence = useRef(0);
  const formRef = useRef(form);
  formRef.current = form;
  const onlineRef = useRef(online);
  onlineRef.current = online;

  useLayoutEffect(() => {
    void siteId;
    visit.current++;
    setView(null);
    setCatalog(null);
    setCatalogFailed(false);
    setSelected(null);
    setExpanded(new Set());
    setDetail(null);
    setForm(null);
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

  const rows = view?.ok ? view.value.assets : noRows;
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

  const openLocation = (id: NodeId) => {
    if (id !== locations.state.selected)
      locations.dispatch({ type: "cancelled" });
    setSelected(null);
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
        ...tree.locationPath(asset.id).map((row) => row.id),
        asset.location_id,
      ],
    });
    const parents = tree.parents(asset.id).map((row) => row.id);
    if (asset.parent_id) parents.push(asset.parent_id);
    setExpanded((previous) =>
      parents.every((id) => previous.has(id))
        ? previous
        : new Set([...previous, ...parents]),
    );
    setSelected(asset.id);
  };
  const openAsset = (asset: AssetRow) => {
    setForm(null);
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

  const save = async (
    target: AssetFormTarget,
    write:
      | { kind: "create"; body: NewAsset }
      | { kind: "edit"; body: AssetChanges },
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

  return {
    rows,
    locationRows,
    tree,
    view,
    catalog,
    catalogFailed,
    assetTypes,
    activeAsset,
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
    save,
  };
}
