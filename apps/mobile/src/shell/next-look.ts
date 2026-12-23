/** Which look a screen draws. */
export type Look = "today" | "next";

/** Only "1" turns the new look on (DESIGN.md "New look, behind the switch"). */
export const nextLookFrom = (setting: string | undefined): boolean =>
  setting === "1";

// Expo swaps this in at build time, and only when it is spelled out in full.
export const nextLookOn = nextLookFrom(process.env.EXPO_PUBLIC_HUM_NEXT_LOOK);
