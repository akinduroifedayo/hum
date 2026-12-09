package com.hum.push;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.Key;
import java.security.KeyStoreSpi;
import java.security.Provider;
import java.security.SecureRandom;
import java.security.Security;
import java.security.cert.Certificate;
import java.util.Collections;
import java.util.Date;
import java.util.Enumeration;
import java.util.Map;
import java.util.TreeMap;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

/**
 * Runs SealedKeyStore on a desktop JVM with in-memory preferences and a fake
 * AndroidKeyStore, one command per argument:
 *
 * <pre>key    prints publicKey()
 * clear  runs clear()
 * left   prints what the preferences and the Keystore still hold</pre>
 *
 * Oracle's JDK refuses a KeyGenerator from an unsigned provider ("JCE cannot
 * authenticate the provider"), so the fake Keystore hands out a new AES key
 * for an alias it doesn't hold, standing in for the Keystore's generator.
 */
public final class SealedKeyStoreHarness {
  public static void main(String[] args) throws Exception {
    Security.addProvider(new FakeAndroidKeyStore());
    MemoryContext context = new MemoryContext();
    for (String command : args) {
      switch (command) {
        case "key":
          System.out.println(SealedKeyStore.publicKey(context));
          break;
        case "clear":
          SealedKeyStore.clear(context);
          System.out.println("cleared");
          break;
        case "left":
          System.out.println(
              "prefs=" + context.prefs.values.keySet() + " keystore=" + FakeKeyStore.KEYS.keySet());
          break;
        default:
          throw new IllegalArgumentException(command);
      }
    }
  }

  static final class MemoryContext extends Context {
    final MemoryPrefs prefs = new MemoryPrefs();

    @Override
    public SharedPreferences getSharedPreferences(String name, int mode) {
      return prefs;
    }
  }

  static final class MemoryPrefs implements SharedPreferences {
    final Map<String, String> values = new TreeMap<>();

    @Override
    public String getString(String key, String defValue) {
      return values.getOrDefault(key, defValue);
    }

    @Override
    public Editor edit() {
      Map<String, String> next = new TreeMap<>(values);
      return new Editor() {
        @Override
        public Editor putString(String key, String value) {
          next.put(key, value);
          return this;
        }

        @Override
        public Editor remove(String key) {
          next.remove(key);
          return this;
        }

        @Override
        public boolean commit() {
          values.clear();
          values.putAll(next);
          return true;
        }

        @Override
        public void apply() {
          commit();
        }
      };
    }
  }

  public static final class FakeAndroidKeyStore extends Provider {
    public FakeAndroidKeyStore() {
      super("AndroidKeyStore", "1", "In-memory stand-in for the test");
      put("KeyStore.AndroidKeyStore", FakeKeyStore.class.getName());
    }
  }

  public static final class FakeKeyStore extends KeyStoreSpi {
    static final Map<String, SecretKey> KEYS = new TreeMap<>();

    @Override
    public Key engineGetKey(String alias, char[] password) {
      return KEYS.computeIfAbsent(
          alias,
          (a) -> {
            byte[] bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
            return new SecretKeySpec(bytes, "AES");
          });
    }

    @Override
    public void engineDeleteEntry(String alias) {
      KEYS.remove(alias);
    }

    @Override
    public boolean engineContainsAlias(String alias) {
      return KEYS.containsKey(alias);
    }

    @Override
    public boolean engineIsKeyEntry(String alias) {
      return KEYS.containsKey(alias);
    }

    @Override
    public Enumeration<String> engineAliases() {
      return Collections.enumeration(KEYS.keySet());
    }

    @Override
    public int engineSize() {
      return KEYS.size();
    }

    @Override
    public void engineLoad(InputStream stream, char[] password) {}

    @Override
    public Certificate[] engineGetCertificateChain(String alias) {
      return null;
    }

    @Override
    public Certificate engineGetCertificate(String alias) {
      return null;
    }

    @Override
    public Date engineGetCreationDate(String alias) {
      return null;
    }

    @Override
    public void engineSetKeyEntry(String alias, Key key, char[] password, Certificate[] chain) {
      throw new UnsupportedOperationException();
    }

    @Override
    public void engineSetKeyEntry(String alias, byte[] key, Certificate[] chain) {
      throw new UnsupportedOperationException();
    }

    @Override
    public void engineSetCertificateEntry(String alias, Certificate cert) {
      throw new UnsupportedOperationException();
    }

    @Override
    public boolean engineIsCertificateEntry(String alias) {
      return false;
    }

    @Override
    public String engineGetCertificateAlias(Certificate cert) {
      return null;
    }

    @Override
    public void engineStore(OutputStream stream, char[] password) {
      throw new UnsupportedOperationException();
    }
  }
}
