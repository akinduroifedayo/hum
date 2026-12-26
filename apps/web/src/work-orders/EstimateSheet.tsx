import { t } from "@hum/i18n/web";
import {
  draftChanges,
  draftOf,
  estimateProblem,
  estimateValue,
  headcountTypedProblem,
  headcountValue,
  hoursText,
  labourCopy,
  labourEstimate,
  movementMoney,
  validEstimatedCost,
  type WorkOrder,
  type WorkOrderDraft,
} from "@hum/session";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import type { WorkOrdersApi, WorkOrdersFailure } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import { codeOf, refusalText } from "../work-orders-model.ts";
import type { WorkOrders } from "./useWorkOrders.ts";

export function EstimateSheet({
  order,
  currency,
  online,
  works,
  readSuggestion,
  onClose,
}: {
  order: WorkOrder;
  currency: string;
  online: boolean;
  works: WorkOrders;
  readSuggestion: WorkOrdersApi["estimatedCostSuggestion"];
  onClose: () => void;
}) {
  const [initial] = useState(() => order);
  const [form, setForm] = useState(() => draftOf(initial));
  const [amount, setAmount] = useState(() =>
    String(initial.estimated_cost ?? ""),
  );
  const [suggestion, setSuggestion] = useState<Awaited<
    ReturnType<typeof readSuggestion>
  > | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<WorkOrdersFailure | null>(null);
  const titleId = useId();
  const formId = useId();
  useEffect(() => {
    let active = true;
    void readSuggestion(order.id).then((result) => {
      if (active) setSuggestion(result);
    });
    return () => {
      active = false;
    };
  }, [order.id, readSuggestion]);
  const set = (patch: Partial<WorkOrderDraft>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const amountText = amount.trim();
  const cost = amountText === "" ? null : Number(amountText);
  const badCost =
    cost !== null &&
    (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(amountText) ||
      !validEstimatedCost(cost));
  const badCrew = headcountTypedProblem(form.headcount);
  const badHours = estimateProblem(form.hours);
  const badLabour = estimateProblem(form.labour_override);
  const labour = labourEstimate({
    estimated_hours: badHours ? null : estimateValue(form.hours),
    planned_headcount: badCrew ? null : headcountValue(form.headcount),
    labour_hours_override: badLabour
      ? null
      : estimateValue(form.labour_override),
  });
  const offered = suggestion?.ok ? suggestion.value : null;
  const suggestedCost = offered?.amount ?? null;
  const suggestedMoney =
    suggestedCost === null ? null : movementMoney(currency, suggestedCost);

  async function save(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (busy || !online || badCost || badCrew || badHours || badLabour) return;
    const changes = draftChanges(form, initial);
    if (cost !== (initial.estimated_cost ?? null))
      changes.estimated_cost = cost;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    const result = await works.update(order.id, changes);
    setBusy(false);
    if (result.ok) onClose();
    else setFailure(result.error);
  }

  return (
    <WeekSheet
      labelledBy={titleId}
      title={t("web.estimatedCost.edit")}
      subtitle={codeOf(order)}
      busy={busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <div className="wk-row-actions">
          <Secondary busy={busy} onClick={onClose} label={words.cancel} />
          <button
            type="submit"
            form={formId}
            className="hum-btn hum-btn--primary"
            disabled={busy || !online}
            aria-busy={busy || undefined}
          >
            {busy ? words.saving : words.saveChanges}
          </button>
        </div>
      }
    >
      <form
        id={formId}
        className="wo-cost-estimate-form"
        onSubmit={(event) => void save(event)}
      >
        <Row
          label={labourCopy.crewSize}
          help={labourCopy.crewSizeHelp}
          error={tried && badCrew ? labourCopy.crewSizeProblem : undefined}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              inputMode="numeric"
              value={form.headcount}
              readOnly={busy}
              onChange={(event) => set({ headcount: event.target.value })}
            />
          )}
        </Row>
        <Row
          label={words.estimatedDuration}
          help={words.hoursHelp}
          error={tried && badHours ? words.hoursProblem : undefined}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              inputMode="decimal"
              value={form.hours}
              readOnly={busy}
              onChange={(event) => set({ hours: event.target.value })}
            />
          )}
        </Row>
        <Row
          label={labourCopy.overrideLabel}
          error={tried && badLabour ? labourCopy.overrideProblem : undefined}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              inputMode="decimal"
              value={form.labour_override}
              readOnly={busy}
              onChange={(event) => set({ labour_override: event.target.value })}
            />
          )}
        </Row>
        <div className="wo-cost-suggestion" aria-live="polite">
          {!suggestion ? <p>{t("web.estimatedCost.loading")}</p> : null}
          {suggestion && !suggestion.ok ? (
            <p>{t("web.estimatedCost.unavailable")}</p>
          ) : null}
          {offered?.reserved_parts === 0 ? (
            <p>{t("web.estimatedCost.noParts")}</p>
          ) : null}
          {suggestedMoney !== null ? (
            <p>{t("web.estimatedCost.reserved", { amount: suggestedMoney })}</p>
          ) : null}
          {offered && offered.unpriced_parts > 0 ? (
            <p>
              {t("web.estimatedCost.unpriced", {
                count: offered.unpriced_parts,
              })}
            </p>
          ) : null}
          {offered && offered.reserved_parts > 0 ? (
            <p>
              {t("web.estimatedCost.labour", {
                hours:
                  labour.kind === "missing"
                    ? words.none
                    : hoursText(labour.hundredths / 100),
              })}
            </p>
          ) : null}
          {suggestedMoney !== null &&
          suggestedCost !== null &&
          validEstimatedCost(suggestedCost) ? (
            <Secondary
              busy={busy}
              onClick={() => setAmount(String(suggestedCost))}
              label={t("web.estimatedCost.use", { amount: suggestedMoney })}
            />
          ) : null}
        </div>
        <Row
          label={t("web.estimatedCost.optionalLabel")}
          help={t("web.estimatedCost.visibility")}
          error={
            tried && badCost
              ? t("web.estimatedCost.invalid", {
                  limit: movementMoney(currency, 10_000_000_000),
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
              readOnly={busy}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Row>
        {failure ? (
          <p role="alert">
            {refusalText(failure, codeOf(order), order.status)}
          </p>
        ) : null}
      </form>
    </WeekSheet>
  );
}
