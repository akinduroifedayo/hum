import {
  type AssetCommandKind,
  type AssetError,
  whenParts,
} from "@hum/session";
import { criticalityCopy, lifecycleCopy as words } from "./assets-copy.ts";

/** What the person is told when a command didn't go through. */
export function commandProblem(
  failure: AssetError | { error: "no_connection" | "server_error" },
  kind: AssetCommandKind,
): string {
  switch (failure.error) {
    case "no_connection":
      return words.noConnection;
    case "role_refused":
      return words.refused;
    case "asset_state_changed":
      return words.stateChanged;
    case "asset_moved":
      return words.movedFirst;
    case "asset_criticality_changed":
      return criticalityCopy.scoredFirst;
    case "asset_children_changed":
      return words.childrenChanged;
    case "asset_retired":
      return words.retiredFirst;
    case "asset_not_retired":
      return words.restoredFirst;
    case "asset_parent_retired":
      return kind === "restore" ? words.parentRetired : words.intoRetired;
    case "asset_move_cycle":
      return words.cycle;
    case "asset_location_missing":
    case "asset_parent_missing":
    case "asset_parent_other_location":
    case "not_found":
      return words.placeGone;
    case "invalid":
      return "field" in failure &&
        failure.field === "reason" &&
        failure.problem === "too_long"
        ? words.reasonLong
        : words.reasonBlank;
    default:
      return words.failed;
  }
}

/** `Today 10:42`, or `2 Dec 10:42`. */
export function whenText(iso: string, now: Date, timeZone: string): string {
  const { today, day, time } = whenParts(iso, now, timeZone);
  return `${today ? words.today : day} ${time}`;
}
