import type { ActorTx } from "@hum/db";
import {
  isRecordId,
  type LabelRef,
  type RequestCreateError,
  type Role,
  requestDescriptionProblem,
} from "@hum/session";
import type { StoredValues } from "./agent-fields.ts";
import { asSystem } from "./close-out.ts";
import { type AppSender, appSender, sendAsActor } from "./requests.ts";

/**
 * A request an agent or integration raises (#1475): what its proposal holds,
 * and the write. The checks, the event and the place in triage are those of
 * a person's request sent in Hum (`sendAsActor`). It carries no photos.
 */

export interface ProposedRequest {
  asset_id: string | null;
  location_id: string | null;
  description: string;
}

/** What Hum refuses about a request before or as it is written. */
export type RequestRaiseError =
  | RequestCreateError
  | { error: "bad_request" }
  | { error: "role_refused" }
  | { error: "id_taken" };

const KEYS = ["asset_id", "location_id", "description"];

/** Reads the call's own fields: an asset or a location, never both, and the words. */
export function readProposedRequest(
  body: Record<string, unknown>,
): ProposedRequest | RequestRaiseError {
  if (Object.keys(body).some((key) => !KEYS.includes(key)))
    return { error: "bad_request" };
  const { asset_id = null, location_id = null, description = "" } = body;
  const place = asset_id ?? location_id;
  if (
    typeof description !== "string" ||
    !isRecordId(place) ||
    (asset_id !== null && location_id !== null)
  )
    return { error: "bad_request" };
  const problem = requestDescriptionProblem(description);
  if (problem) return { error: "invalid", field: "description", problem };
  return {
    asset_id: asset_id === null ? null : place.toLowerCase(),
    location_id: asset_id === null ? place.toLowerCase() : null,
    description: description.trim(),
  };
}

const placeOf = (r: ProposedRequest): LabelRef =>
  r.asset_id
    ? { kind: "asset", id: r.asset_id }
    : { kind: "location", id: String(r.location_id) };

const sentOr = (
  sent: Awaited<ReturnType<typeof sendAsActor>>,
): { id: string } | RequestRaiseError | null =>
  "record" in sent
    ? null
    : sent.error === "not_allowed"
      ? { error: "id_taken" }
      : { error: sent.error };

/** Sends it as the program itself, where its role may send requests. `limited` as in `sendAsActor`. */
export async function raiseRequest(
  tx: ActorTx,
  siteId: string,
  id: string,
  request: ProposedRequest,
  limited: boolean,
): Promise<{ id: string } | RequestRaiseError> {
  const sender = await appSender(tx, siteId);
  if (!sender) return { error: "role_refused" };
  const sent = await sendAsActor(
    tx,
    siteId,
    { id, description: request.description },
    placeOf(request),
    sender,
    limited,
  );
  return sentOr(sent) ?? { id };
}

/** Sends a proposal's request as the program that made it, while `tx.actor` confirms it. */
export async function raiseProposed(
  tx: ActorTx,
  row: {
    id: string;
    site_id: string;
    agent_id: string;
    acting_role: Role;
    acting_company: boolean;
    proposed: StoredValues;
  },
  description: string,
): Promise<{ id: string } | RequestRaiseError> {
  const { asset_id, location_id } = row.proposed as {
    asset_id: string | null;
    location_id: string | null;
  };
  const sender: AppSender = {
    kind: row.acting_role === "Requester" ? "requester" : "staff",
    role: { role: row.acting_role, company: row.acting_company },
  };
  const sent = await asSystem(
    tx,
    "program_request",
    [row.agent_id, row.acting_role, String(row.acting_company)],
    (program) =>
      sendAsActor(
        program,
        row.site_id,
        { id: row.id, description },
        placeOf({ asset_id, location_id, description }),
        sender,
      ),
  );
  return sentOr(sent) ?? { id: row.id };
}
