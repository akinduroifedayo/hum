import {
  type CostPageAnswer,
  type CostPlace,
  costPageQuery,
  parseCostPageAnswer,
} from "@hum/session/cost-page";
import { type RefObject, useCallback, useRef, useState } from "react";
import { createCaller, type Fetch, humFetch } from "../../api-call.ts";
import { parseReportError } from "../../pm-compliance-api.ts";
import { usePmRead } from "../../pms/usePms.ts";
import type { RecordPlace } from "../record-place.ts";
import {
  type CostChosen,
  costChosen,
  costReportAddress,
  heldAt,
  placeAt,
} from "./cost-place.ts";

export function createCostReportApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  return {
    read: (site: string, asked: string) =>
      call(
        // i18n-ignore: an API path
        `/api/sites/${encodeURIComponent(site)}/cost-report?${asked}`,
        { method: "GET" },
        parseCostPageAnswer,
      ),
  };
}

const api = createCostReportApi();

/** The figures on screen, and whose and where they are. */
export interface CostShown {
  /** The site and the reader's access they were read with. */
  scope: string;
  asked: string;
  value: CostPageAnswer;
  at: string;
}

/**
 * What to draw: this answer, or the last one for the same reader and site
 * while another is on its way, so new dates replace every figure at once.
 * Never another access's, and never after Hum refused.
 */
export function costShown(
  saved: { value: CostPageAnswer; at: string } | undefined,
  last: CostShown | null,
  { scope, asked }: { scope: string; asked: string },
  failed: string | null,
): CostShown | null {
  if (saved) return { scope, asked, ...saved };
  return last?.scope === scope && failed === null ? last : null;
}

/** The row a record opened from, at one site. */
const rowAt = (
  held: Parameters<typeof heldAt<RefObject<RecordPlace | null>>>[0],
  siteId: string,
) =>
  heldAt<RefObject<RecordPlace | null>>(held, siteId, () => ({
    current: null,
  }));

const REFUSED = ["role_refused", "not_found"];

/**
 * The Cost page's choices and figures. It lives in the shell, so they survive
 * a trip to a record and back.
 */
export function useCostReport({
  may,
  siteId,
  accessKey,
  active,
  online,
  opening,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  accessKey: string;
  active: boolean;
  online: boolean;
  /** What the address named when the page loaded. */
  opening: CostChosen | null;
  onSignedOut: () => void;
}) {
  // The shell stays when the site changes, so the choices say whose they are.
  const [chosen, setChosen] = useState<CostChosen | null>(opening);
  const place = placeAt(chosen, siteId);
  const asked = costPageQuery(place);
  const scope = `${siteId}|${accessKey}`;
  const load = useCallback(() => api.read(siteId, asked), [siteId, asked]);
  const read = usePmRead(
    `${scope}|${asked}`,
    may && active,
    online,
    load,
    onSignedOut,
  );
  const last = useRef<CostShown | null>(null);
  const shown = may
    ? costShown(read.saved, last.current, { scope, asked }, read.failed)
    : null;
  last.current = shown;
  const held = useRef<ReturnType<typeof rowAt> | null>(null);
  held.current = rowAt(held.current, siteId);
  const back = held.current.value;
  const width = useRef(0);
  const choose = useCallback(
    (next: Partial<CostPlace>) =>
      setChosen((was) => costChosen(was, siteId, next)),
    [siteId],
  );
  return {
    place,
    choose,
    /** Puts back what an address names, at the site it names. */
    arrive: setChosen,
    address: costReportAddress(siteId, place),
    shown,
    /** The figures are for dates no longer chosen. */
    waiting: shown !== null && shown.asked !== asked,
    may: may && !(read.failed !== null && REFUSED.includes(read.failed)),
    failed: read.failed,
    loading: read.busy,
    online,
    retry: read.reload,
    /** The row a record opened from, for the way back. */
    back,
    /**
     * How wide the card last was. A page drawn again starts in that layout, so
     * the row it returns to is still there once it has measured itself.
     */
    width,
  };
}

export type CostReportRead = ReturnType<typeof useCostReport>;
