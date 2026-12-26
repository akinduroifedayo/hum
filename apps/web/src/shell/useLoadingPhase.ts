import { useEffect, useState } from "react";
import { type LoadingPhase, loadingPhase } from "../loading-phase-model.ts";
import { SKELETON_DELAY_MS } from "../notifications-model.ts";

export function useLoadingPhase(): LoadingPhase {
  const [phase, setPhase] = useState<LoadingPhase>("frame");
  useEffect(() => {
    const skeleton = setTimeout(
      () => setPhase(loadingPhase(SKELETON_DELAY_MS)),
      SKELETON_DELAY_MS,
    );
    return () => clearTimeout(skeleton);
  }, []);
  return phase;
}
