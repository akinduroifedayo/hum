import { PLACEHOLDER_HEADERS } from "@hum/sync";

/** Who is calling: a person, on one device. */
export interface Identity {
  person_id: string;
  device_id: string;
}

export type Identify = (headers: Headers) => Identity | null;

/**
 * PLACEHOLDER (#64 removes): believes whatever person and device the request
 * names in its headers. For tests and local development only; identityFromEnv
 * refuses to hand it out in production.
 */
export function placeholderIdentity(headers: Headers): Identity | null {
  const person = headers.get(PLACEHOLDER_HEADERS.person)?.trim();
  const device = headers.get(PLACEHOLDER_HEADERS.device)?.trim();
  if (!person || !device || person.length > 200 || device.length > 200)
    return null;
  return { person_id: person, device_id: device };
}

export class PlaceholderInProductionError extends Error {
  override name = "PlaceholderInProductionError";
}

/** The identity check for this environment. Without one, sync answers 401. */
export function identityFromEnv(env: NodeJS.ProcessEnv): Identify | undefined {
  if (env.HUM_PLACEHOLDER_IDENTITY !== "1") return undefined;
  if (env.NODE_ENV === "production")
    throw new PlaceholderInProductionError(
      "HUM_PLACEHOLDER_IDENTITY=1 is for tests and local development only; refusing to start with NODE_ENV=production.",
    );
  return placeholderIdentity;
}
