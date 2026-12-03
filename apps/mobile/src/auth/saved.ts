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

export interface Saved {
  profile: Profile | null;
  token: string | null;
}

const TOKEN = "hum.token";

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
      return { profile, token };
    },
    saveProfile,
    /** Keeps a new sign-in: the token, then the profile that says who it is. */
    async saveSignIn(profile: Profile, token: string): Promise<void> {
      await secure.set(TOKEN, token);
      saveProfile(profile);
    },
    forgetToken,
  };
}
