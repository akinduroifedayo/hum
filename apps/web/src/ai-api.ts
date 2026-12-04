import {
  type AiFeature,
  type AiProviderRequest,
  type AiSettingsError,
  type AiSettingsView,
  parseAiSettingsError,
  parseAiSettingsView,
} from "@hum/session";
import * as api from "./api-call.ts";

export type AiResult = api.Result<AiSettingsView, AiSettingsError>;

export interface AiApi {
  settings(siteId: string): Promise<AiResult>;
  setFeature(
    siteId: string,
    feature: AiFeature,
    on: boolean,
  ): Promise<AiResult>;
  setProvider(siteId: string, request: AiProviderRequest): Promise<AiResult>;
}

export function createAiApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): AiApi {
  const call = api.createCaller(fetchImpl, parseAiSettingsError);
  const path = (siteId: string, rest = "") =>
    `/api/sites/${encodeURIComponent(siteId)}/ai${rest}`;
  return {
    settings: (siteId) =>
      call(path(siteId), { method: "GET" }, parseAiSettingsView),
    setFeature: (siteId, feature, on) =>
      call(
        path(siteId, "/features"),
        { method: "PATCH", body: { feature, on } },
        parseAiSettingsView,
      ),
    setProvider: (siteId, request) =>
      call(
        path(siteId, "/provider"),
        { method: "POST", body: request },
        parseAiSettingsView,
      ),
  };
}
