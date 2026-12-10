import type { ComponentType } from "react";
import type { WeekOptionsMenuProps } from "./WeekParts";

/**
 * The week options menu on its trigger. iOS draws a native pull-down
 * (`week-options.ios.tsx`); elsewhere this is null and More opens
 * `WeekOptionsSheet` (DESIGN.md: "iOS pull-down, Android overflow").
 */
export const WeekOptionsMenu: ComponentType<WeekOptionsMenuProps> | null = null;
