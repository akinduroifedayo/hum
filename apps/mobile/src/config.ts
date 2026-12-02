export function resolveApiBaseUrl(
  platform: string,
  envUrl: string | undefined,
): string {
  if (envUrl) return envUrl.replace(/\/+$/, "");
  // The Android emulator reaches the host machine at 10.0.2.2, not 127.0.0.1.
  return platform === "android"
    ? "http://10.0.2.2:4000"
    : "http://127.0.0.1:4000";
}
