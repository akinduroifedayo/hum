import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";

type Xml = { resources: Record<string, unknown> };
type Plugin = {
  dialogColors: Record<string, { light: string; dark: string }>;
  applyDialogStyles(xml: Xml): Xml;
  applySystemAppearance(activity: string): string;
  applyDialogColors(xml: Xml, scheme: "light" | "dark"): Xml;
};

const plugin = createRequire(import.meta.url)(
  "../plugins/android-dialog-theme.cjs",
) as Plugin;

const stylesXml = (): Xml => ({
  resources: {
    style: [
      {
        $: { name: "AppTheme", parent: "Theme.AppCompat.DayNight.NoActionBar" },
        item: [],
      },
    ],
  },
});

type Style = {
  $: { name: string; parent: string };
  item: { $: { name: string }; _: string }[];
};
const styles = (xml: Xml) => xml.resources.style as Style[];
const item = (xml: Xml, style: string, name: string) =>
  styles(xml)
    .find((s) => s.$.name === style)
    ?.item.find((i) => i.$.name === name)?._;

describe("Android dialog theme (49-34, standalone builds)", () => {
  it("reads its colours from the tokens, light and dark", () => {
    for (const scheme of ["light", "dark"] as const) {
      const theme = humTheme[scheme];
      const { dialogColors: c } = plugin;
      assert.equal(c.humDialogAccent?.[scheme], theme.focus);
      assert.equal(
        c.humDialogSurface?.[scheme],
        scheme === "light" ? theme.surface : theme.surfaceElevated,
      );
      assert.equal(c.humDialogText?.[scheme], theme.textPrimary);
      assert.equal(c.humDialogTextSecondary?.[scheme], theme.textSecondary);
    }
  });

  it("points the app's alert dialogs at cobalt, sentence-case buttons", () => {
    const xml = plugin.applyDialogStyles(stylesXml());
    assert.equal(
      item(xml, "AppTheme", "alertDialogTheme"),
      "@style/Theme.Hum.Dialog.Alert",
    );
    assert.equal(
      item(xml, "Theme.Hum.Dialog.Alert", "android:windowBackground"),
      "@drawable/hum_dialog_background",
    );
    assert.equal(
      item(xml, "Widget.Hum.Dialog.Button", "android:textAllCaps"),
      "false",
    );
    assert.equal(
      item(xml, "Widget.Hum.Dialog.Button", "android:textColor"),
      "@color/humDialogAccent",
    );
  });

  it("refreshes the window theme on launch and in-place configuration changes", () => {
    const source = `class MainActivity : ReactActivity() {
      override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(null)
      }
    }`;
    const activity = plugin.applySystemAppearance(source);
    assert.match(
      activity,
      /super.onCreate\(null\)\s+applyHumSystemAppearance\(\)/,
    );
    assert.match(
      activity,
      /super.onConfigurationChanged\(config\)\s+applyHumSystemAppearance\(\)/,
    );
    assert.match(
      activity,
      /ThemeCompat.rebase\(theme\)[\s\S]+if \(alert != null\) applyHumAlertColors\(alert\)/,
    );
    assert.match(
      activity,
      /onFragmentStarted[\s\S]+if \(fragment is com.facebook.react.modules.dialog.AlertFragment\) \{\s+applyHumAlertColors\(fragment\)/,
    );
    assert.match(
      activity,
      /setBackgroundDrawable\(getDrawable\(R.drawable.hum_dialog_background\)\)/,
    );
    assert.match(activity, /setTextColor\(getColor\(R.color.humDialogText\)\)/);
    assert.match(
      activity,
      /setTextColor\(getColor\(R.color.humDialogTextSecondary\)\)/,
    );
    assert.match(activity, /getColor\(R.color.humDialogAccent\)/);
    assert.match(
      activity,
      /dialog.getButton\(button\)\?\.setTextColor\(accent\)/,
    );
    assert.match(activity, /isAppearanceLightNavigationBars = !dark/);
    assert.equal(plugin.applySystemAppearance(activity), activity);
  });

  it("changes nothing when prebuild runs it twice", () => {
    const once = plugin.applyDialogStyles(stylesXml());
    const twice = plugin.applyDialogStyles(structuredClone(once));
    assert.deepEqual(twice, once);
  });
});
