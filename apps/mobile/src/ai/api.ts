import {
  type AiFeature,
  type AiProviderRequest,
  type AiSettingsError,
  type AiSettingsView,
  parseAiSettingsError,
  parseAiSettingsView,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type AiAnswer = Answer<AiSettingsView, AiSettingsError>;

/**
 * The site's AI settings routes (#164) from a phone (#407). Online only: the
 * answer stays in memory and nothing here is queued. Hum answers `web_only`
 * to a setup mode sent with a phone token.
 */
export interface AiApi {
  settings(siteId: string): Promise<AiAnswer>;
  setFeature(
    siteId: string,
    feature: AiFeature,
    on: boolean,
  ): Promise<AiAnswer>;
  setProvider(siteId: string, request: AiProviderRequest): Promise<AiAnswer>;
}

export function aiApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): AiApi {
  const call = apiCaller(baseUrl, parseAiSettingsError, options);
  const path = (siteId: string, rest = "") =>
    `/api/sites/${encodeURIComponent(siteId)}/ai${rest}`;
  return {
    settings: (siteId) =>
      call(
        path(siteId),
        { method: "GET", secret: true, token },
        parseAiSettingsView,
      ),
    setFeature: (siteId, feature, on) =>
      call(
        path(siteId, "/features"),
        { method: "PATCH", secret: true, token, body: { feature, on } },
        parseAiSettingsView,
      ),
    setProvider: (siteId, request) =>
      call(
        path(siteId, "/provider"),
        { method: "POST", secret: true, token, body: request },
        parseAiSettingsView,
      ),
  };
}
