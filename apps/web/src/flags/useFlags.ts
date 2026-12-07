import {
  type AssetDetail,
  type Flag,
  type FlagCommand,
  mayOpenFlag,
  type NewAssetRequest,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
} from "react";
import type { AssetsApi } from "../assets-api.ts";
import type { FlagsApi, FlagsFailure, RaiseFlag } from "../flags-api.ts";
import { flagsReducer, flagsScope, openFlags } from "../flags-model.ts";

/**
 * How a flag call ended. `left`: the person switched site, or their flag
 * roles changed, before Hum answered, so nothing of it shows here.
 */
export type FlagSend =
  | { ok: true; flag: Flag }
  | { ok: false; error: FlagsFailure }
  | { ok: false; left: true };

const LEFT = { ok: false, left: true } as const;

/**
 * Equipment flags at the open site (#98): the list, and every action on it.
 * Adding an asset from a flag is two calls on purpose: the asset is made
 * first, so if another handler acted on the flag first the asset stays an
 * asset and the refusal card offers to attach the flag to it (rule 9).
 */
export function useFlags({
  api,
  assetsApi,
  personId,
  siteId,
  may,
  online,
  active,
  onAssetsChanged,
}: {
  /** Undefined when the person may neither flag nor handle flags here. */
  api: FlagsApi | undefined;
  assetsApi: AssetsApi;
  personId: string;
  siteId: string;
  may: { flag: boolean; handle: boolean };
  online: boolean;
  active: boolean;
  onAssetsChanged: () => void;
}) {
  const key = flagsScope(personId, siteId, may);
  const [state, dispatch] = useReducer(flagsReducer, key, openFlags);
  // The scope answers belong to: read when they arrive, never captured.
  const scope = useRef(key);
  const loads = useRef(0);

  useLayoutEffect(() => {
    scope.current = key;
    dispatch({ type: "opened", key });
  }, [key]);

  const reload = useCallback(async () => {
    if (!api) return;
    const visit = ++loads.current;
    dispatch({ type: "loading" });
    const result = await api.list(siteId);
    if (visit !== loads.current) return;
    dispatch(
      result.ok
        ? { type: "loaded", key, view: result.value }
        : { type: "failed", key },
    );
  }, [api, siteId, key]);

  /**
   * Opens a flag Hum just sent from an asset's page, and asks for the list
   * again at once: a list asked for earlier is dropped when it lands, so it
   * can't put back an older copy of this flag. False when it isn't one this
   * person holds here now.
   */
  const show = useCallback(
    (flag: Flag): boolean => {
      const held = { flag: may.flag, handle: may.handle };
      if (!mayOpenFlag(flag, { personId, siteId, may: held })) return false;
      dispatch({ type: "show", key, flag, personId, may: held });
      void reload();
      return true;
    },
    [key, personId, siteId, may.flag, may.handle, reload],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: a site change or coming back online loads again.
  useEffect(() => {
    if (active && online) void reload();
  }, [active, online, siteId, reload]);

  const finish = useCallback(
    async (
      sent: Promise<
        { ok: true; value: Flag } | { ok: false; error: FlagsFailure }
      >,
    ): Promise<FlagSend> => {
      const asked = scope.current;
      const result = await sent;
      if (scope.current !== asked) return LEFT;
      if (result.ok) {
        dispatch({ type: "saved", key: asked, flag: result.value });
        return { ok: true, flag: result.value };
      }
      return { ok: false, error: result.error };
    },
    [],
  );

  const raise = useCallback(
    (input: RaiseFlag) =>
      api
        ? finish(api.raise(siteId, input))
        : Promise.resolve<FlagSend>({
            ok: false,
            error: { error: "no_connection" },
          }),
    [api, finish, siteId],
  );

  /** The asset an add just made, for the refusal card when the add loses. */
  const pendingAsset = useRef<{
    id: string;
    code: string | null;
    name: string;
  } | null>(null);

  const command = useCallback(
    async (
      flag: Flag,
      sent: FlagCommand,
      photo?: string,
    ): Promise<FlagSend> => {
      if (!api) return { ok: false, error: { error: "no_connection" } };
      const asked = scope.current;
      const result = await finish(api.command(flag.id, sent, photo));
      if ("left" in result) return result;
      if (!result.ok && isFirstActionError(result.error)) {
        await reload();
        if (scope.current !== asked) return LEFT;
        dispatch({
          type: "refused",
          key: asked,
          refusal: {
            flag_id: flag.id,
            asset:
              sent.kind === "add" || sent.kind === "attach"
                ? pendingAsset.current
                : null,
          },
          flag: null,
        });
      }
      if (result.ok && (sent.kind === "add" || sent.kind === "attach"))
        onAssetsChanged();
      return result;
    },
    [api, finish, reload, onAssetsChanged],
  );

  const addFromFlag = useCallback(
    async (
      flag: Flag,
      input: NewAssetRequest,
      keepPhoto: boolean,
    ): Promise<FlagSend | { ok: false; asset: "refused"; detail: unknown }> => {
      const asked = scope.current;
      const made = await assetsApi.create(siteId, input);
      if (scope.current !== asked) return LEFT;
      if (!made.ok) return { ok: false, asset: "refused", detail: made.error };
      const asset: AssetDetail = made.value;
      onAssetsChanged();
      pendingAsset.current = {
        id: asset.id,
        code: asset.code,
        name: asset.name,
      };
      const result = await command(flag, {
        kind: "add",
        asset_id: asset.id,
        keep_photo: keepPhoto,
      });
      pendingAsset.current = null;
      return result;
    },
    [assetsApi, siteId, command, onAssetsChanged],
  );

  const nameplateAvailability = useCallback(
    () => assetsApi.nameplateAvailability(siteId),
    [assetsApi, siteId],
  );

  return {
    /** The scope this render belongs to (`flagsScope`). */
    scope: key,
    state,
    dispatch,
    reload,
    show,
    raise,
    command,
    addFromFlag,
    nameplateAvailability,
    readNameplate: (flagId: string, signal: AbortSignal) =>
      assetsApi.readNameplate(siteId, { flag_id: flagId }, signal),
    enabled: Boolean(api),
  };
}

export type Flags = ReturnType<typeof useFlags>;

function isFirstActionError(error: FlagsFailure): boolean {
  return (
    error.error === "flag_handled" ||
    error.error === "flag_not_dismissed" ||
    error.error === "flag_withdrawn"
  );
}
