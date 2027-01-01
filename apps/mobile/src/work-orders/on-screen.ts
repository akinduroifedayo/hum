import { FRAMES_TO_SHOW } from "@hum/session";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

/**
 * Calls `run` once what is drawn now should be on screen; the answer calls it
 * off. By JavaScript's next frame React Native has handed the drawing to the UI
 * thread, so the rest are counted there, after it was mounted, however long
 * that took.
 *
 * This doesn't prove that it was shown. iOS puts frames on the screen from a
 * process of its own, and ours goes on counting if that one stops.
 */
export function whenShown(run: () => void) {
  let off = false;
  const shown = () => {
    if (!off) run();
  };
  requestAnimationFrame(() => {
    if (off) return;
    scheduleOnUI((frames: number) => {
      "worklet";
      let begun = 0;
      const started = () => {
        if (++begun >= frames) scheduleOnRN(shown);
        else requestAnimationFrame(started);
      };
      requestAnimationFrame(started);
    }, FRAMES_TO_SHOW - 1);
  });
  return () => {
    off = true;
  };
}
