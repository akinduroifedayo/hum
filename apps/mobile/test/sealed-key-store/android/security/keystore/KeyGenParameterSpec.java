package android.security.keystore;

import java.security.spec.AlgorithmParameterSpec;

/** Compiles SealedKeyStore on a desktop JVM; the test never builds one (see SealedKeyStoreHarness). */
public final class KeyGenParameterSpec implements AlgorithmParameterSpec {
  public static final class Builder {
    public Builder(String alias, int purposes) {}

    public Builder setBlockModes(String... modes) {
      return this;
    }

    public Builder setEncryptionPaddings(String... paddings) {
      return this;
    }

    public Builder setKeySize(int bits) {
      return this;
    }

    public KeyGenParameterSpec build() {
      return new KeyGenParameterSpec();
    }
  }
}
