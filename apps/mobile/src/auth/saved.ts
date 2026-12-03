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

const TOKEN = "hum.token";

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

  /** Signing out, or a session the server ended, forgets the token. Work on the phone stays. */
  const forgetToken = (): Promise<void> => secure.delete(TOKEN);

  return {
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
      const saved: SavedToken = {
        token,
        personId: profile.view.person.id,
        server: profile.server,
      };
      await secure.set(TOKEN, JSON.stringify(saved));
    },
    forgetToken,
  };
}
