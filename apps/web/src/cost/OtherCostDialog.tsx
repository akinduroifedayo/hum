import {
  MAX_OTHER_COST_DESCRIPTION,
  MAX_OTHER_COST_REASON,
  type OtherCostCategory,
  parseOtherCostCorrection,
  parseOtherCostInput,
} from "@hum/session";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Select } from "@/select.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import type {
  CostApi,
  OtherCostFailure,
  OtherCostOperation,
} from "../cost-api.ts";
import { costCopy as words } from "../cost-copy.ts";
import type { GuestsApi } from "../guest-api.ts";
import { preparePhoto } from "../requests/photo.ts";
import type { DraftPhoto } from "../requests-model.ts";
import { reconnectWatch } from "../shell/reconnect.ts";
import { TryAgain } from "../shell/States.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { mediaContentPath } from "../work-orders-api.ts";

export function OtherCostDialog({
  operation,
  api,
  workOrderId,
  currency,
  categories,
  online,
  refreshing,
  refreshFailed,
  allowed,
  receiptIds,
  uploadReceipt,
  onRefresh,
  onClose,
  onSaved,
}: {
  operation: OtherCostOperation;
  api: CostApi;
  workOrderId: string;
  currency: string;
  categories: readonly OtherCostCategory[];
  online: boolean;
  refreshing: boolean;
  refreshFailed: boolean;
  allowed: boolean;
  receiptIds: ReadonlySet<string>;
  uploadReceipt:
    | ((photo: DraftPhoto) => ReturnType<GuestsApi["addPhoto"]>)
    | undefined;
  onRefresh: () => void;
  onClose: () => void;
  onSaved: (uploaded: boolean) => void;
}) {
  const current = operation.kind === "correct" ? operation.line : null;
  const [description, setDescription] = useState(current?.description ?? "");
  const [amount, setAmount] = useState(current?.amount ?? "");
  const [category, setCategory] = useState(current?.category.key ?? "");
  const [reason, setReason] = useState("");
  const [existingReceipt, setExistingReceipt] = useState(
    current?.receipt_media_id ?? null,
  );
  const [photo, setPhoto] = useState<DraftPhoto | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<OtherCostFailure["error"] | null>(
    null,
  );
  const [receiptProblem, setReceiptProblem] = useState<string | null>(null);
  const [retryingSameAdd, setRetryingSameAdd] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // Offline, the failed refresh shows no Try again; it reloads on reconnect.
  const reconnected = useRef(reconnectWatch(!online));
  const refreshOnReturn = useRef<(() => void) | null>(null);
  refreshOnReturn.current = refreshFailed ? onRefresh : null;
  useEffect(() => {
    if (reconnected.current(!online)) refreshOnReturn.current?.();
  }, [online]);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const eligible = categories.filter(
    (item) => item.retired_at === null || item.key === current?.category.key,
  );
  const categoryError = eligible.some((item) => item.key === category)
    ? null
    : words.categoryInvalid;
  const descriptionError =
    !description.trim() ||
    [...description.trim()].length > MAX_OTHER_COST_DESCRIPTION
      ? words.descriptionInvalid(MAX_OTHER_COST_DESCRIPTION)
      : null;
  const amountError = /^[0-9]{1,10}(\.[0-9]{1,2})?$/.test(amount.trim())
    ? null
    : words.amountInvalid;
  const reasonError =
    current &&
    (!reason.trim() || [...reason.trim()].length > MAX_OTHER_COST_REASON)
      ? words.reasonInvalid(MAX_OTHER_COST_REASON)
      : null;
  const check = useFieldCheck({
    description: descriptionError ?? undefined,
    amount: amountError ?? undefined,
    category: categoryError ?? undefined,
    reason: reasonError || undefined,
  });
  const busy = picking || saving;
  const disabled = busy || !allowed || retryingSameAdd;
  const refused =
    failure === "work_order_locked" ||
    failure === "work_order_not_assigned" ||
    failure === "other_cost_role_refused" ||
    failure === "role_refused" ||
    failure === "not_found";
  const changed = failure === "other_cost_changed";
  const blocked =
    !allowed ||
    refused ||
    changed ||
    (photo !== null && !uploadReceipt && !retryingSameAdd);
  let problem: string | null = null;
  if (changed) problem = words.changed;
  else if (refreshFailed)
    problem = online ? words.refreshFailed : words.loadOfflineBody;
  else if (refreshing) problem = words.loading;
  else if (!allowed || refused) problem = words.stopped;
  else if (!online) problem = words.offline;
  else if (retryingSameAdd) problem = words.retrySame;
  else if (failure === "other_cost_unchanged") problem = words.unchanged;
  else if (failure === "other_cost_receipt_invalid")
    problem = words.receiptInvalid;
  else if (failure && failure !== "other_cost_category_invalid")
    problem = words.saveFailed;

  async function pickReceipt(picked: File) {
    if (disabled) return;
    setPicking(true);
    setReceiptProblem(null);
    try {
      const next = await preparePhoto(picked, crypto.randomUUID());
      if (!next) {
        setReceiptProblem(words.receiptUnreadable);
        return;
      }
      setPreview(null);
      setPhoto(next);
      setExistingReceipt(null);
      setFailure(null);
    } catch {
      setReceiptProblem(words.receiptUnreadable);
    } finally {
      setPicking(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || blocked || !online) return;
    check.askAll();
    if (
      !retryingSameAdd &&
      (categoryError || descriptionError || amountError || reasonError)
    )
      return;
    const fields = {
      description,
      amount: amount.trim(),
      category_key: category,
      receipt_media_id: photo?.id ?? existingReceipt,
    };
    const input =
      operation.kind === "add"
        ? parseOtherCostInput(fields)
        : parseOtherCostCorrection({
            ...fields,
            replaces: operation.line.cost_id,
            reason,
          });
    if (!input || "error" in input) {
      setFailure("bad_request");
      return;
    }
    setFailure(null);
    setReceiptProblem(null);
    setSaving(true);
    try {
      if (photo && uploadReceipt && !retryingSameAdd) {
        const uploaded = await uploadReceipt(photo).catch(() => null);
        if (!uploaded?.ok) {
          setReceiptProblem(words.receiptUploadFailed);
          return;
        }
      }

      const result =
        "replaces" in input && operation.kind === "correct"
          ? await api.correctOtherCost(operation.line.id, input)
          : operation.kind === "add"
            ? await api.addOtherCost(workOrderId, {
                ...input,
                id: operation.id,
              })
            : null;
      if (!result) return;
      if (result.ok) {
        onSaved(photo !== null);
        return;
      }
      const error = result.error.error;
      setFailure(error);
      if (
        operation.kind === "add" &&
        (error === "no_connection" || error === "server_error")
      )
        setRetryingSameAdd(true);
      if (
        error === "other_cost_changed" ||
        error === "other_cost_category_invalid" ||
        error === "work_order_locked" ||
        error === "work_order_not_assigned" ||
        error === "other_cost_role_refused" ||
        error === "role_refused" ||
        error === "not_found"
      )
        onRefresh();
    } finally {
      setSaving(false);
    }
  }

  const receiptUrl = photo
    ? preview
    : existingReceipt && receiptIds.has(existingReceipt)
      ? mediaContentPath(existingReceipt)
      : null;

  return (
    <Modal
      width={480}
      title={current ? words.correctOther : words.addOther}
      intro={current ? words.correctIntro : words.addIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
      body={
        <>
          <Row
            label={words.description}
            error={check.problems.description ?? null}
          >
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                required
                disabled={disabled}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                onBlur={(event) =>
                  check.leave("description", event, description)
                }
              />
            )}
          </Row>
          <div className="cost-form-columns">
            <Row
              label={words.amount(currency)}
              error={check.problems.amount ?? null}
            >
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  inputMode="decimal"
                  required
                  disabled={disabled}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  onBlur={(event) => check.leave("amount", event, amount)}
                />
              )}
            </Row>
            <Row
              label={words.category}
              error={
                check.problems.category ??
                (failure === "other_cost_category_invalid"
                  ? words.categoryInvalid
                  : null)
              }
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input at-input"
                  required
                  disabled={disabled}
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value);
                    setFailure(null);
                  }}
                >
                  <option value="">{words.chooseCategory}</option>
                  {eligible.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.key === current?.category.key
                        ? current.category.name
                        : item.name}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
          </div>
          {current ? (
            <Row label={words.reason} error={check.problems.reason ?? null}>
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input at-input at-textarea"
                  required
                  disabled={disabled}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  onBlur={(event) => check.leave("reason", event, reason)}
                />
              )}
            </Row>
          ) : null}
          {uploadReceipt || photo || existingReceipt ? (
            <fieldset className="cost-form-receipt">
              <legend className="hum-label">{words.optionalReceipt}</legend>
              <div className="cost-form-receipt-controls">
                {receiptUrl ? (
                  <img
                    className="cost-form-preview"
                    src={receiptUrl}
                    alt={words.receipt}
                  />
                ) : null}
                {uploadReceipt ? (
                  <>
                    <input
                      ref={file}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(event) => {
                        const picked = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        if (picked) void pickReceipt(picked);
                      }}
                    />
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      disabled={disabled}
                      onClick={() => file.current?.click()}
                    >
                      {picking
                        ? words.receiptPreparing
                        : photo || existingReceipt
                          ? words.retakeReceipt
                          : words.chooseReceipt}
                    </button>
                  </>
                ) : null}
                {photo || existingReceipt ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={disabled}
                    onClick={() => {
                      setPhoto(null);
                      setPreview(null);
                      setExistingReceipt(null);
                      setReceiptProblem(null);
                      setFailure(null);
                    }}
                  >
                    {words.removeReceipt}
                  </button>
                ) : null}
              </div>
              {receiptProblem ? (
                <p className="hum-field-error" role="alert">
                  {receiptProblem}
                </p>
              ) : null}
            </fieldset>
          ) : null}
        </>
      }
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {words.cancel}
          </button>
          {refreshFailed && !refused && !changed && online ? (
            <TryAgain onClick={onRefresh} />
          ) : (
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={saving || undefined}
              disabled={busy || blocked || !online}
            >
              {saving ? (
                <span className="hum-spinner" aria-hidden="true" />
              ) : null}
              {saving ? words.saving : current ? words.save : words.addOther}
            </button>
          )}
        </>
      }
    />
  );
}
