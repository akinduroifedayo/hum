package android.content;

/** The part of Android's SharedPreferences SealedKeyStore uses, for the desktop test. */
public interface SharedPreferences {
  String getString(String key, String defValue);

  Editor edit();

  interface Editor {
    Editor putString(String key, String value);

    Editor remove(String key);

    boolean commit();

    void apply();
  }
}
