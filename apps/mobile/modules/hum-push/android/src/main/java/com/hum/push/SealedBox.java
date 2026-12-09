package com.hum.push;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Opens the sealed text a self-hosted Hum puts in a push (#414, Notifications
 * rule 10), the reverse of {@code sealText} in apps/server/src/push-sealed.ts:
 *
 * <pre>ephemeral public key (65) | iv (12) | AES-256-GCM ciphertext | tag (16)</pre>
 *
 * base64url. The AES key is HKDF-SHA256 over the ECDH secret, salted with the
 * ephemeral public key, with {@code hum push sealed v1:<wake id>} as info.
 * Plain Java (minSdk 24, so no java.util.Base64) that also runs on a desktop
 * JVM for the cross-check test.
 */
final class SealedBox {
  private static final int POINT = 65;
  private static final int IV = 12;
  private static final int TAG = 16;

  private SealedBox() {}

  static KeyPair makeKeyPair() throws GeneralSecurityException {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
    generator.initialize(new ECGenParameterSpec("secp256r1"));
    return generator.generateKeyPair();
  }

  /** The public half as the server's {@code isSealedKey} takes it: 65 bytes uncompressed, base64url. */
  static String publicKey(ECPublicKey key) {
    byte[] point = new byte[POINT];
    point[0] = 0x04;
    coordinate(key.getW().getAffineX(), point, 1);
    coordinate(key.getW().getAffineY(), point, 33);
    return encode(point);
  }

  /** The private half from its PKCS#8 bytes ({@code getEncoded()}). */
  static ECPrivateKey restoreKey(byte[] pkcs8) throws GeneralSecurityException {
    return (ECPrivateKey) KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(pkcs8));
  }

  /** Throws when the bytes were changed or were sealed for another wake or key. */
  static String open(String sealed, String wakeId, ECPrivateKey key) throws GeneralSecurityException {
    byte[] raw = decode(sealed);
    if (raw == null || raw.length < POINT + IV + TAG || raw[0] != 0x04) {
      throw new GeneralSecurityException("malformed sealed text");
    }
    byte[] ephemeral = Arrays.copyOfRange(raw, 0, POINT);
    ECPoint point = new ECPoint(
        new BigInteger(1, Arrays.copyOfRange(ephemeral, 1, 33)),
        new BigInteger(1, Arrays.copyOfRange(ephemeral, 33, POINT)));
    KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
    agreement.init(key);
    agreement.doPhase(
        KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(point, key.getParams())), true);
    byte[] aesKey = hkdf(
        agreement.generateSecret(),
        ephemeral,
        ("hum push sealed v1:" + wakeId).getBytes(StandardCharsets.UTF_8));
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(
        Cipher.DECRYPT_MODE,
        new SecretKeySpec(aesKey, "AES"),
        new GCMParameterSpec(TAG * 8, raw, POINT, IV));
    return new String(cipher.doFinal(raw, POINT + IV, raw.length - POINT - IV), StandardCharsets.UTF_8);
  }

  /** RFC 5869 with SHA-256, 32 bytes out: one expand block. */
  private static byte[] hkdf(byte[] secret, byte[] salt, byte[] info) throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(salt, "HmacSHA256"));
    byte[] pseudoRandom = mac.doFinal(secret);
    mac.init(new SecretKeySpec(pseudoRandom, "HmacSHA256"));
    mac.update(info);
    mac.update((byte) 1);
    return mac.doFinal();
  }

  private static void coordinate(BigInteger value, byte[] out, int at) {
    byte[] bytes = value.toByteArray();
    int length = Math.min(bytes.length, 32);
    System.arraycopy(bytes, bytes.length - length, out, at + 32 - length, length);
  }

  private static final char[] ALPHABET =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".toCharArray();

  /** base64url without padding. */
  static String encode(byte[] bytes) {
    StringBuilder out = new StringBuilder((bytes.length * 4 + 2) / 3);
    for (int i = 0; i < bytes.length; i += 3) {
      int chunk = (bytes[i] & 0xff) << 16;
      if (i + 1 < bytes.length) chunk |= (bytes[i + 1] & 0xff) << 8;
      if (i + 2 < bytes.length) chunk |= bytes[i + 2] & 0xff;
      int chars = Math.min(4, (bytes.length - i) * 4 / 3 + 1);
      for (int c = 0; c < chars; c++) out.append(ALPHABET[(chunk >> (18 - 6 * c)) & 0x3f]);
    }
    return out.toString();
  }

  /** base64url without padding; null for anything else. */
  static byte[] decode(String text) {
    if (text.length() % 4 == 1) return null;
    byte[] out = new byte[text.length() * 3 / 4];
    int bits = 0;
    int held = 0;
    int at = 0;
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      int value;
      if (c >= 'A' && c <= 'Z') value = c - 'A';
      else if (c >= 'a' && c <= 'z') value = c - 'a' + 26;
      else if (c >= '0' && c <= '9') value = c - '0' + 52;
      else if (c == '-') value = 62;
      else if (c == '_') value = 63;
      else return null;
      bits = (bits << 6) | value;
      held += 6;
      if (held >= 8) {
        held -= 8;
        out[at++] = (byte) (bits >> held);
        bits &= (1 << held) - 1;
      }
    }
    return out;
  }
}
