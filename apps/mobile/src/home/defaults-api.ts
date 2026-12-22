import {
  type HomeChoice,
  type HomeDefault,
  type HomeStartAnswer,
  parseHomeDefault,
  parseHomeStart,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as HomeDefaultError,
  parseError,
} from "../pm-compliance/api.ts";

export interface HomeDefaultsApi {
  start(): Promise<Answer<HomeStartAnswer, HomeDefaultError>>;
  choose(
    choice: HomeChoice,
  ): Promise<Answer<HomeStartAnswer, HomeDefaultError>>;
  preview(id: string): Promise<Answer<HomeDefault, HomeDefaultError>>;
}

export function homeDefaultsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): HomeDefaultsApi {
  const call = apiCaller(baseUrl, parseError, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const start = `${site}/home-start`;
  return {
    start: () =>
      call(start, { method: "GET", secret: true, token }, parseHomeStart),
    choose: (choice) =>
      call(
        start,
        { method: "PUT", secret: true, token, body: choice },
        parseHomeStart,
      ),
    preview: (id) =>
      call(
        `${site}/home-defaults/${encodeURIComponent(id)}`,
        { method: "GET", secret: true, token },
        parseHomeDefault,
      ),
  };
}
