import * as SecureStore from "expo-secure-store";
import { SQLiteStorage } from "expo-sqlite/kv-store";
import { newDeviceId } from "./device-id.ts";
import { phoneStorage, type SecureSlots } from "./saved.ts";

/**
 * `phoneStorage` on the secure store (Keychain, Android Keystore) and the
 * profile's SQLite key-value file. The device id lives in the secure store too.
 */
const DEVICE_ID = "hum.device-id";
const PROFILE = "profile";

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const secure: SecureSlots = {
  get: (key) => SecureStore.getItemAsync(key, options),
  set: (key, value) => SecureStore.setItemAsync(key, value, options),
  delete: (key) => SecureStore.deleteItemAsync(key, options),
};

let kv: SQLiteStorage | null = null;
const profiles = () => {
  kv ??= new SQLiteStorage("hum-profile.db");
  return kv;
};

export const {
  load: loadSaved,
  saveProfile,
  saveSignIn,
  forgetToken,
  holdSignOut,
  sendPendingSignOut,
} = phoneStorage(secure, {
  get: () => profiles().getItemSync(PROFILE),
  set: (text) => profiles().setItemSync(PROFILE, text),
});

/** This phone's id, made once and kept. */
export async function deviceId(): Promise<string> {
  const saved = await secure.get(DEVICE_ID);
  if (saved) return saved;
  const id = newDeviceId();
  await secure.set(DEVICE_ID, id);
  return id;
}
