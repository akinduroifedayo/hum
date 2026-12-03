import * as SecureStore from "expo-secure-store";
import { SQLiteStorage } from "expo-sqlite/kv-store";
import { newDeviceId } from "./device-id.ts";
import { type Profile, parseProfile } from "./profile.ts";

/**
 * What the phone keeps between launches. The token is the one secret, so it
 * and the device id live in the secure store (Keychain, Android Keystore),
 * readable only on this phone. The profile is not secret and sits in a small
 * SQLite key-value file.
 */
const TOKEN = "hum.token";
const DEVICE_ID = "hum.device-id";
const PROFILE = "profile";

const secure: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

let kv: SQLiteStorage | null = null;
const profiles = () => {
  kv ??= new SQLiteStorage("hum-profile.db");
  return kv;
};

export interface Saved {
  profile: Profile | null;
  token: string | null;
}

/**
 * Reads what the phone holds. A token with no profile (an iOS Keychain entry
 * left by an earlier install) is forgotten, so the phone starts fresh.
 */
export async function loadSaved(): Promise<Saved> {
  const profile = parseProfile(profiles().getItemSync(PROFILE));
  const token = await SecureStore.getItemAsync(TOKEN, secure);
  if (token && !profile) {
    await SecureStore.deleteItemAsync(TOKEN, secure);
    return { profile, token: null };
  }
  return { profile, token };
}

export function saveProfile(profile: Profile): void {
  profiles().setItemSync(PROFILE, JSON.stringify(profile));
}

/** Signing in saves the token before the profile that says who it is. */
export async function saveToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN, token, secure);
}

/** Signing out, or a session the server ended, forgets the token. Work on the phone stays. */
export async function forgetToken(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN, secure);
}

/** This phone's id, made once and kept. */
export async function deviceId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(DEVICE_ID, secure);
  if (saved) return saved;
  const id = newDeviceId();
  await SecureStore.setItemAsync(DEVICE_ID, id, secure);
  return id;
}
