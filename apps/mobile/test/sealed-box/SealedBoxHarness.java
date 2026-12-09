package com.hum.push;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.interfaces.ECPublicKey;

/**
 * Drives modules/hum-push/android/.../SealedBox.java for push-sealed-box.test.ts:
 *   keygen                         prints "<public key> <PKCS#8 private key, base64url>"
 *   open <private> <wake> <sealed> prints the text; exits 1 when it doesn't open
 */
final class SealedBoxHarness {
  public static void main(String[] args) throws Exception {
    if (args.length == 1 && args[0].equals("keygen")) {
      KeyPair pair = SealedBox.makeKeyPair();
      System.out.println(
          SealedBox.publicKey((ECPublicKey) pair.getPublic())
              + " "
              + SealedBox.encode(pair.getPrivate().getEncoded()));
    } else if (args.length == 4 && args[0].equals("open")) {
      try {
        String text = SealedBox.open(args[3], args[2], SealedBox.restoreKey(SealedBox.decode(args[1])));
        System.out.write(text.getBytes(StandardCharsets.UTF_8));
        System.out.flush();
      } catch (GeneralSecurityException e) {
        System.exit(1);
      }
    } else {
      System.exit(2);
    }
  }
}
