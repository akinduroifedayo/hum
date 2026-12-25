import { t } from "@hum/i18n/mobile";
import type { LabelFonts } from "@hum/labels/pdf";
import { Asset } from "expo-asset";
import { Directory, File, Paths } from "expo-file-system";
import { printAsync } from "expo-print";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { Platform } from "react-native";
import { inSystemWindow } from "../shell/system-window.ts";
import type { PhoneHandoff } from "./print.ts";

const FONT_FILES = {
  semibold: require("@hum/labels/fonts/Geist-SemiBold.ttf"),
  bold: require("@hum/labels/fonts/Geist-Bold.ttf"),
  mono: require("@hum/labels/fonts/JetBrainsMono-Bold.ttf"),
};

let fonts: Promise<LabelFonts> | null = null;

/** The label fonts bundled with the app, read once. */
export function phoneLabelFonts(): Promise<LabelFonts> {
  fonts ??= (async () => {
    const read = async (module: number) => {
      const [asset] = await Asset.loadAsync(module);
      if (!asset) throw new Error("label font missing");
      return new File(asset.localUri ?? asset.uri).bytes();
    };
    const [semibold, bold, mono] = await Promise.all([
      read(FONT_FILES.semibold),
      read(FONT_FILES.bold),
      read(FONT_FILES.mono),
    ]);
    return { semibold, bold, mono };
  })().catch((error) => {
    fonts = null;
    throw error;
  });
  return fonts;
}

/**
 * Writes the PDF to the cache and returns what hands it to the system print
 * dialog or the share sheet, so the print is recorded only once there is a
 * PDF to hand off. Resolving says only that the sheet closed, never that a
 * label printed.
 */
export async function preparePdf(
  pdf: Uint8Array,
  handoff: PhoneHandoff,
): Promise<() => Promise<void>> {
  if (handoff === "share" && !(await isAvailableAsync()))
    throw new Error("File sharing unavailable");
  const directory = new Directory(Paths.cache, `labels-${Date.now()}`);
  directory.create({ idempotent: true });
  const file = new File(directory, "hum-labels.pdf");
  try {
    await file.write(pdf);
  } catch (error) {
    directory.delete();
    throw error;
  }
  return async () => {
    try {
      if (handoff === "print")
        await inSystemWindow(() => printAsync({ uri: file.uri }));
      else
        await inSystemWindow(() =>
          shareAsync(file.uri, {
            mimeType: "application/pdf",
            UTI: "com.adobe.pdf",
            dialogTitle: t("mobile.labels.handoff.preparePdf.dialogTitle"),
          }),
        );
    } finally {
      // Android's spooler and receiving apps can read the file after the sheet returns.
      if (Platform.OS === "ios") directory.delete();
    }
  };
}
