const {
  AndroidConfig,
  withAndroidStyles,
  withMainActivity,
} = require("expo/config-plugins");

const afterCreate = "super.onCreate(null)";
const activity = "class MainActivity : ReactActivity() {";

const navigationTheme = `
  @Suppress("DEPRECATION")
  private fun applyHumNavigationTheme(configuration: android.content.res.Configuration) {
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return
    val daylight = (configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) !=
      android.content.res.Configuration.UI_MODE_NIGHT_YES
    window.navigationBarColor = android.graphics.Color.TRANSPARENT
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }
    androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
      .isAppearanceLightNavigationBars = daylight
  }

  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    applyHumNavigationTheme(newConfig)
  }
`;

function applyNavigationTheme(source) {
  if (source.includes("private fun applyHumNavigationTheme")) return source;
  if (
    source.split(activity).length !== 2 ||
    source.split(afterCreate).length !== 2
  ) {
    throw new Error(
      "android-navigation-theme: expected Expo's Kotlin MainActivity template",
    );
  }
  return source
    .replace(activity, `${activity}\n${navigationTheme}`)
    .replace(
      afterCreate,
      `${afterCreate}\n    applyHumNavigationTheme(resources.configuration)`,
    );
}

module.exports = function withAndroidNavigationTheme(config) {
  config = withAndroidStyles(config, (mod) => {
    mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: "android:enforceNavigationBarContrast",
      value: "false",
    });
    return mod;
  });
  return withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt") {
      throw new Error("android-navigation-theme: expected Kotlin MainActivity");
    }
    mod.modResults.contents = applyNavigationTheme(mod.modResults.contents);
    return mod;
  });
};
