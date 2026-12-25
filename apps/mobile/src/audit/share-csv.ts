import { t } from "@hum/i18n/mobile";
import { Directory, File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { Platform } from "react-native";
import { inSystemWindow } from "../shell/system-window.ts";

const shareWindowMs = 24 * 60 * 60 * 1000;

export async function shareAuditCsv(csv: string): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error("File sharing unavailable");

  const root = new Directory(Paths.cache, "audit-exports");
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
  const file = new File(directory, "hum-audit.csv");
  try {
    await file.write(csv);
    await inSystemWindow(() =>
      shareAsync(file.uri, {
        mimeType: "text/csv",
        UTI: "public.comma-separated-values-text",
        dialogTitle: t("mobile.audit.share-csv.shareAuditCsv.dialogTitle"),
      }),
    );
  } catch (error) {
    directory.delete();
    throw error;
  }
  // Android can open the receiving app after the chooser returns.
  if (Platform.OS === "ios") directory.delete();
}
