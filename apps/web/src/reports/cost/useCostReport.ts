import { COST_ACCESS_HEADER } from "@hum/session";
import {
  type CostPageAnswer,
  type CostPlace,
  costPageQuery,
  parseCostPageAnswer,
} from "@hum/session/cost-page";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createCaller, type Fetch, humFetch } from "../../api-call.ts";
import { labourTick, onLabourHeard, watchLabour } from "../../labour-open.ts";
import { parseReportError } from "../../pm-compliance-api.ts";
import { usePmRead } from "../../pms/usePms.ts";
import type { RecordPlace } from "../record-place.ts";
import { costAccessKnown, costLabourOf } from "./cost-labour.ts";
import {
  type CostChosen,
  costChosen,
  costReportAddress,
  heldAt,
  placeAt,
} from "./cost-place.ts";

export function createCostReportApi(fetchImpl: Fetch = humFetch) {
  return {
    /** The figures, and the stamp of the access Hum gave them under. */
    async read(site: string, asked: string) {
      let stamp: string | null = null;
      const call = createCaller(async (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set(COST_ACCESS_HEADER, "1");
        const answer = await fetchImpl(input, { ...init, headers });
        stamp = answer.headers.get(COST_ACCESS_HEADER);
        return answer;
      }, parseReportError);
      const answer = await call(
        // i18n-ignore: an API path
        `/api/sites/${encodeURIComponent(site)}/cost-report?${asked}`,
        { method: "GET" },
        parseCostPageAnswer,
      );
      return { answer, stamp };
    },
  };
}

const api = createCostReportApi();

/** The figures on screen, and whose and where they are. */
export interface CostShown {
  /** The site, the reader, and the round of their access it was read in. */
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
/** How often one read or file asks again after an answer from before a change. */
const TRIES = 3;
const OUTDATED = { ok: false, error: { error: "access_changed" } } as const;
/** One return to the tab can be told twice. */
const RETURN_MS = 1000;

/**
 * The Cost page's choices and figures. It lives in the shell, so they survive
 * a trip to a record and back.
 */
export function useCostReport({
  may,
  siteId,
  accessKey,
  seesLabour,
  active,
  online,
  opening,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  accessKey: string;
  /** Their role shows them labour, whatever the site's setting says. */
  seesLabour: boolean;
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
  // Access to the site, and labour in it, can change while this tab's own
  // view of the reader stays.
  const reader = `${siteId}|${accessKey}`;
  const [access] = useState(costAccessKnown);
  const [, redraw] = useState(0);
  const scope = `${reader}|${access.round(reader)}`;
  const hear = useCallback(
    (...said: Parameters<typeof access.hear>) => {
      const [reader] = said;
      const was = [access.round(reader), access.unsure(reader)];
      const usable = access.hear(...said);
      if (was[1] !== access.unsure(reader)) redraw((n) => n + 1);
      if (was[0] === access.round(reader)) return usable;
      redraw((n) => n + 1);
      // The choices came from figures that are gone now, all but the dates.
      setChosen((was) =>
        was?.siteId === siteId
          ? costChosen(was, siteId, {
              asset: null,
              location: null,
              open: null,
              earlier: false,
            })
          : was,
      );
      return usable;
    },
    [access, siteId],
  );
  /** Asks until an answer is one the reader may keep, a few times at most. */
  const ask = useCallback(
    async (wanted: () => boolean) => {
      for (let tries = 1; ; tries += 1) {
        const at = labourTick();
        const { answer, stamp } = await api.read(siteId, asked);
        if (!answer.ok) {
          if (REFUSED.includes(answer.error.error)) hear(reader, "refused", at);
          return answer;
        }
        const labour = costLabourOf(answer.value);
        if (hear(reader, { labour, stamp }, at)) return answer;
        // Access changed while Hum was answering: this one came from before.
        if (tries === TRIES || !wanted()) return OUTDATED;
      }
    },
    [siteId, asked, reader, hear],
  );
  const load = useCallback(() => {
    // A change starts a read of its own.
    const round = access.round(reader);
    return ask(() => access.round(reader) === round);
  }, [ask, access, reader]);
  useEffect(
    () =>
      onLabourHeard((heard) => {
        if (heard.siteId !== siteId || seesLabour) return;
        const labour = heard.open ? "cost" : "none";
        hear(reader, { labour, stamp: null }, heard.asked, false);
      }),
    [siteId, seesLabour, reader, hear],
  );
  const onScreen = may && active;
  useEffect(
    () =>
      onScreen
        ? watchLabour({
            siteId,
            hear: (said, at) => void hear(reader, said, at),
          })
        : undefined,
    [onScreen, siteId, reader, hear],
  );
  const read = usePmRead(
    `${scope}|${asked}`,
    onScreen,
    online,
    load,
    onSignedOut,
  );
  const reading = onScreen && online;
  const { reload } = read;
  // Every try was void, and a later answer has settled what they may see.
  const voided = read.failed === OUTDATED.error.error && !access.unsure(reader);
  useEffect(() => {
    if (voided) reload();
  }, [voided, reload]);
  useEffect(() => {
    if (!reading) return;
    let returned = Number.NEGATIVE_INFINITY;
    const back = () => {
      if (document.visibilityState === "hidden") return;
      if (performance.now() - returned < RETURN_MS) return;
      returned = performance.now();
      reload();
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [reading, reload]);
  const here = useRef(reader);
  useLayoutEffect(() => {
    here.current = reader;
  }, [reader]);
  /**
   * The figures to save, as Hum gives them now: the ones on screen may be from
   * before a change. Null when Hum doesn't give any or refused meanwhile, or
   * another site or reader has opened since.
   */
  const settle = useCallback(async () => {
    const refusals = access.refusals(reader);
    const answer = await ask(
      () => here.current === reader && access.refusals(reader) === refusals,
    );
    if (here.current !== reader) return null;
    if (answer.ok) return answer.value;
    reload();
    return null;
  }, [ask, access, reader, reload]);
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
    may: may && !access.refused(reader),
    failed: read.failed,
    loading: read.busy,
    online,
    retry: reload,
    settle,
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
