import type { AssetDetail, Flag, FlagCommand, NewAsset } from "@hum/session";
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { AssetsApi } from "../assets-api.ts";
import type { FlagsApi, FlagsFailure, RaiseFlag } from "../flags-api.ts";
import { flagsReducer, initialFlags } from "../flags-model.ts";

export type FlagSend =
  | { ok: true; flag: Flag }
  | { ok: false; error: FlagsFailure };

/**
 * Equipment flags at the open site (#98): the list, and every action on it.
 * Adding an asset from a flag is two calls on purpose: the asset is made
 * first, so if another handler acted on the flag first the asset stays an
 * asset and the refusal card offers to attach the flag to it (rule 9).
 */
export function useFlags({
  api,
  assetsApi,
  siteId,
  online,
  active,
  onAssetsChanged,
}: {
  api: FlagsApi | undefined;
  assetsApi: AssetsApi;
  siteId: string;
  online: boolean;
  active: boolean;
  onAssetsChanged: () => void;
}) {
  const [state, dispatch] = useReducer(flagsReducer, initialFlags);
  const loads = useRef(0);

  const reload = useCallback(async () => {
    if (!api) return;
    const visit = ++loads.current;
    dispatch({ type: "loading" });
    const result = await api.list(siteId);
    if (visit !== loads.current) return;
    dispatch(
      result.ok ? { type: "loaded", view: result.value } : { type: "failed" },
    );
  }, [api, siteId]);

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
      const result = await sent;
      if (result.ok) {
        dispatch({ type: "saved", flag: result.value });
        return { ok: true, flag: result.value };
      }
      return { ok: false, error: result.error };
    },
    [],
  );

  const raise = useCallback(
    (input: Omit<RaiseFlag, "id">) =>
      api
        ? finish(api.raise(siteId, { ...input, id: crypto.randomUUID() }))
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
      const result = await finish(api.command(flag.id, sent, photo));
      if (!result.ok && isFirstActionError(result.error)) {
        await reload();
        dispatch({
          type: "refused",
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
      input: Omit<NewAsset, "id">,
      keepPhoto: boolean,
    ): Promise<FlagSend | { ok: false; asset: "refused"; detail: unknown }> => {
      const made = await assetsApi.create(siteId, {
        ...input,
        id: crypto.randomUUID(),
      });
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

  return {
    state,
    dispatch,
    reload,
    raise,
    command,
    addFromFlag,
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
