import { requireOptionalNativeModule } from "expo";

/**
 * The phone's own push module (`modules/hum-push`, #414): its sealed-text key
 * and the server and session the iOS notification service extension fetches
 * with. Null where the module isn't built in (Node tests, a build without it).
 */
export interface HumPushNative {
  /** This phone's P-256 public key, base64url (65 bytes uncompressed); made once and kept. */
  sealedKey(): Promise<string>;
  /** The text the server sealed to this phone for `wakeId`; rejects when it doesn't open. */
  openSealed(wakeId: string, ciphertext: string): Promise<string>;
  /** Lets the iOS extension fetch with this session. Android reads the app's own sign-in. */
  setWakeAccess(server: string, token: string): Promise<void>;
  /** Sign-out: on iOS also deletes the key, since the extension runs without the app. */
  clearWakeAccess(): Promise<void>;
}

// i18n-ignore: native module name
export const humPush = requireOptionalNativeModule<HumPushNative>("HumPush");
