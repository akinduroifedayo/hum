import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";
import {
  instant,
  isObject,
  oneOf,
  orNull,
  text,
  whole,
} from "./full-export-api.ts";
import { type MailSettings, mailSecurities } from "./mail-service-api.ts";

/** How AI was set up before the restore; its key is never here. */
export interface KeptAi {
  mode: (typeof KEPT_AI_MODES)[number];
  provider: { id: string; label: string };
}
const KEPT_AI_MODES = ["own_key", "own_agent", "local"] as const;

/** The mail settings from before the restore; the password is never here. */
export type KeptMail = MailSettings & { username: string };

/** What a restore left switched off at one site (#1487, Import rule 31). */
export interface OffSince {
  since: string;
  agents: string[];
  invitations: string[];
  passwords: string[];
  mail: KeptMail | null;
  ai: KeptAi | null;
}

function ids(v: unknown): string[] {
  if (!Array.isArray(v)) throw new Error("expected ids");
  return v.map(text);
}

function parseMail(v: unknown): KeptMail {
  if (!isObject(v)) throw new Error("bad mail settings");
  return {
    host: text(v.host),
    port: whole(v.port),
    security: oneOf(mailSecurities, v.security),
    username: text(v.username),
    from_name: text(v.from_name),
    from_address: text(v.from_address),
  };
}

function parseAi(v: unknown): KeptAi {
  if (!isObject(v) || !isObject(v.provider)) throw new Error("bad AI settings");
  return {
    mode: oneOf(KEPT_AI_MODES, v.mode),
    provider: { id: text(v.provider.id), label: text(v.provider.label) },
  };
}

function parseOff(v: unknown): OffSince | null {
  if (!isObject(v)) throw new Error("bad answer");
  return orNull(v.off, (off) => {
    if (!isObject(off)) throw new Error("bad answer");
    return {
      since: instant(off.since),
      agents: ids(off.agents),
      invitations: ids(off.invitations),
      passwords: ids(off.passwords),
      mail: orNull(off.mail, parseMail),
      ai: orNull(off.ai, parseAi),
    };
  });
}

const READ_LIMIT_MS = 15_000;

export interface OffSinceApi {
  /** Null when this Hum was never restored. Only the site's Admins may ask. */
  read(siteId: string): Promise<Result<OffSince | null, never>>;
}

export function createOffSinceApi(fetchImpl: Fetch = humFetch): OffSinceApi {
  // Its refusals are told apart by their status alone.
  const call = createCaller<never>(fetchImpl, () => null);
  return {
    read: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/off-since-restore`,
        { method: "GET", signal: AbortSignal.timeout(READ_LIMIT_MS) },
        parseOff,
      ),
  };
}
