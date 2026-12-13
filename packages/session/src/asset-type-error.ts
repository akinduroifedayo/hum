import {
  type AssetTypeError,
  type AssetTypeInputField,
  type AssetTypeProblem,
  assetTypeProblemMessages,
  parseAssetTypeDetail,
} from "./asset-types.ts";
import { isObject } from "./parse.ts";

const inputFields = [
  "name",
  "drawing",
  "copyFromId",
  "defaults",
  "field.name",
  "field.kind",
  "field.unit",
  "field.options",
  "pm.title",
  "pm.interval_days",
  "pm.lead_days",
  "pm.steps",
] as const satisfies readonly AssetTypeInputField[];

export function parseAssetTypeError(body: unknown): AssetTypeError | null {
  if (!isObject(body)) return null;
  const { error } = body;
  switch (error) {
    case "bad_request":
    case "role_refused":
    case "not_found":
    case "field_not_found":
    case "default_pm_not_found":
    case "starter_locked":
    case "archived":
    case "signed_out":
    case "session_ended":
      return { error };
    case "invalid": {
      const field = inputFields.find((candidate) => candidate === body.field);
      const problem = body.problem;
      return field &&
        typeof problem === "string" &&
        Object.hasOwn(assetTypeProblemMessages, problem)
        ? { error, field, problem: problem as AssetTypeProblem }
        : null;
    }
    case "type_in_use": {
      const assets = body.assets;
      return typeof assets === "number" &&
        Number.isSafeInteger(assets) &&
        assets > 0
        ? { error, assets }
        : null;
    }
    case "version_conflict":
      try {
        return { error, current: parseAssetTypeDetail(body.current) };
      } catch {
        return null;
      }
    default:
      return null;
  }
}
