import type { SessionLoss } from "@hum/session";
import type { AuthApi } from "./api.ts";
import type { Profile } from "./profile.ts";

/**
 * Why this phone lost its session. A background read can see a missing token
 * before a call that carries the sync identity does, so it asks Hum once more.
 */
export async function settledLoss(
  error: SessionLoss | "restored",
  { view }: Profile,
  token: string,
  api: Pick<AuthApi, "session">,
): Promise<SessionLoss | "restored"> {
  if (
    (error !== "signed_out" && error !== "session_ended") ||
    !view.sync_identity
  )
    return error;
  const answer = await api.session(token, view.sync_identity);
  return answer.kind === "refused" &&
    answer.error.error === "session_ended" &&
    answer.error.restored
    ? "restored"
    : error;
}
