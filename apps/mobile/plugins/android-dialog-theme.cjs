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

function withAndroidDialogTheme(config) {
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
module.exports.applyDialogColors = applyDialogColors;
