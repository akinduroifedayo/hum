import {
  type CloseOut,
  type CloseOutChanges,
  closeOutValueFields,
  type WorkOrderDetail,
} from "@hum/session";
import {
  closeOutChanges,
  type PartOrigins,
  seenOf,
} from "../close-out-model.ts";
import type { WorkOrdersApi, WorkOrdersFailure } from "../work-orders-api.ts";

interface Save {
  origins: PartOrigins;
  held: CloseOut | null;
  changes: CloseOutChanges;
  failure?: WorkOrdersFailure;
  from: object;
}

/** Only a submitted PATCH outlives its page. Each sign-in owns its own map. */
export function guestSaves() {
  const saves = new Map<string, Save>();
  return {
    end: () => saves.clear(),
    visit(id: string, open: () => boolean, reread: () => void) {
      const visit = {};
      const forget = () => {
        if (open()) saves.delete(id);
      };
      return {
        forget,
        recover(detail: WorkOrderDetail) {
          const save = saves.get(id);
          if (!open() || !save) return;
          if (detail.work_order.status !== "in_progress") {
            forget();
            return;
          }
          // A server edit (including our own PATCH with a lost reply) wins
          // for that field, even if the field later changes back.
          const changed = closeOutChanges(save.held, seenOf(detail.closeout));
          for (const key of closeOutValueFields)
            if (key in changed) delete save.changes[key];
          if (save.failure && save.from !== visit)
            return {
              changes: { ...save.changes },
              origins: save.origins,
              failure: save.failure,
            };
        },
        async track(
          held: CloseOut | null,
          changes: CloseOutChanges,
          call: ReturnType<WorkOrdersApi["editCloseOut"]>,
          saveForLater: boolean,
          origins: PartOrigins,
        ) {
          if (!open()) return;
          const save: Save = {
            origins,
            held,
            changes: { ...changes },
            from: visit,
          };
          saves.set(id, save);
          const got = await call;
          if (saves.get(id) !== save) return;
          if (
            got.ok ||
            ["not_found", "work_order_not_assigned", "role_refused"].includes(
              got.error.error,
            )
          )
            saves.delete(id);
          else save.failure = got.error;
          // Complete's failure notice already asks the reopened page to read.
          if (!open() && (saveForLater || got.ok)) reread();
        },
      };
    },
  };
}
export type GuestSaves = ReturnType<ReturnType<typeof guestSaves>["visit"]>;
