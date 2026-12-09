package com.hum.push;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyPair;
import java.security.KeyStore;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps the phone's sealed-text key pair (#414): the PKCS#8 private key
 * wrapped with AES-GCM under an Android Keystore key, and the public key, in
 * app-private preferences. Static and synchronized, so the app and its
 * headless background task share one key pair.
 */
final class SealedKeyStore {
  private static final String PREFS = "hum.push";
  private static final String PUBLIC_KEY = "sealed_public_key";
  private static final String PRIVATE_KEY = "sealed_private_key";
  private static final String WRAP_ALIAS = "hum.push.wrap";
  private static final String KEYSTORE = "AndroidKeyStore";
  private static final int IV = 12;

  private SealedKeyStore() {}

  /** This phone's public key; made once and kept. */
  static synchronized String publicKey(Context context) throws GeneralSecurityException, IOException {
    SharedPreferences prefs = prefs(context);
    String kept = prefs.getString(PUBLIC_KEY, null);
    if (kept != null && privateKey(prefs) != null) return kept;
    // None yet, or its wrapping key is gone (a backup restored on another phone): start again.
    KeyPair pair = SealedBox.makeKeyPair();
    String publicKey = SealedBox.publicKey((ECPublicKey) pair.getPublic());
    prefs
        .edit()
        .putString(PUBLIC_KEY, publicKey)
        .putString(PRIVATE_KEY, SealedBox.encode(wrap(pair.getPrivate().getEncoded())))
        .commit();
    return publicKey;
  }

  static synchronized String open(Context context, String wakeId, String sealed)
      throws GeneralSecurityException, IOException {
    ECPrivateKey key = privateKey(prefs(context));
    if (key == null) throw new GeneralSecurityException("no sealed-text key yet");
    return SealedBox.open(sealed, wakeId, key);
  }

  /**
   * Sign-out: forgets the key pair and the Keystore key that wraps it, so text
   * a server that missed the sign-out still seals opens nowhere. The next
   * {@link #publicKey} makes a new pair.
   */
  static synchronized void clear(Context context) throws GeneralSecurityException, IOException {
    prefs(context).edit().remove(PUBLIC_KEY).remove(PRIVATE_KEY).commit();
    KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
    keyStore.load(null);
    if (keyStore.containsAlias(WRAP_ALIAS)) keyStore.deleteEntry(WRAP_ALIAS);
  }

  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  private static ECPrivateKey privateKey(SharedPreferences prefs) throws IOException {
    String wrapped = prefs.getString(PRIVATE_KEY, null);
    byte[] bytes = wrapped == null ? null : SealedBox.decode(wrapped);
    if (bytes == null || bytes.length <= IV) return null;
    try {
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.DECRYPT_MODE, wrapKey(), new GCMParameterSpec(128, bytes, 0, IV));
      return SealedBox.restoreKey(cipher.doFinal(bytes, IV, bytes.length - IV));
    } catch (GeneralSecurityException e) {
      return null;
    }
  }

  /** iv (12) | ciphertext and tag; the Keystore picks the iv. */
  private static byte[] wrap(byte[] pkcs8) throws GeneralSecurityException, IOException {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, wrapKey());
    byte[] body = cipher.doFinal(pkcs8);
    byte[] out = Arrays.copyOf(cipher.getIV(), IV + body.length);
    System.arraycopy(body, 0, out, IV, body.length);
    return out;
  }

  private static SecretKey wrapKey() throws GeneralSecurityException, IOException {
    KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
    keyStore.load(null);
    Key kept = keyStore.getKey(WRAP_ALIAS, null);
    if (kept instanceof SecretKey) return (SecretKey) kept;
    KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
    generator.init(
        new KeyGenParameterSpec.Builder(
                WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
    return generator.generateKey();
  }
}
