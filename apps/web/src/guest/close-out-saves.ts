import {
  type CloseOut,
  type CloseOutChanges,
  type CloseOutValues,
  closeOutValueFields,
  type WorkOrderDetail,
} from "@hum/session";
import {
  closeOutChanges,
  type PartOrigins,
  seenOf,
} from "../close-out-model.ts";
import type { WorkOrdersApi, WorkOrdersFailure } from "../work-orders-api.ts";

export interface PriorSubmission {
  expected: CloseOutValues;
  origins: PartOrigins;
}

interface Save {
  prior: PriorSubmission[] | undefined;
  origins: PartOrigins;
  held: CloseOut | null;
  seen: CloseOutValues;
  changes: CloseOutChanges;
  expected: CloseOutValues;
  superseded: Set<keyof CloseOutChanges>;
  // Prior submissions are newest first. Once a field has reached B, an
  // older A appearing again is a new change, not evidence of a late save.
  rebased: Map<keyof CloseOutChanges, number>;
  pending?: { values: CloseOutValues; origins: PartOrigins };
  failure?: WorkOrdersFailure;
  from: object;
}

/** Only a submitted PATCH outlives its page. Each sign-in owns its own map. */
export function guestSaves() {
  const saves = new Map<string, Save>();
  return {
    end: () => saves.clear(),
    visit(
      id: string,
      open: () => boolean,
      reread: (
        answer?: Awaited<ReturnType<WorkOrdersApi["editCloseOut"]>>,
      ) => void,
    ) {
      const visit = {};
      const canSubmit = () => open() && !saves.get(id)?.pending;
      const forget = () => {
        if (canSubmit()) saves.delete(id);
      };
      return {
        canSubmit,
        forget,
        invalidate() {
          if (open()) saves.delete(id);
        },
        recover(detail: WorkOrderDetail) {
          const save = saves.get(id);
          if (!open() || !save) return;
          if (detail.work_order.status !== "in_progress") {
            saves.delete(id);
            return;
          }
          // A read can reflect an earlier submission in one field while
          // staff edited another. Restore later typing over that field only.
          // Never turn a partial match into a new alternative for the PATCH.
          const latest = seenOf(detail.closeout);
          const changed = closeOutChanges(save.held, latest);
          const remaining = closeOutChanges(save.expected, latest);
          for (const key of closeOutValueFields) {
            if (!(key in changed) || !(key in save.changes)) continue;
            const limit = save.rebased.get(key) ?? Infinity;
            const index =
              save.prior?.findIndex(
                (entry, i) =>
                  i < limit &&
                  !(key in closeOutChanges(entry.expected, latest)),
              ) ?? -1;
            const prior = save.prior?.[index];
            if (!prior || !(key in remaining)) {
              save.superseded.add(key);
              continue;
            }
            save.rebased.set(key, index);
            if (key === "parts_used") save.origins = prior.origins;
          }
          save.held = detail.closeout;
          if (save.pending && save.from !== visit)
            return { pending: save.pending };
          if (save.failure && save.from !== visit) {
            const changes = { ...save.changes };
            for (const key of save.superseded) delete changes[key];
            return {
              expected: save.expected,
              seen: save.seen,
              rebased: new Set(save.rebased.keys()),
              changes,
              origins: save.origins,
              failure: save.failure,
            };
          }
        },
        async track(
          held: CloseOut | null,
          changes: CloseOutChanges,
          call: ReturnType<WorkOrdersApi["editCloseOut"]>,
          saveForLater: boolean,
          origins: PartOrigins,
          seen = seenOf(held),
          expected = { ...seen, ...changes },
          prior?: PriorSubmission[],
        ) {
          if (!open()) return;
          const save: Save = {
            prior,
            origins,
            held,
            changes: { ...changes },
            expected,
            superseded: new Set(),
            rebased: new Map(),
            from: visit,
            seen,
            // Keep the submitted view separate from the fields still recoverable
            // after other writes. Only Save for later owns a reopened editor.
            ...(saveForLater && {
              pending: { values: { ...seen, ...changes }, origins },
            }),
          };
          saves.set(id, save);
          const got = await call;
          if (saves.get(id) !== save) return;
          delete save.pending;
          if (
            got.ok ||
            ["not_found", "work_order_not_assigned", "role_refused"].includes(
              got.error.error,
            )
          )
            saves.delete(id);
          else save.failure = got.error;
          // Complete's failure notice already asks the reopened page to read.
          if (!open() && (saveForLater || got.ok))
            reread(saveForLater ? got : undefined);
        },
      };
    },
  };
}
export type GuestSaves = ReturnType<ReturnType<typeof guestSaves>["visit"]>;
