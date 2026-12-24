import { createContext } from "react";

/**
 * A text scale to use instead of the system one. Web previews set it because
 * react-native-web ignores the system font size; on phones it stays null so
 * text is not scaled twice.
 */
export const TextScaleOverride = createContext<number | null>(null);

/**
 * The most the text inside grows, on top of each text's own cap. A pinned bar
 * sets it, so its buttons leave the page in view at the largest text sizes.
 */
export const TextScaleCap = createContext<number | undefined>(undefined);
