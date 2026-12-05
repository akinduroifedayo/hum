// React Native 0.88 registers its predictive Back callback only when both
// Android and the app's target SDK are 36 or later. With predictive Back
// enabled, Android 13 to 15 need the equivalent callback to reach BackHandler.
const { withMainActivity } = require("expo/config-plugins");

const MARKER = "humBackCompat";

const field = `
  private val ${MARKER} = object : androidx.activity.OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      isEnabled = false
      onBackPressed()
      isEnabled = true
    }
  }

  // JavaScript asks for the default Back after the callback returned, so it
  // runs with the callback off and reaches the system, not this callback.
  override fun invokeDefaultOnBackPressed() {
    ${MARKER}.isEnabled = false
    expoDefaultOnBackPressed()
    ${MARKER}.isEnabled = true
  }

`;

const register = `
    if (android.os.Build.VERSION.SDK_INT in 33..35) {
      onBackPressedDispatcher.addCallback(this, ${MARKER})
    }`;

const anchors = {
  classOpen: "class MainActivity : ReactActivity() {\n",
  superOnCreate: "super.onCreate(null)",
  invokeDefault: "override fun invokeDefaultOnBackPressed() {",
};

/** Patches Expo's Kotlin MainActivity; running it twice changes nothing. */
function applyBackCompat(source) {
  if (source.includes(MARKER)) return source;
  for (const [name, anchor] of Object.entries(anchors)) {
    if (source.split(anchor).length !== 2) {
      throw new Error(
        `android-back-compat: MainActivity.kt has no single "${anchor.trim()}" (${name}); update the plugin for this Expo template.`,
      );
    }
  }
  return source
    .replace(anchors.invokeDefault, "private fun expoDefaultOnBackPressed() {")
    .replace(anchors.classOpen, `${anchors.classOpen}${field}`)
    .replace(anchors.superOnCreate, `${anchors.superOnCreate}${register}`);
}

function withAndroidBackCompat(config) {
  return withMainActivity(config, (c) => {
    if (c.modResults.language !== "kt") {
      throw new Error(
        "android-back-compat: expected a Kotlin MainActivity from the Expo template.",
      );
    }
    c.modResults.contents = applyBackCompat(c.modResults.contents);
    return c;
  });
}

module.exports = withAndroidBackCompat;
module.exports.applyBackCompat = applyBackCompat;
