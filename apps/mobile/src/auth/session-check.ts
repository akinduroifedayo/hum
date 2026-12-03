import type { Answer } from "./api.ts";

/**
 * Whether the signed-in shell should ask `GET /api/session`: `due` (asking,
 * or about to), `failing` (the last ask got no answer, so ask again on
 * foreground or the timer) or `done` (the server answered).
 */
export type SessionCheck = "due" | "failing" | "done";

export type CheckEvent =
  | { type: "answer"; answer: Answer<unknown> }
  | { type: "foreground" }
  | { type: "tick" };

/** How often to ask again while the last ask got no answer. */
export const RECHECK_MS = 60_000;

export function nextCheck(
  check: SessionCheck,
  event: CheckEvent,
): SessionCheck {
  switch (event.type) {
    case "answer":
      if (check !== "due") return check;
      return event.answer.kind === "unreachable" ? "failing" : "done";
    case "foreground":
    case "tick":
      return check === "failing" ? "due" : check;
  }
}
