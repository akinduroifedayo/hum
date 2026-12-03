import { Platform } from "react-native";
import { resolveApiBaseUrl } from "../config";

/**
 * Hum Cloud, the server a new phone talks to unless the person changes it.
 * No Hum Cloud address exists yet, so it is the development server; the real
 * address replaces this line.
 */
export const humCloudUrl = resolveApiBaseUrl(
  Platform.OS,
  process.env.EXPO_PUBLIC_API_URL,
);
