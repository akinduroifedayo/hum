import {
  type LabelError,
  type LabelLookup,
  type LabelRef,
  labelToken,
  parseLabelError,
  parseLabelLookup,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

/** `GET /api/labels/:token`: what Hum knows of a label this phone hasn't saved. */
export function lookUpLabel(
  baseUrl: string,
  token: string,
  ref: LabelRef,
  options: ApiOptions = {},
): Promise<Answer<LabelLookup, LabelError>> {
  return apiCaller(baseUrl, parseLabelError, options)(
    `/api/labels/${labelToken(ref)}`,
    { method: "GET", secret: true, token },
    parseLabelLookup,
  );
}
