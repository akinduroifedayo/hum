import {
  type AssetFlagsView,
  type Flag,
  type FlagCommand,
  type FlagError,
  type FlagsView,
  flagOf,
  isFlagRefusal,
  parseAssetFlagsView,
  parseFlagsView,
  SessionViewError,
} from "@hum/session";
import * as api from "./api-call.ts";

/** Equipment flags (#98): the web's client for the flags routes. */
export type FlagsFailure = api.Failure<FlagError>;
export type FlagsResult<T> = api.Result<T, FlagError>;

export interface RaiseFlag {
  id: string;
  name: string;
  location_id: string;
  near_asset_id: string | null;
  note: string | null;
  /** Base64 JPEG, no `data:` prefix. */
  photo: string | null;
}

export interface FlagsApi {
  list(siteId: string): Promise<FlagsResult<FlagsView>>;
  raise(siteId: string, input: RaiseFlag): Promise<FlagsResult<Flag>>;
  /** `POST /api/flags/:id/<kind>`; an edit may carry a new photo. */
  command(
    id: string,
    command: FlagCommand,
    photo?: string,
  ): Promise<FlagsResult<Flag>>;
  forAsset(assetId: string): Promise<FlagsResult<AssetFlagsView>>;
}

/** Where a flag's photo is served, for an `<img>`. */
export function flagPhotoUrl(photoId: string): string {
  return `/api/flag-photos/${encodeURIComponent(photoId)}`;
}

const SIMPLE = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "id_taken",
]);

export function parseFlagError(body: unknown): FlagError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { error } = body as { error: unknown };
  if (typeof error !== "string") return null;
  if (SIMPLE.has(error) || isFlagRefusal(error)) return { error } as FlagError;
  if (error === "invalid") {
    const { field, problem } = body as { field?: unknown; problem?: unknown };
    if (
      (field === "name" ||
        field === "note" ||
        field === "reason" ||
        field === "photo") &&
      (problem === "blank" || problem === "too_long" || problem === "not_jpeg")
    )
      return { error, field, problem };
  }
  return null;
}

function parseAnswer(body: unknown): Flag {
  const flag =
    typeof body === "object" && body !== null && "flag" in body
      ? flagOf(body.flag)
      : null;
  if (!flag) throw new SessionViewError("answer has no flag");
  return flag;
}

function parsed<T>(read: (body: unknown) => T | null) {
  return (body: unknown): T => {
    const value = read(body);
    if (!value) throw new SessionViewError("answer is not a flags view");
    return value;
  };
}

export function createFlagsApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): FlagsApi {
  const call = api.createCaller(fetchImpl, parseFlagError);
  const sitePath = (id: string) => `/api/sites/${encodeURIComponent(id)}/flags`;
  return {
    list: (id) => call(sitePath(id), { method: "GET" }, parsed(parseFlagsView)),
    raise: (id, body) =>
      call(sitePath(id), { method: "POST", body }, parseAnswer),
    command: (id, { kind, ...body }, photo) =>
      call(
        `/api/flags/${encodeURIComponent(id)}/${kind}`,
        {
          method: "POST",
          body: photo === undefined ? body : { ...body, photo },
        },
        parseAnswer,
      ),
    forAsset: (id) =>
      call(
        `/api/assets/${encodeURIComponent(id)}/flags`,
        { method: "GET" },
        parsed(parseAssetFlagsView),
      ),
  };
}
