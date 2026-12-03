import type {
  AssetTypeCommand,
  AssetTypeDetail,
  AssetTypeInputField,
  AssetTypeProblem,
  CreateAssetType,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
} from "react";
import type {
  AssetTypesApi,
  AssetTypesFailure,
  AssetTypesResult,
} from "../asset-types-api.ts";
import {
  catalogReachable,
  type Identity,
  openTypes,
  readSaved,
  refreshProblem,
  savedFrom,
  scopeKey,
  type TypesState,
  typesReducer,
  writeSaved,
} from "../asset-types-model.ts";
import type { KeyValueStore } from "../device.ts";

export type WriteOutcome =
  | { kind: "saved"; detail: AssetTypeDetail }
  | { kind: "invalid"; field: AssetTypeInputField; problem: AssetTypeProblem }
  | { kind: "in_use"; assets: number }
  /** Someone saved first: the page now shows their version. */
  | { kind: "conflict"; detail: AssetTypeDetail }
  /** Not a company-level Manager or Admin (any more): the list is reloaded. */
  | { kind: "refused" }
  /** The type or field changed under the person: the list is reloaded. */
  | { kind: "stale"; error: string }
  | { kind: "failed"; failure: AssetTypesFailure }
  /** The person, site or organisation changed before the answer came. */
  | { kind: "left" };

const signedOut = (failure: AssetTypesFailure) =>
  failure.error === "signed_out" || failure.error === "session_ended";

export interface AssetTypes {
  state: TypesState;
  reload: () => void;
  loadDetail: (id: string) => void;
  change: (id: string, command: AssetTypeCommand) => Promise<WriteOutcome>;
  create: (input: CreateAssetType) => Promise<WriteOutcome>;
}

export function useAssetTypes({
  api,
  identity,
  siteId,
  store,
  online,
  onSignedOut,
}: {
  api: AssetTypesApi;
  identity: Identity;
  siteId: string;
  store: KeyValueStore;
  online: boolean;
  onSignedOut: () => void;
}): AssetTypes {
  const key = scopeKey(identity, siteId);
  const [state, dispatch] = useReducer(typesReducer, key, (k) =>
    openTypes(k, readSaved(store, k)),
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  // The scope answers belong to: read when they arrive, never captured.
  const scope = useRef({ key, siteId });
  const seq = useRef(0);

  useLayoutEffect(() => {
    scope.current = { key, siteId };
    dispatch({ type: "opened", key, saved: readSaved(store, key) });
  }, [key, siteId, store]);

  useEffect(() => {
    const saved = savedFrom(state);
    if (saved) writeSaved(store, state.key, saved);
  }, [state, store]);

  const reload = useCallback(() => {
    const asked = { key, siteId };
    const n = ++seq.current;
    dispatch({ type: "list_requested", key: asked.key, seq: n });
    api.list(asked.siteId).then((result) => {
      if (!result.ok && signedOut(result.error)) {
        if (scope.current.key === asked.key) onSignedOut();
        return;
      }
      dispatch({ type: "list_answered", key: asked.key, seq: n, result });
    });
  }, [api, key, siteId, onSignedOut]);

  const loadDetail = useCallback(
    (id: string) => {
      const asked = scope.current;
      const n = ++seq.current;
      dispatch({ type: "detail_requested", key: asked.key, id, seq: n });
      api.detail(asked.siteId, id).then((result) => {
        if (!result.ok && signedOut(result.error)) {
          if (scope.current.key === asked.key) onSignedOut();
          return;
        }
        dispatch({
          type: "detail_answered",
          key: asked.key,
          id,
          seq: n,
          result,
        });
      });
    },
    [api, onSignedOut],
  );

  useEffect(reload, [reload]);

  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) reload();
    wasOnline.current = online;
  }, [online, reload]);

  const settle = useCallback(
    (
      askedKey: string,
      n: number,
      result: AssetTypesResult<AssetTypeDetail>,
    ): WriteOutcome => {
      if (scope.current.key !== askedKey) return { kind: "left" };
      if (result.ok) {
        dispatch({
          type: "confirmed",
          key: askedKey,
          seq: n,
          detail: result.value,
        });
        return { kind: "saved", detail: result.value };
      }
      const failure = result.error;
      if (!signedOut(failure))
        dispatch({ type: "write_failed", key: askedKey, seq: n, failure });
      switch (failure.error) {
        case "signed_out":
        case "session_ended":
          onSignedOut();
          return { kind: "left" };
        case "invalid":
          return {
            kind: "invalid",
            field: failure.field,
            problem: failure.problem,
          };
        case "type_in_use":
          return { kind: "in_use", assets: failure.assets };
        case "version_conflict":
          dispatch({
            type: "confirmed",
            key: askedKey,
            seq: n,
            detail: failure.current,
          });
          return { kind: "conflict", detail: failure.current };
        case "role_refused":
          reload();
          return { kind: "refused" };
        case "no_connection":
        case "server_error":
          reload();
          return { kind: "failed", failure };
        default:
          reload();
          return { kind: "stale", error: failure.error };
      }
    },
    [onSignedOut, reload],
  );

  const unsendable = useCallback((): WriteOutcome | null => {
    const now = stateRef.current;
    if (catalogReachable(now, onlineRef.current)) return null;
    return {
      kind: "failed",
      failure: refreshProblem(now) ?? { error: "no_connection" },
    };
  }, []);

  const change = useCallback(
    async (id: string, command: AssetTypeCommand): Promise<WriteOutcome> => {
      const refused = unsendable();
      if (refused) return refused;
      const asked = scope.current;
      const now = stateRef.current;
      const detail = now.details[id];
      const fromDetail =
        detail?.kind === "loaded" ? detail.detail.type : detail?.saved?.type;
      const fromList =
        now.list.kind === "loaded"
          ? now.list.view.types.find((t) => t.id === id)
          : undefined;
      const version = Math.max(
        fromDetail?.version ?? 0,
        fromList?.version ?? 0,
      );
      const n = ++seq.current;
      const result = await api.change(asked.siteId, id, version, command);
      return settle(asked.key, n, result);
    },
    [api, settle, unsendable],
  );

  const create = useCallback(
    async (input: CreateAssetType): Promise<WriteOutcome> => {
      const refused = unsendable();
      if (refused) return refused;
      const asked = scope.current;
      const n = ++seq.current;
      const result = await api.create(asked.siteId, input);
      return settle(asked.key, n, result);
    },
    [api, settle, unsendable],
  );

  return { state, reload, loadDetail, change, create };
}
