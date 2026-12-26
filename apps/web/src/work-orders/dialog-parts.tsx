import {
  calculatedLabourText,
  labourCopy,
  type WorkOrder,
} from "@hum/session";
import { type ReactNode, useRef, useState } from "react";
import { Row } from "../asset-types/TypeDialogs.tsx";
import type { WorkOrdersResult } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  codeOf,
  type FormProblems,
  refusalReloads,
  refusalText,
  type WorkOrderForm,
} from "../work-orders-model.ts";
import type { WorkOrders } from "./useWorkOrders.ts";

export interface Shared {
  works: WorkOrders;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
  onClose: () => void;
  onRefused: () => void;
  /** The viewer may add a checklist (`buildChecklists`), for Hum's no-checklist refusal (#400). */
  mayBuildChecklists: boolean;
}

export function useSend(shared: Shared, order: WorkOrder | null) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const send = async (
    call: () => Promise<WorkOrdersResult<{ work_order: WorkOrder }>>,
    done: (order: WorkOrder) => string,
  ): Promise<WorkOrder | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const result = await call();
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      shared.onClose();
      shared.notify(done(result.value.work_order), true);
      return result.value.work_order;
    }
    setProblem(
      refusalText(
        result.error,
        order ? codeOf(order) : words.thisWorkOrder,
        null,
        order
          ? {
              workType: order.work_type,
              mayAuthor: shared.mayBuildChecklists,
            }
          : undefined,
      ),
    );
    if (refusalReloads(result.error)) shared.onRefused();
    return null;
  };
  return { busy, problem, send };
}

export function LabourFields({
  form,
  problems,
  busy,
  set,
  children,
}: {
  form: WorkOrderForm;
  problems: FormProblems;
  busy: boolean;
  set: (patch: Partial<WorkOrderForm>) => void;
  /** Rows between crew size and labour hours. */
  children?: ReactNode;
}) {
  const override = useRef<HTMLInputElement>(null);
  return (
    <>
      <Row
        label={labourCopy.crewSize}
        help={labourCopy.crewSizeHelp}
        error={problems.headcount}
      >
        {(control) => (
          <div className="wo-hours">
            <input
              {...control}
              className="hum-input"
              inputMode="numeric"
              value={form.headcount}
              disabled={busy}
              onChange={(e) => set({ headcount: e.target.value })}
            />
          </div>
        )}
      </Row>
      {children}
      <Row
        label={labourCopy.overrideLabel}
        help={labourCopy.overrideHelp(calculatedLabourText(form))}
        error={problems.labour_override}
      >
        {(control) => (
          <>
            <div className="wo-hours">
              <input
                {...control}
                ref={override}
                className="hum-input"
                inputMode="decimal"
                value={form.labour_override}
                disabled={busy}
                onChange={(e) => set({ labour_override: e.target.value })}
              />
              <span>{words.hours}</span>
            </div>
            {form.labour_override.trim() === "" ? null : (
              <button
                type="button"
                className="wo-link"
                disabled={busy}
                onClick={() => {
                  set({ labour_override: "" });
                  override.current?.focus();
                }}
              >
                {labourCopy.useCalculated}
              </button>
            )}
          </>
        )}
      </Row>
    </>
  );
}

