import type { CostAccess } from "@hum/session";

/**
 * Whether a site's labour cost is open, as this tab hears it. An Admin can
 * close it while someone's role stays as it was, so only an answer that
 * says so tells the tab.
 */
export interface LabourHeard {
  siteId: string;
  open: boolean;
  /** When Hum was asked, on this tab's own count (`labourTick`). */
  asked: number;
}

let ticks = 0;
/** Puts this tab's questions and answers in order, which a clock can't. */
export const labourTick = () => ++ticks;

const listeners = new Set<(heard: LabourHeard) => void>();
export function onLabourHeard(listener: (heard: LabourHeard) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called before a read of the site's setting; what it returns, with the answer. */
export function askLabourOpen(siteId: string) {
  const asked = labourTick();
  return (open: boolean) => {
    for (const listener of listeners) listener({ siteId, open, asked });
  };
}

interface LabourWatch {
  siteId: string;
  /** Takes what Hum gives the reader of Cost there, and when it was asked. */
  hear: (access: CostAccess, asked: number) => void;
}
let watch: LabourWatch | null = null;

/** The site whose Cost page is on screen, for the session check to ask about. Returns what ends it. */
export function watchLabour(next: LabourWatch) {
  watch = next;
  return () => {
    if (watch === next) watch = null;
  };
}

/** Called before the session check; `hear` takes its answer, for the page that was on screen then. */
export function askLabourWatched() {
  if (!watch) return null;
  const { siteId, hear } = watch;
  const asked = labourTick();
  return { siteId, hear: (access: CostAccess) => hear(access, asked) };
}
