import type { AuthApi } from "./api.ts";
import { newDeviceId } from "./device-id.ts";
import { type Profile, parseProfile } from "./profile.ts";

/** The phone's secure store (Keychain, Android Keystore), by key. */
export interface SecureSlots {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** The small key-value file the profile sits in. */
export interface ProfileFile {
  get(): string | null;
  set(text: string): void;
}

/**
 * The session token with the person and server it was issued to, kept as one
 * secure value so the two can never come from different sign-ins.
 */
export interface SavedToken {
  token: string;
  personId: string;
  server: string;
}

export interface Saved {
  profile: Profile | null;
  token: SavedToken | null;
}

const DEVICE_ID = "hum.device-id";
const TOKEN = "hum.token";
const PENDING_SIGN_OUT = "hum.pending-sign-out";

/** Null for anything else, including the bare token an older build saved. */
function parseSavedToken(text: string | null): SavedToken | null {
  if (text === null) return null;
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body !== "object" || body === null) return null;
    const { token, personId, server } = body as Record<string, unknown>;
    return typeof token === "string" &&
      typeof personId === "string" &&
      typeof server === "string"
      ? { token, personId, server }
      : null;
  } catch {
    return null;
  }
}

/**
 * What the phone keeps between launches. The token is the one secret, so it
 * lives in the secure store, readable only on this phone. The profile is not
 * secret and sits in a small SQLite key-value file.
 */
export function phoneStorage(secure: SecureSlots, profiles: ProfileFile) {
  const saveProfile = (profile: Profile): void =>
    profiles.set(JSON.stringify(profile));

  const savedToken = (profile: Profile, token: string): string =>
    JSON.stringify({
      token,
      personId: profile.view.person.id,
      server: profile.server,
    } satisfies SavedToken);

  /** Signing out, or a session the server ended, forgets the token. Work on the phone stays. */
  const forgetToken = (): Promise<void> => secure.delete(TOKEN);

  return {
    /** Sign-ins replace the token but keep the device that owns its receipts. */
    async deviceId(): Promise<string> {
      const saved = await secure.get(DEVICE_ID);
      if (saved) return saved;
      const id = newDeviceId();
      await secure.set(DEVICE_ID, id);
      return id;
    },
    /**
     * Reads what the phone holds. A token with no profile (an iOS Keychain
     * entry left by an earlier install) is forgotten, so the phone starts fresh.
     */
    async load(): Promise<Saved> {
      const profile = parseProfile(profiles.get());
      const token = await secure.get(TOKEN);
      if (token && !profile) {
        await forgetToken();
        return { profile, token: null };
      }
      return { profile, token: parseSavedToken(token) };
    },
    saveProfile,
    /**
     * Keeps a new sign-in: the profile first, then the token with its owner.
     * Dying between the two leaves the new profile and no token for it.
     */
    async saveSignIn(profile: Profile, token: string): Promise<void> {
      saveProfile(profile);
      await secure.set(TOKEN, savedToken(profile, token));
    },
    forgetToken,
    /**
     * Signing out: the ended token moves to the pending-sign-out slot, which
     * only `sendPendingSignOut` reads, so it can end the session on the server
     * later even with no connection now.
     */
    async holdSignOut(profile: Profile, token: string): Promise<void> {
      await secure.set(PENDING_SIGN_OUT, savedToken(profile, token));
      await forgetToken();
    },
    /**
     * Sends a held sign-out, at launch, on reconnect or after a sign-in. Any
     * answer from the server clears it; no answer keeps it for next time.
     */
    async sendPendingSignOut(
      apiFor: (server: string) => Pick<AuthApi, "signOut">,
    ): Promise<void> {
      const text = await secure.get(PENDING_SIGN_OUT);
      const pending = parseSavedToken(text);
      if (!pending) return;
      const answer = await apiFor(pending.server).signOut(pending.token);
      if (answer.kind === "unreachable") return;
      if ((await secure.get(PENDING_SIGN_OUT)) === text)
        await secure.delete(PENDING_SIGN_OUT);
    },
  };
}
