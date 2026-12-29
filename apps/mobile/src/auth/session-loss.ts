import {
  type SessionLoss,
  type SessionView,
  sessionLossOf,
} from "@hum/session";
import type { Answer, AuthApi } from "./api.ts";
import type { Profile } from "./profile.ts";

/** Why this phone lost its session. */
export type LossReason = SessionLoss | "restored";

/**
 * How much a reason explains. A plain 401 only says the session is gone. A
 * guest's end says why, and lets their queued work go to review. A restore
 * comes first: that copy of Hum isn't the one the work was queued for.
 */
function weight(reason: LossReason): 0 | 1 | 2 {
  if (reason === "restored") return 2;
  return typeof reason === "object" ? 1 : 0;
}

/** Whether Hum has said why, so there is nothing left to ask. */
export const explained = (reason: LossReason): boolean => weight(reason) > 0;

/** The reason to keep for one session, whichever of the two came first. */
export const betterReason = (
  known: LossReason | undefined,
  found: LossReason,
): LossReason =>
  known !== undefined && weight(known) >= weight(found) ? known : found;

/** The loss a session check's answer names, or null when it names none. */
export function lossIn(answer: Answer<SessionView>): LossReason | null {
  if (answer.kind !== "refused") return null;
  const { error } = answer;
  return error.error === "session_ended" && error.restored
    ? "restored"
    : sessionLossOf(error);
}

/**
 * Why this phone lost its session. A background read can see a missing token
 * before a call that carries the sync identity does, so it asks Hum once more.
 */
export async function settledLoss(
  error: LossReason,
  { view }: Profile,
  token: string,
  api: Pick<AuthApi, "session">,
): Promise<LossReason> {
  if (explained(error) || !view.sync_identity) return error;
  const found = lossIn(await api.session(token, view.sync_identity));
  return found ? betterReason(error, found) : error;
}
