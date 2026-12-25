// React Native 0.88 reads the keyboard only after a layout
// (ReactRootView.checkForKeyboardEvents). Edge to edge, a keyboard can open or
// close with nothing laid out, so keyboardDidShow and keyboardDidHide wait for
// the next touch or letter. This asks for a layout when its height changes.
const { withMainActivity } = require("expo/config-plugins");

const MARKER = "humKeyboardWatch";
const ANCHOR = "super.onCreate(null)";

const watch = `
    // A view of its own, so no other listener for the window's insets is replaced.
    val ${MARKER} = object : android.view.View(this) {
      private var keyboard = 0

      override fun onApplyWindowInsets(insets: android.view.WindowInsets): android.view.WindowInsets {
        val height = androidx.core.view.WindowInsetsCompat.toWindowInsetsCompat(insets, this)
          .getInsets(androidx.core.view.WindowInsetsCompat.Type.ime()).bottom
        if (height != keyboard) {
          keyboard = height
          requestLayout()
        }
        return insets
      }
    }
    (window.decorView as android.view.ViewGroup).addView(${MARKER}, 0, 0)`;

/** Patches Expo's Kotlin MainActivity; running it twice changes nothing. */
function applyKeyboardEvents(source) {
  if (source.includes(MARKER)) return source;
  if (source.split(ANCHOR).length !== 2)
    throw new Error(
      `android-keyboard-events: MainActivity.kt has no single "${ANCHOR}"; update the plugin for this Expo template.`,
    );
  return source.replace(ANCHOR, `${ANCHOR}${watch}`);
}

function withAndroidKeyboardEvents(config) {
  return withMainActivity(config, (c) => {
    c.modResults.contents = applyKeyboardEvents(c.modResults.contents);
    return c;
  });
}

module.exports = withAndroidKeyboardEvents;
module.exports.applyKeyboardEvents = applyKeyboardEvents;
