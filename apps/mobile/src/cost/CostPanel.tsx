import { useState } from "react";
import type { CostApi } from "./api.ts";
import { CorrectOtherCostSheet } from "./CorrectOtherCostSheet";
import { CostReadout, useCostReadout } from "./CostReadout";
import {
  type Correction,
  type CostLine,
  correctionKey,
  correctionOf,
  type OtherCategory,
  scopeKey,
  type WorkOrderCostScope,
} from "./model.ts";

/** One record's Cost readout, read live for the active person and site. */
export function CostPanel({
  api,
  scope,
  online,
  timeZone,
  refreshKey,
}: {
  api: CostApi | null;
  scope: WorkOrderCostScope | null;
  online: boolean;
  refreshKey: string;
  /** The site's time zone, for the ledger's day headers. */
  timeZone?: string;
}) {
  const { state, retry } = useCostReadout(api, scope, online, refreshKey);
  const key = scope ? scopeKey(scope) : null;
  // The categories it opened with stay while the ledger re-reads.
  const [open, setOpen] = useState<
    | (Correction & {
        categories: readonly OtherCategory[];
        currency: string;
      })
    | null
  >(null);
  // A draft for another person, site or record is dropped, never shown.
  const correction =
    open && key && open.key.startsWith(`${key}#`) ? open : null;
  const ready = state?.status === "ready" ? state : null;
  const categories = ready?.correct?.categories ?? null;
  const latest =
    correction && ready?.lines
      ? (ready.lines.find(
          (l): l is Extract<CostLine, { kind: "other" }> =>
            l.kind === "other" && l.fix?.id === correction.fix.id,
        ) ?? null)
      : null;
  return (
    <>
      <CostReadout
        online={online}
        state={state}
        onRetry={retry}
        timeZone={timeZone}
        onCorrect={
          key && categories && ready && online && api
            ? (line) => {
                const { currency } = ready.readout;
                if (line.kind !== "other" || !line.fix) return;
                const fix = line.fix;
                setOpen((now) =>
                  now?.key === correctionKey(key, fix)
                    ? now
                    : {
                        ...correctionOf(key, { ...line, fix }, categories),
                        categories,
                        currency,
                      },
                );
              }
            : undefined
        }
      />
      {api && key && correction ? (
        <CorrectOtherCostSheet
          api={api}
          correction={correction}
          latest={latest}
          categories={categories ?? correction.categories}
          currency={correction.currency}
          online={online}
          onDraft={(draft) =>
            setOpen((now) => (now === correction ? { ...now, draft } : now))
          }
          onRebase={() => {
            // Only on the person's say-so: same typed values, the newer row.
            const fix = latest?.fix;
            if (fix)
              setOpen((now) =>
                now === correction
                  ? { ...now, key: correctionKey(key, fix), fix }
                  : now,
              );
          }}
          onStale={retry}
          onSaved={() => {
            setOpen(null);
            retry();
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
