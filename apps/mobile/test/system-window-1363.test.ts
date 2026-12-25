import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { describe, it } from "node:test";

// #1363: the iPhone's photo library, file picker, share sheet, print dialog
// and menus are windows Hum doesn't draw. A notification pressed with one up
// left a blank window until the app was restarted.

const phone = { OS: "ios" };
Object.assign(globalThis, { __phone: phone });
const fake = `
  export const Platform = globalThis.__phone;
  export const ActionSheetIOS = {};`;
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (specifier === "react-native")
        return { shortCircuit: true, url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(fake)}`)} };
      return next(specifier, context);
    }`)}`,
);
const { inSystemWindow, systemWindows } = await import(
  "../src/shell/system-window.ts"
);

describe("a window of the phone's own", () => {
  it("is up on an iPhone until it closes, whether or not that went well", async () => {
    phone.OS = "ios";
    const picked = inSystemWindow(async () => {
      assert.equal(systemWindows.size, 1);
      return "a photo";
    });
    assert.equal(await picked, "a photo");
    assert.equal(systemWindows.size, 0);
    await assert.rejects(
      inSystemWindow(async () => {
        throw new Error("no permission");
      }),
      /no permission/,
    );
    assert.equal(systemWindows.size, 0);
  });

  it("isn't counted on Android, which opens a record over it", async () => {
    phone.OS = "android";
    await inSystemWindow(async () => assert.equal(systemWindows.size, 0));
  });

  it("is never opened without saying so", () => {
    const src = new URL("../src/", import.meta.url);
    const opens =
      /(?:launchImageLibraryAsync|launchCameraAsync|getDocumentAsync|shareAsync|printAsync|Share\.share|ActionSheetIOS\.\w+)\(/g;
    let found = 0;
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" }))
      if (/\.tsx?$/.test(file)) {
        const code = readFileSync(new URL(file, src), "utf8");
        for (const { 0: call, index } of code.matchAll(opens)) {
          found++;
          if (file !== "shell/system-window.ts")
            assert.match(
              code.slice(0, index),
              /inSystemWindow\(\(\) =>\s*(?:\w+\.)?$/,
              `${file} calls ${call}) by itself`,
            );
        }
      }
    assert.ok(found >= 10, `${found} found`);
  });
});
