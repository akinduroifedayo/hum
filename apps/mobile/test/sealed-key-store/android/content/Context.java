package android.content;

/** The part of Android's Context SealedKeyStore uses, for the desktop test. */
public abstract class Context {
  public static final int MODE_PRIVATE = 0;

  public abstract SharedPreferences getSharedPreferences(String name, int mode);
}
