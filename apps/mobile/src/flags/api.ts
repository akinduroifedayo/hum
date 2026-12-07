import { t } from "@hum/i18n/mobile";
import { type AssetFlagsView, parseAssetFlagsView } from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { mayCarryCredentials } from "../auth/server.ts";

/**
 * `GET /api/assets/:id/flags`: the photos kept on an asset, which anyone who
 * reads it sees, and the flags behind it only for their raiser and handlers
 * (rule 9). Asked only for the asset page that is open, so pulls carry no
 * photo a reader may not otherwise hold.
 */
export function assetFlagsOf(
  baseUrl: string,
  token: string,
  assetId: string,
  options: ApiOptions = {},
): Promise<Answer<AssetFlagsView, never>> {
  return apiCaller<never>(baseUrl, () => null, options)(
    `/api/assets/${encodeURIComponent(assetId)}/flags`,
    { method: "GET", secret: true, token },
    (body) => {
      const view = parseAssetFlagsView(body);
      if (!view) throw new Error("not an asset's flags");
      return view;
    },
  );
}

/** An image source for a photo through Hum's checked route, or null where this build won't send the token. */
export function flagPhotoSource(
  baseUrl: string,
  token: string,
  photoId: string,
  dev: boolean,
): { uri: string; headers: Record<string, string> } | null {
  if (!mayCarryCredentials(baseUrl, dev)) return null;
  return {
    uri: `${baseUrl}/api/flag-photos/${encodeURIComponent(photoId)}`,
    headers: {
      authorization: t(
        "mobile.flags.api.flagPhotoSource.headers.authorization",
        { token },
      ),
    },
  };
}
