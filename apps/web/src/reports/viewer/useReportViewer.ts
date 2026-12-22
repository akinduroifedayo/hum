import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import type { DeliverySession } from "../delivery/delivery-session.ts";
import {
  createReportViewer,
  type ReportViewer,
  type ViewerState,
} from "./report-viewer.ts";

export interface ReportViewerControl {
  viewer: ReportViewer;
  state: ViewerState;
}

/** Checks what is open again once a file is refused because access ended. */
export function useRecheckOnLoss(
  files: DeliverySession,
  viewer: { recheck: () => Promise<void> },
) {
  useEffect(() => {
    let was = files.current().kind;
    return files.subscribe(() => {
      const { kind } = files.current();
      if (kind === "gone" && was !== "gone") void viewer.recheck();
      was = kind;
    });
  }, [files, viewer]);
}

/** Reads what is open again, before anything paints, once the person's access changes. */
export function useReauthorize(
  access: string,
  viewer: { reauthorize: () => Promise<void> },
) {
  const was = useRef(access);
  useLayoutEffect(() => {
    if (was.current === access) return;
    was.current = access;
    void viewer.reauthorize();
  }, [access, viewer]);
}

/** The report a person has open at a site. Mount it above the report pages. */
export function useReportViewer({
  site,
  access,
  files,
  announce,
  onSignedOut,
}: {
  site: string;
  /** The person, site and roles its answers are for (`siteVisitKey`). */
  access: string;
  /** A file refused because access ended closes the report it came from. */
  files: DeliverySession;
  announce: (report: string) => void;
  onSignedOut: () => void;
}): ReportViewerControl {
  const latest = useRef({ announce, onSignedOut });
  latest.current = { announce, onSignedOut };
  const viewer = useMemo(
    () =>
      createReportViewer({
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
