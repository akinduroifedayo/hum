import {
  binCountPath,
  binCountResult,
  countQuantityValid,
  type PartBinView,
  countRegisterWords as shelf,
} from "@hum/session";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { humFetch } from "../api-call.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { partsCopy } from "../parts-copy.ts";

export function BinCountDialog({
  siteId,
  siteName,
  part,
  unit,
  bin,
  balanceVersion,
  assignmentId,
  online,
  onClose,
  onSaved,
  onSignedOut,
}: {
  siteId: string;
  siteName: string;
  part: string;
  unit?: string;
  bin: Pick<PartBinView, "id" | "storeroom_name" | "bin_name">;
  assignmentId?: string;
  balanceVersion: number;
  online: boolean;
  onClose: () => void;
  onSaved: (queued: boolean) => void;
  onSignedOut: () => void;
}) {
  const words = partsCopy.binCount;
  const ref = useRef<HTMLDialogElement>(null);
  const active = useRef(true);
  const inFlight = useRef(false);
  const title = useId();
  const qtyId = useId();
  const [touched, setTouched] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [attempt, setAttempt] = useState<{ id: string; counted_at: string }>();
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const [message, setMessage] = useState("");
  useModalDialog(ref);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || inFlight.current || refused) return;
    setTouched(true);
    if (!countQuantityValid(quantity)) {
      field.current?.focus();
      return;
    }
    if (!reason.trim()) {
      reasonField.current?.focus();
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setMessage("");
    const request = attempt ?? {
      id: assignmentId ?? crypto.randomUUID(),
      counted_at: new Date().toISOString(),
    };
    setAttempt(request);
    try {
      const result = await humFetch(binCountPath(siteId, bin.id), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...request,
          quantity,
          reason: reason.trim(),
          balance_version: balanceVersion,
        }),
      });
      const body = await result.json();
      if (!active.current) return;
      if (result.ok) {
        onSaved(binCountResult(body, request.id) === "awaiting_approval");
      } else if (result.status === 401) {
        onSignedOut();
      } else if (result.status >= 400 && result.status < 500) {
        setRefused(true);
        setMessage(body?.outcome === "recount" ? words.recount : words.blocked);
      } else {
        setMessage(words.failed);
      }
    } catch {
      if (active.current) setMessage(words.failed);
    } finally {
      inFlight.current = false;
      if (active.current) setSaving(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className={
        assignmentId
          ? "parts-dialog guest-bin-assignment-dialog"
          : "parts-dialog"
      }
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <h2 id={title} className="hum-type-title-section">
        {words.action}
      </h2>
      <div className="count-identity">
        <strong>{bin.bin_name}</strong>
        <div>
          <b>{part}</b>
          <p>
            {siteName} · {bin.storeroom_name}
          </p>
        </div>
      </div>
      <form className="parts-form" noValidate onSubmit={submit}>
        <div className="hum-field">
          <label htmlFor={qtyId}>{words.quantity}</label>
          <InputGroup>
            <InputGroupInput
              id={qtyId}
              ref={field}
              aria-invalid={touched && !countQuantityValid(quantity)}
              aria-describedby={`${qtyId}-hint`}
              placeholder={shelf.quantityHint}
              required
              inputMode="decimal"
              readOnly={attempt !== undefined}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
            {unit && (
              <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>
            )}
          </InputGroup>
          {touched && !countQuantityValid(quantity) ? (
            <p id={`${qtyId}-hint`} className="parts-field-error" role="alert">
              {shelf.quantityError}
            </p>
          ) : null}
        </div>
        <label className="parts-field">
          {words.reason}
          <textarea
            ref={reasonField}
            aria-invalid={touched && !reason.trim()}
            required
            maxLength={500}
            readOnly={attempt !== undefined}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        {touched && !reason.trim() ? (
          <p className="parts-field-error" role="alert">
            {shelf.addReason}
          </p>
        ) : null}
        {message && (
          <p className="parts-field-error" role="alert">
            {message}
          </p>
        )}
        <div className="parts-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={onClose}
          >
            {partsCopy.addPartDialog.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={saving || !online || refused}
          >
            {saving ? partsCopy.addPartDialog.saving : words.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
