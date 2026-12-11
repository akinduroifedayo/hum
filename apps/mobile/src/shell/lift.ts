import { type NativePlatform, nativeLift, type Scheme } from "@hum/tokens";

/**
 * The one lifted card on a screen (DESIGN.md "Pass 2 look › Lift"), laid over
 * a group's own style. The lift's ring replaces the group's hairline border.
 */
export function liftStyle(platform: NativePlatform, scheme: Scheme) {
  return { ...nativeLift(platform, scheme), borderWidth: 0 };
}
