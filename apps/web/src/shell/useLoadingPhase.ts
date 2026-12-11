import { useEffect, useState } from "react";
import {
  LONG_WAIT_MS,
  type LoadingPhase,
  loadingPhase,
} from "../loading-phase-model.ts";
import { SKELETON_DELAY_MS } from "../notifications-model.ts";

/** The first-load phase, counted from when the loading view mounts. */
export function useLoadingPhase(): LoadingPhase {
  const [phase, setPhase] = useState<LoadingPhase>("frame");
  useEffect(() => {
    const skeleton = setTimeout(
      () => setPhase(loadingPhase(SKELETON_DELAY_MS)),
      SKELETON_DELAY_MS,
    );
    const longWait = setTimeout(
      () => setPhase(loadingPhase(LONG_WAIT_MS)),
      LONG_WAIT_MS,
    );
    return () => {
      clearTimeout(skeleton);
      clearTimeout(longWait);
    };
  }, []);
  return phase;
}
