import { t } from "@hum/i18n/web";
import {
  type ApprovalAsksOn,
  calculatedLabourText,
  draftChanges,
  draftOf,
  type EstimatedCostSuggestion,
  estimatedCostText,
  estimateProblem,
  estimateValue,
  headcountTypedProblem,
  headcountValue,
  hoursText,
  isLocked,
  labourCopy,
  labourEstimate,
  movementMoney,
  validEstimatedCost,
  type WorkOrder,
  type WorkOrderDraft,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import { useUnsavedDraft } from "../unsaved-draft.ts";
import type { WorkOrdersApi, WorkOrdersResult } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  codeOf,
  type FormProblems,
  formProblems,
  refusalText,
  typedCost,
  type WorkOrderForm,
} from "../work-orders-model.ts";
import {
  type ApprovalAsker,
  ApprovalAskLine,
  useApprovalAsk,
} from "./ApprovalAsk.tsx";
import { type Shared, useSend } from "./useSend.ts";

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

export function EstimateSheet({
  order,
  mayEdit,
  currency,
  readSuggestion,
  asker,
  asksOn,
  started,
  ...shared
}: Shared & {
  asker: ApprovalAsker;
  asksOn?: ApprovalAsksOn;
  started: boolean;
  order: WorkOrder;
  /** Can turn false while the sheet is open: someone closed the work order, or the role went. */
  mayEdit: boolean;
  currency: string;
  readSuggestion: WorkOrdersApi["estimatedCostSuggestion"];
}) {
  const [allowed] = useState(mayEdit);
  const [initial] = useState(order);
  const [form, setForm] = useState(() => draftOf(initial));
  const [amount, setAmount] = useState(String(initial.estimated_cost ?? ""));
  const [suggestion, setSuggestion] =
    useState<WorkOrdersResult<EstimatedCostSuggestion> | null>(null);
  const [tried, setTried] = useState(false);
  const { busy, problem, send } = useSend(shared, order);
  const titleId = useId();
  const formId = useId();
  useEffect(() => {
    if (!mayEdit) return;
    let active = true;
    void readSuggestion(order.id).then((result) => {
      if (active) setSuggestion(result);
    });
    return () => {
      active = false;
    };
  }, [mayEdit, order.id, readSuggestion]);
  const set = (patch: Partial<WorkOrderDraft>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const cost = typedCost(amount);
  // What Save sends. Text that can't be read counts as changed, and Save stops on it.
  const changes = draftChanges(form, initial);
  if (cost !== (initial.estimated_cost ?? null)) changes.estimated_cost = cost;
  const changed = Object.keys(changes).length > 0;
  const asks = useApprovalAsk({
    asker,
    order: initial,
    asksOn,
    started,
    work: cost === undefined ? initial : { ...initial, estimated_cost: cost },
    emergency: initial.urgency === "emergency",
  });
  const { hours, headcount, labour_override } = formProblems(form, true);
  const problems = tried ? { hours, headcount, labour_override } : {};

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (!mayEdit || !shared.online) return;
    if (cost === undefined || hours || headcount || labour_override) {
      const fields = event.currentTarget;
      requestAnimationFrame(() =>
        fields
          .querySelector<HTMLElement>('input[aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    if (!changed) {
      shared.onClose();
      return;
    }
    void send(
      () => shared.works.update(order.id, changes),
      (saved) => words.saved(codeOf(saved)),
    );
  }

  // "Use $…" and "Use calculated hours" fire no input event, so the window can't notice them.
  useUnsavedDraft("record", changed);

  if (!allowed) return null;
  // The reload after a refusal ends the right to edit, so the sheet stays to say why.
  const refusal =
    problem ??
    (mayEdit
      ? null
      : refusalText(
          {
            error: isLocked(order.status)
              ? "work_order_locked"
              : "role_refused",
          },
          codeOf(order),
          null,
        ));

  return (
    <WeekSheet
      labelledBy={titleId}
      title={t("web.estimatedCost.edit")}
      subtitle={codeOf(order)}
      busy={busy}
      onClose={() => {
        if (!busy) shared.onClose();
      }}
      footer={
        <>
          <div role="status">
            {asks ? <ApprovalAskLine line={asks} /> : null}
          </div>
          <div className="wk-row-actions">
            <Secondary
              busy={busy}
              onClick={shared.onClose}
              label={words.cancel}
            />
            <button
              type="submit"
              form={formId}
              className="hum-btn hum-btn--primary"
              disabled={busy || !mayEdit || !shared.online}
              aria-busy={busy || undefined}
            >
              {busy ? words.saving : words.saveChanges}
            </button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        className={`wo-cost-estimate-form${busy ? " is-busy" : ""}`}
        noValidate
        onSubmit={save}
      >
        <LabourFields form={form} problems={problems} busy={busy} set={set}>
          <Row
            label={words.estimatedDuration}
            help={words.hoursHelp}
            error={problems.hours}
          >
            {(control) => (
              <div className="wo-hours">
                <input
                  {...control}
                  className="hum-input"
                  inputMode="decimal"
                  value={form.hours}
                  disabled={busy}
                  onChange={(event) => set({ hours: event.target.value })}
                />
                <span>{words.hours}</span>
              </div>
            )}
          </Row>
        </LabourFields>
        {mayEdit ? (
          <div className="wo-cost-suggestion" aria-live="polite">
            {!suggestion ? (
              <p>{t("web.estimatedCost.loading")}</p>
            ) : suggestion.ok ? (
              <Suggestion
                {...suggestion.value}
                currency={currency}
                form={form}
                busy={busy}
                onUse={setAmount}
              />
            ) : (
              <p>{t("web.estimatedCost.unavailable")}</p>
            )}
          </div>
        ) : null}
        <Row
          label={t("web.estimatedCost.optionalLabel")}
          help={t("web.estimatedCost.visibility")}
          error={
            tried && cost === undefined
              ? t("web.estimatedCost.invalid", {
                  limit: estimatedCostText(currency, 10_000_000_000),
                })
              : undefined
          }
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              inputMode="decimal"
              value={amount}
              disabled={busy}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Row>
        {refusal ? <p role="alert">{refusal}</p> : null}
      </form>
    </WeekSheet>
  );
}

function Suggestion({
  amount,
  reserved_parts,
  unpriced_parts,
  currency,
  form,
  busy,
  onUse,
}: EstimatedCostSuggestion & {
  currency: string;
  form: WorkOrderDraft;
  busy: boolean;
  onUse: (amount: string) => void;
}) {
  if (reserved_parts === 0) return <p>{t("web.estimatedCost.noParts")}</p>;
  const labour = labourEstimate({
    estimated_hours: estimateProblem(form.hours)
      ? null
      : estimateValue(form.hours),
    planned_headcount: headcountTypedProblem(form.headcount)
      ? null
      : headcountValue(form.headcount),
    labour_hours_override: estimateProblem(form.labour_override)
      ? null
      : estimateValue(form.labour_override),
  });
  return (
    <>
      {amount === null ? null : (
        <p>
          {t("web.estimatedCost.reserved", {
            amount: movementMoney(currency, amount),
          })}
        </p>
      )}
      {unpriced_parts > 0 ? (
        <p>{t("web.estimatedCost.unpriced", { count: unpriced_parts })}</p>
      ) : null}
      {amount === null || labour.kind === "missing" ? null : (
        <p>
          {t("web.estimatedCost.labour", {
            hours: hoursText(labour.hundredths / 100),
          })}
        </p>
      )}
      {amount !== null && validEstimatedCost(amount) ? (
        <Secondary
          busy={busy}
          onClick={() => onUse(String(amount))}
          label={t("web.estimatedCost.use", {
            amount: estimatedCostText(currency, amount),
          })}
        />
      ) : null}
    </>
  );
}
