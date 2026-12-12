import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import type { MenuPoint } from "@/context-menu.tsx";
import type { LocationsApi, LocationsFailure } from "../locations-api.ts";
import {
  type LocationsEvent,
  type LocationsState,
  locationsReducer,
  type NodeId,
  openLocations,
  parentOf,
  saveStarted,
  writeRequest,
} from "../locations-model.ts";

/**
 * Where a row menu opens: at the pointer, at the row a key opened it on, or
 * ending at the trailing edge of the `⋯` that opened it.
 */
export type MenuAt = MenuPoint;

export interface RowMenu {
  target: NodeId;
  at: MenuAt;
}

const signedOut = (failure: LocationsFailure) =>
  failure.error === "signed_out" || failure.error === "session_ended";

export interface Locations {
  state: LocationsState;
  dispatch: (event: LocationsEvent) => void;
  /** Add, rename and move are shown: the role allows them and the browser is online. */
  editable: boolean;
  online: boolean;
  menu: RowMenu | null;
  openMenu: (target: NodeId, at: MenuAt) => void;
  closeMenu: () => void;
  startAdd: (parent: NodeId) => void;
  startRename: (id: string) => void;
  startMove: (id: string) => void;
  submit: () => void;
}

export function useLocations({
  api,
  siteId,
  roleMayEdit,
  online,
  onSessionChanged,
  active = true,
}: {
  api: LocationsApi;
  siteId: string;
  roleMayEdit: boolean;
  online: boolean;
  onSessionChanged: () => void;
  active?: boolean;
}): Locations {
  const [state, dispatch] = useReducer(locationsReducer, siteId, openLocations);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const sending = useRef<number | null>(null);

  useLayoutEffect(() => {
    dispatch({ type: "site_opened", siteId });
    setMenu(null);
    return () => {
      sending.current = null;
    };
  }, [siteId]);

  const { loadCount } = state;
  const openSite = state.siteId;
  useEffect(() => {
    let current = true;
    void loadCount;
    api.list(openSite).then((result) => {
      if (!current) return;
      if (!result.ok && signedOut(result.error)) onSessionChanged();
      else
        dispatch({
          type: "list_answered",
          siteId: openSite,
          result,
          roleMayEdit,
        });
    });
    return () => {
      current = false;
    };
  }, [api, openSite, loadCount, roleMayEdit, onSessionChanged]);

  useEffect(() => {
    if (online) dispatch({ type: "reconnected" });
  }, [online]);

  const shown = useRef({ active, online });
  useEffect(() => {
    const was = shown.current;
    shown.current = { active, online };
    if (active && online && (!was.active || !was.online))
      dispatch({ type: "reload" });
  }, [active, online]);

  const submit = useCallback(() => {
    const before = stateRef.current;
    const visit = before.siteVisit;
    if (sending.current === visit) return;
    const event = { type: "submitted", online } as const;
    const after = locationsReducer(before, event);
    dispatch(event);
    const request = writeRequest(after);
    if (!saveStarted(before, after) || !request) return;
    sending.current = visit;
    const call =
      request.kind === "create"
        ? api.create(request.siteId, request.body)
        : api.edit(request.id, request.body);
    call.then((result) => {
      if (sending.current !== visit) return;
      sending.current = null;
      if (
        !result.ok &&
        (signedOut(result.error) || result.error.error === "role_refused")
      )
        onSessionChanged();
      dispatch({ type: "write_answered", siteVisit: visit, result });
    });
  }, [api, online, onSessionChanged]);

  const load = state.load;
  const editable = load.kind === "loaded" && load.mayEdit && online;

  const startAdd = useCallback((parent: NodeId) => {
    setMenu(null);
    dispatch({ type: "selected", id: parent });
    dispatch({ type: "add_started", parent, id: crypto.randomUUID() });
  }, []);

  const startRename = useCallback((id: string) => {
    setMenu(null);
    const { load, selected } = stateRef.current;
    if (load.kind !== "loaded") return;
    if (id !== selected && parentOf(load.tree, id) !== selected)
      dispatch({ type: "selected", id });
    dispatch({ type: "rename_started", id });
  }, []);

  const startMove = useCallback((id: string) => {
    setMenu(null);
    dispatch({ type: "move_started", id });
  }, []);

  const openMenu = useCallback(
    (target: NodeId, at: MenuAt) => setMenu({ target, at }),
    [],
  );
  const closeMenu = useCallback(() => setMenu(null), []);

  return {
    state,
    dispatch,
    editable,
    online,
    menu,
    openMenu,
    closeMenu,
    startAdd,
    startRename,
    startMove,
    submit,
  };
}
