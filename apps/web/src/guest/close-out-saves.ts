import type { CloseOut, CloseOutChanges, WorkOrderDetail } from "@hum/session";
import { closeOutChanges, seenOf } from "../close-out-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

interface Save {
  held: CloseOut | null;
  changes: CloseOutChanges;
  failed: boolean;
  from: object;
}

/** Only a submitted PATCH outlives its page. Each sign-in owns its own map. */
export function guestSaves() {
  const saves = new Map<string, Save>();
  return {
    end: () => saves.clear(),
    visit(id: string, open: () => boolean, reread: () => void) {
      const visit = {};
      const supersede = (fields: CloseOutChanges) => {
        const save = saves.get(id);
        if (!open() || !save) return;
        for (const key of Object.keys(fields))
          Reflect.deleteProperty(save.changes, key);
      };
      const forget = () => {
        if (open()) saves.delete(id);
      };
      return {
        forget,
        supersede,
        recover(detail: WorkOrderDetail) {
          const save = saves.get(id);
          if (!open() || !save) return;
          if (detail.work_order.status !== "in_progress") {
            forget();
            return;
          }
          // A server edit (including our own PATCH with a lost reply) wins
          // for that field, even if the field later changes back.
          supersede(closeOutChanges(save.held, seenOf(detail.closeout)));
          if (save.failed && save.from !== visit) return { ...save.changes };
        },
        async track(
          held: CloseOut | null,
          changes: CloseOutChanges,
          call: ReturnType<WorkOrdersApi["editCloseOut"]>,
          saveForLater: boolean,
        ) {
          if (!open()) return;
          const save = {
            held,
            changes: { ...changes },
            failed: false,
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
          else save.failed = true;
          // Complete's failure notice already asks the reopened page to read.
          if (!open() && (saveForLater || got.ok)) reread();
        },
      };
    },
  };
}
export type GuestSaves = ReturnType<ReturnType<typeof guestSaves>["visit"]>;
