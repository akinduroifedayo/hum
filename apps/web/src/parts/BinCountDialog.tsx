import {
  binCountPath,
  binCountResult,
  countQuantityValid,
  type PartBinView,
  countRegisterWords as shelf,
} from "@hum/session";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { humFetch } from "../api-call.ts";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { partsCopy } from "../parts-copy.ts";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

export function BinCountDialog({
  siteId,
  siteName,
  part,
  unit,
  bin,
  balanceVersion,
  assignmentId,
  online,
  send,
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
  /** For a page that can lose the count while this is open: `begin` may stop a
   *  send, and `end` hears that it is over, with what a refusal said. */
  send?: { begin: () => boolean; end: (refusal: string | null) => void };
  onClose: () => void;
  onSaved: (queued: boolean) => void;
  onSignedOut: () => void;
}) {
  const words = partsCopy.binCount;
  const active = useRef(true);
  const inFlight = useRef(false);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [attempt, setAttempt] = useState<{ id: string; counted_at: string }>();
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const [message, setMessage] = useState("");
  const now = {
    ...(countQuantityValid(quantity) ? {} : { quantity: shelf.quantityError }),
    ...(reason.trim() ? {} : { reason: shelf.addReason }),
  };
  const check = useFieldCheck(now);
  const leaving = useLeaveAsk({
    dirty: !refused && (quantity !== "" || reason !== ""),
    onClose,
  });
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!online || inFlight.current || refused) return;
    check.askAll();
    if (Object.keys(now).length > 0) return;
    if (send && !send.begin()) return;
    inFlight.current = true;
    let refusal: string | null = null;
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
        refusal = body?.outcome === "recount" ? words.recount : words.blocked;
        setMessage(refusal);
      } else {
        setMessage(words.failed);
      }
    } catch {
      if (active.current) setMessage(words.failed);
    } finally {
      inFlight.current = false;
      if (active.current) setSaving(false);
      send?.end(refusal);
    }
  }

  return (
    <>
      <Modal
        width={480}
        title={words.action}
        intro=""
        busy={saving}
        onClose={leaving.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            <div className="count-identity">
              <strong>{bin.bin_name}</strong>
              <div>
                <b>{part}</b>
                <p>
                  {siteName} · {bin.storeroom_name}
                </p>
              </div>
            </div>
            <Row label={words.quantity} error={check.problems.quantity ?? null}>
              {(control) => (
                <InputGroup>
                  <InputGroupInput
                    {...control}
                    placeholder={shelf.quantityHint}
                    required
                    inputMode="decimal"
                    disabled={saving}
                    readOnly={attempt !== undefined}
                    value={quantity}
                    onChange={(event) => setQuantity(event.target.value)}
                    onBlur={(event) => check.leave("quantity", event, quantity)}
                  />
                  {unit && (
                    <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>
                  )}
                </InputGroup>
              )}
            </Row>
            <Row label={words.reason} error={check.problems.reason ?? null}>
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input at-input"
                  rows={3}
                  required
                  maxLength={500}
                  disabled={saving}
                  readOnly={attempt !== undefined}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  onBlur={(event) => check.leave("reason", event, reason)}
                />
              )}
            </Row>
            {message ? (
              <p className="hum-field-error" role="alert">
                {message}
              </p>
            ) : null}
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={saving}
              label={partsCopy.addPartDialog.cancel}
              onClick={leaving.close}
            />
            <Primary
              busy={saving}
              online={online}
              disabled={refused}
              label={words.save}
              busyLabel={partsCopy.addPartDialog.saving}
            />
          </>
        }
      />
      {leaving.question}
    </>
  );
}
