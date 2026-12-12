import {
  type AppRequestSender,
  appRequestSender,
  mayHere,
  type Session,
} from "@hum/session";

/** The asset page's lead slot (DESIGN.md, Asset lead slot): `Report a problem`. */
export type AssetLead = "reportProblem";

/**
 * Who sees `Report a problem` on a web asset page (#905): anyone Roles rule 7
 * lets send a request at the current site (`appRequestSender`, the test the
 * server sends under), who also reads the site's records, never a guest. A
 * Requester role is only held where the site requires sign-in (spec, Roles),
 * so the web passes `true`; the server checks the setting again on send. The
 * server takes no request for a retired asset.
 */
export function assetSenderOf(
  session: Session,
  retired: boolean,
): AppRequestSender | null {
  if (session.guest || retired) return null;
  if (!mayHere(session, "readSiteRecords")) return null;
  return appRequestSender(session.rolesAt[session.currentSiteCode] ?? [], true);
}

export function assetLeadOf(
  session: Session,
  retired: boolean,
): AssetLead | null {
  return assetSenderOf(session, retired) === null ? null : "reportProblem";
}
