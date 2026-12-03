import { createContext } from "react";

/**
 * A text scale to use instead of the system one. Web previews set it because
 * react-native-web ignores the system font size; on phones it stays null so
 * text is not scaled twice.
 */
export const TextScaleOverride = createContext<number | null>(null);
