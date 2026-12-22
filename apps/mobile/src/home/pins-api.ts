import {
  type AddHomePin,
  type HomePin,
  parseHomePin,
  parseHomePins,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as HomePinError,
  parseError,
} from "../pm-compliance/api.ts";

export interface HomePinsApi {
  list(): Promise<Answer<HomePin[], HomePinError>>;
  add(id: string, pin: AddHomePin): Promise<Answer<HomePin, HomePinError>>;
  remove(id: string): Promise<Answer<undefined, HomePinError>>;
}

export function homePinsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): HomePinsApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/home-pins`;
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    list: () =>
      call(path, { method: "GET", secret: true, token }, parseHomePins),
    add: (id, pin) =>
      call(
        one(id),
        { method: "PUT", secret: true, token, body: pin },
        parseHomePin,
      ),
    remove: (id) =>
      call(one(id), { method: "DELETE", secret: true, token }, () => undefined),
  };
}
