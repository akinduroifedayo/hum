import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import type { DeliverySession } from "../delivery/delivery-session.ts";
import {
  createRunViewer,
  type RunViewer,
  type RunViewerState,
} from "./run-viewer.ts";
import { useReauthorize, useRecheckOnLoss } from "./useReportViewer.ts";

export interface RunViewerControl {
  viewer: RunViewer;
  state: RunViewerState;
}

/** The run a person opened from its notification. Mount it above the report pages. */
export function useRunViewer({
  site,
  access,
  files,
  announce,
  onSignedOut,
}: {
  site: string;
  /** The person, site and roles its answers are for (`siteVisitKey`). */
  access: string;
  files: DeliverySession;
  announce: (report: string) => void;
  onSignedOut: () => void;
}): RunViewerControl {
  const latest = useRef({ announce, onSignedOut });
  latest.current = { announce, onSignedOut };
  const viewer = useMemo(
    () =>
      createRunViewer({
        site,
        api: createReportBuilderApi(),
        onSignedOut: () => latest.current.onSignedOut(),
        announce: (report) => latest.current.announce(report),
      }),
    [site],
  );
  useEffect(() => () => viewer.close(), [viewer]);
  useRecheckOnLoss(files, viewer);
  useReauthorize(access, viewer);
  const state = useSyncExternalStore(
    viewer.subscribe,
    viewer.current,
    viewer.current,
  );
  return { viewer, state };
}
