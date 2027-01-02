/**
 * Whether a site's labour cost is open, as this tab hears it. An Admin can
 * close it while someone's role stays as it was, so an answer that says it is
 * the only way a tab finds out.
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
