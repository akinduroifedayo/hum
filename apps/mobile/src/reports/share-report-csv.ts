import { t } from "@hum/i18n/mobile";
import { Directory, File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { Platform } from "react-native";
import { inSystemWindow } from "../shell/system-window.ts";

const shareWindowMs = 24 * 60 * 60 * 1000;

export async function shareReportCsv(
  csv: string,
  name: string,
  current: () => boolean,
): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error("File sharing unavailable");
  if (!current()) return;

  const root = new Directory(Paths.cache, "report-exports");
  root.create({ idempotent: true });
  const now = Date.now();
  for (const previous of root.list()) {
    const createdAt = Number(previous.name.split("-")[0]);
    if (createdAt > 0 && now - createdAt > shareWindowMs) previous.delete();
  }

  const directory = new Directory(
    root,
    `${now}-${Math.random().toString(36).slice(2)}`,
  );
  directory.create();
  let shared = false;
  try {
    const file = new File(directory, name);
    await file.write(csv);
    if (!current()) return;
    await inSystemWindow(() =>
      shareAsync(file.uri, {
        mimeType: "text/csv",
        UTI: "public.comma-separated-values-text",
        dialogTitle: t("mobile.reportsOverview.export.dialog"),
      }),
    );
    shared = true;
  } finally {
    // Android may open the receiving app after the chooser resolves.
    if (!shared || Platform.OS === "ios") directory.delete();
  }
}
