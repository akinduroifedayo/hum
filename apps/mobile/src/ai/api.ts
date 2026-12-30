import {
  type AiAcceptance,
  type AiFeature,
  type AiProviderRequest,
  type AiSettingsError,
  type AiSettingsView,
  aiAcceptancePath,
  parseAiAcceptance,
  parseAiSettingsError,
  parseAiSettingsView,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type PmDraftsError, parsePmDraftsError } from "../pms/drafts/api.ts";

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

/**
 * Each feature, on or off, and how often its drafts were kept (#525). An Admin
 * and a Manager both read it; `/ai` itself answers a Manager 403.
 */
export function aiAcceptanceApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): (siteId: string) => Promise<Answer<AiAcceptance, PmDraftsError>> {
  const call = apiCaller(baseUrl, parsePmDraftsError, options);
  return (siteId) =>
    call(
      `/api/sites/${encodeURIComponent(siteId)}${aiAcceptancePath}`,
      { method: "GET", secret: true, token },
      parseAiAcceptance,
    );
}
