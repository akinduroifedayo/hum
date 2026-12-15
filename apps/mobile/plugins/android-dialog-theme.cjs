// Themes Android's system dialogs (React Native's Alert is AppCompat's
// AlertDialog) to read like DESIGN.md's Material 3 dialog: 28dp corners,
// sentence-case buttons in cobalt, token surface and text. AppCompat
// resources only, so no new native dependency. It changes native resources,
// so judge it on a fresh development or Release build (design lead, #64 native QA).
const {
  AndroidConfig,
  withAndroidColors,
  withAndroidColorsNight,
  withAndroidStyles,
  withDangerousMod,
  withMainActivity,
} = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const { humTheme } = require("@hum/tokens");

/** Resource colour name → its `humTheme` colour in each scheme. */
const dialogColorKeys = {
  humDialogAccent: { light: "focus", dark: "focus" },
  humDialogSurface: { light: "surface", dark: "surfaceElevated" },
  humDialogText: { light: "textPrimary", dark: "textPrimary" },
  humDialogTextSecondary: { light: "textSecondary", dark: "textSecondary" },
};

const dialogColors = Object.fromEntries(
  Object.entries(dialogColorKeys).map(([name, keys]) => [
    name,
    { light: humTheme.light[keys.light], dark: humTheme.dark[keys.dark] },
  ]),
);

const DIALOG_THEME = "Theme.Hum.Dialog.Alert";
const DIALOG_BUTTON = "Widget.Hum.Dialog.Button";
const BACKGROUND = "hum_dialog_background";

const styleGroups = [
  {
    name: DIALOG_THEME,
    parent: "Theme.AppCompat.DayNight.Dialog.Alert",
    items: {
      colorAccent: "@color/humDialogAccent",
      "android:windowBackground": `@drawable/${BACKGROUND}`,
      "android:textColorPrimary": "@color/humDialogText",
      "android:textColorSecondary": "@color/humDialogTextSecondary",
      buttonBarPositiveButtonStyle: `@style/${DIALOG_BUTTON}`,
      buttonBarNegativeButtonStyle: `@style/${DIALOG_BUTTON}`,
      buttonBarNeutralButtonStyle: `@style/${DIALOG_BUTTON}`,
    },
  },
  {
    name: DIALOG_BUTTON,
    parent: "Widget.AppCompat.Button.ButtonBar.AlertDialog",
    items: {
      "android:textAllCaps": "false",
      "android:textColor": "@color/humDialogAccent",
    },
  },
];

const appThemeItems = {
  alertDialogTheme: `@style/${DIALOG_THEME}`,
  "android:alertDialogTheme": `@style/${DIALOG_THEME}`,
};

const backgroundXml = `<?xml version="1.0" encoding="utf-8"?>
<inset xmlns:android="http://schemas.android.com/apk/res/android"
    android:insetLeft="24dp" android:insetRight="24dp"
    android:insetTop="24dp" android:insetBottom="24dp">
  <shape android:shape="rectangle">
    <corners android:radius="28dp" />
    <solid android:color="@color/humDialogSurface" />
  </shape>
</inset>
`;

/** Adds the dialog styles and points AppTheme at them; running it twice changes nothing. */
function applyDialogStyles(xml) {
  let out = xml;
  for (const [name, value] of Object.entries(appThemeItems)) {
    out = AndroidConfig.Styles.assignStylesValue(out, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name,
      value,
    });
  }
  for (const group of styleGroups) {
    for (const [name, value] of Object.entries(group.items)) {
      out = AndroidConfig.Styles.assignStylesValue(out, {
        add: true,
        parent: { name: group.name, parent: group.parent },
        name,
        value,
      });
    }
  }
  return out;
}

function applyDialogColors(xml, scheme) {
  let out = xml;
  for (const [name, value] of Object.entries(dialogColors)) {
    out = AndroidConfig.Colors.assignColorValue(out, {
      name,
      value: value[scheme],
    });
  }
  return out;
}

const activityOpen = "class MainActivity : ReactActivity() {";
const create = "super.onCreate(null)";
const update = "applyHumSystemAppearance";

function applySystemAppearance(source) {
  if (source.includes(`fun ${update}(`)) return source;
  for (const anchor of [activityOpen, create]) {
    if (source.split(anchor).length !== 2) {
      throw new Error(
        `android-dialog-theme: MainActivity.kt has no single "${anchor}".`,
      );
    }
  }
  return source
    .replace(
      activityOpen,
      `${activityOpen}
  override fun onConfigurationChanged(config: android.content.res.Configuration) {
    super.onConfigurationChanged(config)
    ${update}()
  }

  private fun ${update}() {
    // Expo handles uiMode in place. Resolve the native alert theme again for
    // the current resources instead of retaining the palette from launch.
    androidx.core.content.res.ResourcesCompat.ThemeCompat.rebase(theme)
    val alert = supportFragmentManager.fragments
      .filterIsInstance<com.facebook.react.modules.dialog.AlertFragment>()
      .lastOrNull { !it.isRemoving }
    if (alert != null) applyHumAlertColors(alert)

    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
      val dark = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK ==
        android.content.res.Configuration.UI_MODE_NIGHT_YES
      window.isNavigationBarContrastEnforced = false
      androidx.core.view.WindowInsetsControllerCompat(window, window.decorView)
        .isAppearanceLightNavigationBars = !dark
    }
  }

  private fun applyHumAlertColors(fragment: com.facebook.react.modules.dialog.AlertFragment) {
    val dialog = fragment.dialog as? androidx.appcompat.app.AlertDialog ?: return
    val dialogWindow = dialog.window ?: return

    // Recolor the existing views so the pending choice, focus and listeners survive.
    dialogWindow.setBackgroundDrawable(getDrawable(R.drawable.${BACKGROUND}))
    dialog.findViewById<android.widget.TextView>(com.facebook.react.R.id.alert_title)
      ?.setTextColor(getColor(R.color.humDialogText))
    dialog.findViewById<android.widget.TextView>(android.R.id.message)
      ?.setTextColor(getColor(R.color.humDialogTextSecondary))

    val accent = getColor(R.color.humDialogAccent)
    for (button in listOf(
      android.content.DialogInterface.BUTTON_POSITIVE,
      android.content.DialogInterface.BUTTON_NEGATIVE,
      android.content.DialogInterface.BUTTON_NEUTRAL
    )) {
      dialog.getButton(button)?.setTextColor(accent)
    }
  }
`,
    )
    .replace(
      create,
      `${create}
    ${update}()
    supportFragmentManager.registerFragmentLifecycleCallbacks(
      object : androidx.fragment.app.FragmentManager.FragmentLifecycleCallbacks() {
        override fun onFragmentStarted(
          fm: androidx.fragment.app.FragmentManager,
          fragment: androidx.fragment.app.Fragment
        ) {
          if (fragment is com.facebook.react.modules.dialog.AlertFragment) {
            applyHumAlertColors(fragment)
          }
        }
      },
      false
    )`,
    );
}

function withAndroidDialogTheme(config) {
  config = withMainActivity(config, (c) => {
    if (c.modResults.language !== "kt") {
      throw new Error("android-dialog-theme: expected Expo's Kotlin activity.");
    }
    c.modResults.contents = applySystemAppearance(c.modResults.contents);
    return c;
  });
  config = withAndroidStyles(config, (c) => {
    c.modResults = applyDialogStyles(c.modResults);
    return c;
  });
  config = withAndroidColors(config, (c) => {
    c.modResults = applyDialogColors(c.modResults, "light");
    return c;
  });
  config = withAndroidColorsNight(config, (c) => {
    c.modResults = applyDialogColors(c.modResults, "dark");
    return c;
  });
  return withDangerousMod(config, [
    "android",
    (c) => {
      const dir = path.join(
        c.modRequest.platformProjectRoot,
        "app/src/main/res/drawable",
      );
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${BACKGROUND}.xml`), backgroundXml);
      return c;
    },
  ]);
}

module.exports = withAndroidDialogTheme;
module.exports.dialogColors = dialogColors;
module.exports.applyDialogStyles = applyDialogStyles;
module.exports.applySystemAppearance = applySystemAppearance;
module.exports.applyDialogColors = applyDialogColors;
