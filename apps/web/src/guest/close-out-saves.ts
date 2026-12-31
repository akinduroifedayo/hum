import {
  type CloseOut,
  type CloseOutChanges,
  type CloseOutValues,
  closeOutValueFields,
  seenMatches,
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
          // A revised attempt may have been dropped while its predecessor
          // committed. Rebase only on the complete earlier submission, using
          // its positions for surviving rows. Other edits still supersede.
          const prior = save.prior?.find((entry) =>
            seenMatches(entry.expected, detail.closeout),
          );
          if (prior) {
            save.held = detail.closeout;
            save.seen = prior.expected;
            save.origins = prior.origins;
            save.prior = save.prior?.slice(0, save.prior.indexOf(prior));
            const remaining = closeOutChanges(save.seen, save.expected);
            for (const key of closeOutValueFields)
              if (!(key in remaining)) save.superseded.add(key);
          }
          // A server edit (including our own PATCH with a lost reply) wins
          // for that field, even if the field later changes back.
          const changed = closeOutChanges(save.held, seenOf(detail.closeout));
          for (const key of closeOutValueFields)
            if (key in changed) save.superseded.add(key);
          if (save.pending && save.from !== visit)
            return { pending: save.pending };
          if (save.failure && save.from !== visit) {
            const changes = { ...save.changes };
            for (const key of save.superseded) delete changes[key];
            return {
              expected: save.expected,
              seen: save.seen,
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
