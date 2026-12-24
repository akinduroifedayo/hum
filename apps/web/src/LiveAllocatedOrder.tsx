import { t } from "@hum/i18n/web";
import {
  type AllocatedOrderDraft,
  type AllocatedRevision,
  allocatedLineName,
  allocatedOrdersPath,
  allocatedReceiptOrder,
  allocatedRevisionInput,
  directPurchaseCopy,
  type PurchaseDecision,
  parseAllocatedOrder,
  parseAllocatedRevision,
  purchasePackLine,
  purchaseServiceDatePath,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { DateField } from "@/date-field.tsx";
import { Select } from "@/select.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { PurchaseBadge } from "./PurchaseBadge.tsx";
import { PurchaseDispatchEntry } from "./PurchaseDispatchEntry.tsx";
import { PurchaseReceiving } from "./PurchaseReceiving.tsx";
import {
  PurchaseFacts,
  PurchaseFoot,
  PurchaseHead,
  PurchaseJobs,
  PurchaseLines,
  PurchasePanel,
  PurchaseQuantityFacts,
  PurchaseReadNote,
  PurchaseWarning,
  PurchaseWorkLink,
} from "./PurchaseRecordParts.tsx";
import { usePurchaseRead } from "./purchase-read.ts";
import {
  purchaseDay,
  purchaseDecisionNote,
  purchaseLine,
  purchaseOrderTotal,
  purchaseQuantities,
} from "./purchase-record.ts";
import { ServiceVendorDate } from "./ServiceVendorDate.tsx";
import { changed } from "./shell/field-check.ts";
import { useLeaveAsk } from "./shell/useLeaveAsk.tsx";

const call = createCaller(humFetch, () => null);

export function LiveAllocatedOrder({
  site,
  zone,
  id,
  siteCurrency,
  online,
  close,
  onSaved,
  onReceiving,
  onOpenRequest,
  onOpenJob,
}: {
  site: string;
  zone: string;
  id: string;
  siteCurrency: string;
  online: boolean;
  close: () => void;
  onSaved: () => void;
  onReceiving?: (() => void) | undefined;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const path = `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}`;
  const read = usePurchaseRead(path, parseAllocatedOrder, { site, id, online });
  const { value: record, hold, problem, reload } = read;
  const [receiptRail, setReceiptRail] = useState<HTMLElement | null>(null);
  const [reason, setReason] = useState("");
  const [opened, setOpened] = useState<AllocatedOrderDraft>();
  const [draft, setDraft] = useState<AllocatedOrderDraft>();
  const [review, setReview] = useState<AllocatedRevision>();
  const [editFailed, setEditFailed] = useState(false);
  const [decisionFailed, setDecisionFailed] = useState(false);
  const changeDraft = (value: AllocatedOrderDraft | undefined) => {
    setDraft(value);
    setReview(undefined);
    setEditFailed(false);
  };
  const dirty = !!draft && !!opened && changed(draft, opened);
  const cancel = useLeaveAsk({ dirty, onClose: () => changeDraft(undefined) });
  const back = useLeaveAsk({ dirty, onClose: close });
  const editable = record ? record.can_edit : problem !== "refused";
  useEffect(() => {
    if (editable) return;
    setDraft(undefined);
    setReview(undefined);
    setEditFailed(false);
  }, [editable]);
  const [busy, setBusy] = useState<PurchaseDecision | "revise">();
  const write = useRef<AbortController | null>(null);
  useEffect(() => () => write.current?.abort(), []);
  async function revise(save: boolean) {
    if (
      !draft ||
      !record?.can_edit ||
      hold ||
      write.current ||
      (save && !review)
    )
      return;
    const input = allocatedRevisionInput(draft, record.order.version);
    if (!input) return setEditFailed(true);
    const controller = new AbortController();
    write.current = controller;
    setBusy("revise");
    setEditFailed(false);
    let ok: boolean;
    const endpoint = `${path}/lines/${encodeURIComponent(draft.line)}`;
    if (save && review) {
      const answer = await call(
        endpoint,
        {
          method: "PATCH",
          signal: controller.signal,
          body: { ...input, review_token: review.token },
        },
        (body) => body,
      );
      ok = answer.ok;
    } else {
      const answer = await call(
        `${endpoint}/preview`,
        {
          method: "POST",
          signal: controller.signal,
          body: input,
        },
        parseAllocatedRevision,
      );
      ok = answer.ok;
      if (answer.ok && !controller.signal.aborted) setReview(answer.value);
    }
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(undefined);
    if (!ok) {
      setEditFailed(true);
      setReview(undefined);
      reload();
    } else if (save) {
      changeDraft(undefined);
      onSaved();
      reload();
    }
  }
  async function decide(decision: PurchaseDecision) {
    if (
      !record ||
      write.current ||
      hold ||
      !record.available_actions.includes(decision)
    )
      return;
    const controller = new AbortController();
    write.current = controller;
    setBusy(decision);
    setDecisionFailed(false);
    const result = await call(
      `${path}/decision`,
      {
        method: "POST",
        signal: controller.signal,
        body: {
          version: record.order.version,
          decision,
          reason: reason.trim() || null,
        },
      },
      (body) => body,
    );
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(undefined);
    setDecisionFailed(!result.ok);
    if (result.ok) onSaved();
    reload();
  }
  const lineName = (id: string) => allocatedLineName(record?.lines ?? [], id);
  const spinner = <span className="hum-spinner" aria-hidden="true" />;
  const checking = hold === "checking";
  const actions = record?.available_actions ?? [];
  const total = purchaseOrderTotal(record?.lines ?? []);
  const firstToReceive = record?.lines.find((line) => line.receiving?.enabled);
  const note =
    record &&
    purchaseDecisionNote({
      status: record.order.status,
      actions,
      siteCurrency,
      // Only a request in the site's currency can be split or amended, so the
      // lines are enough to tell.
      currencies: record.lines.map((line) => line.terms.currency),
    });
  const amendForm = record && draft && (
    <section className="purchase-part">
      <h3>{w.edit}</h3>
      <div className="purchase-panel-body">
        <div className="purchase-entry-row">
          <Row label={w.units}>
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                inputMode="numeric"
                disabled={!!busy}
                value={draft.units}
                onChange={(event) =>
                  changeDraft({ ...draft, units: event.currentTarget.value })
                }
              />
            )}
          </Row>
          <Row label={w.expected}>
            {(control) => (
              <DateField
                {...control}
                disabled={!!busy}
                value={draft.date}
                onChange={(event) =>
                  changeDraft({ ...draft, date: event.target.value })
                }
              />
            )}
          </Row>
          {record.vendors.length > 0 && (
            <Row label={w.vendor}>
              {(control) => (
                <Select
                  {...control}
                  disabled={!!busy}
                  value={draft.vendor}
                  onChange={(event) =>
                    changeDraft({
                      ...draft,
                      vendor: event.target.value,
                      date: "",
                    })
                  }
                >
                  <option value="">{record.vendor_name}</option>
                  {record.vendors.map((vendor) => (
                    <option key={vendor.id} value={vendor.id}>
                      {vendor.name}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
          )}
        </div>
        {review && (
          <PurchaseBadge state={review.preview.status}>
            {w[review.preview.status]}
          </PurchaseBadge>
        )}
      </div>
      {review && (
        <PurchaseLines
          unitsLabel={w.stockUnits}
          lines={review.preview.lines.map((line) => ({
            ...purchaseLine({
              id: line.id,
              part: lineName(line.id),
              currency: review.preview.currency,
              terms: line.terms,
            }),
            basis: `${w.units} ${line.assigned_units} · ${purchasePackLine(line.terms)} · ${w.expected} ${purchaseDay(line.terms.expected_date)}`,
          }))}
        />
      )}
      <PurchaseFoot
        inline
        note={
          editFailed && (
            <div role="alert">
              <PurchaseWarning>
                {t("web.purchases.changeFailed")}
              </PurchaseWarning>
            </div>
          )
        }
      >
        <button
          className="hum-btn hum-btn--secondary"
          type="button"
          disabled={!!busy}
          onClick={cancel.close}
        >
          {w.cancel}
        </button>
        <button
          className="hum-btn"
          type="button"
          disabled={!!busy || !!hold}
          aria-busy={busy === "revise" || checking || undefined}
          onClick={() => void revise(Boolean(review))}
        >
          {busy === "revise" && spinner}
          {review ? w.save : w.review}
        </button>
      </PurchaseFoot>
    </section>
  );
  const dispatch = record?.dispatch;
  return (
    <div className="purchase-record" aria-busy={!!busy || undefined}>
      <div className="purchase-scroll">
        <section className="parts-detail-pane purchase-detail">
          <PurchaseHead
            back={
              <button
                className="purchase-back"
                type="button"
                disabled={busy === "revise"}
                onClick={back.close}
              >
                {w.back}
              </button>
            }
            title={
              <h2>
                {record?.order.code && (
                  <span className="sr-only">{record.order.code} · </span>
                )}
                {record?.vendor_name ?? w.order}
              </h2>
            }
            total={total?.total}
            currency={total?.currency}
          >
            {record && (
              <>
                {record.order.code && (
                  <span className="wo-code">{record.order.code}</span>
                )}
                <PurchaseBadge state={record.order.status}>
                  {w[record.order.status]}
                </PurchaseBadge>
                <span>
                  {w.version} {record.order.version}
                </span>
              </>
            )}
          </PurchaseHead>
          <PurchaseReadNote online={online} read={read} />
          {record?.order.decision_reason && (
            <p className="purchase-reason">
              {w.decisionReason} · {record.order.decision_reason}
            </p>
          )}
          {record && (
            <PurchasePanel title={w.order}>
              <PurchaseLines
                unitsLabel={
                  record.lines.some((line) => line.destination)
                    ? w.units
                    : w.stockUnits
                }
                lines={record.lines.map((line) =>
                  purchaseLine({
                    id: line.id,
                    part: line.part_name ?? line.request_code ?? w.unknown,
                    unit: line.part_unit,
                    currency: line.terms.currency,
                    terms: line.terms,
                  }),
                )}
                total={total ? `${total.total} ${total.currency}` : undefined}
              />
            </PurchasePanel>
          )}
          {record?.lines.map((line) => {
            const kind = line.destination?.line_kind ?? "stock";
            const receipt = allocatedReceiptOrder(record, line);
            const quantities = receipt && purchaseQuantities(receipt);
            return (
              <PurchasePanel
                key={line.id}
                title={
                  <>
                    {line.request_code && (
                      <>
                        <span className="wo-code">{line.request_code}</span> ·{" "}
                      </>
                    )}
                    {line.part_name}
                  </>
                }
              >
                <PurchaseFacts
                  facts={[
                    line.destination
                      ? {
                          label: directPurchaseCopy.label(kind),
                          value: (
                            <PurchaseWorkLink
                              destination={line.destination}
                              onOpenJob={onOpenJob}
                            />
                          ),
                        }
                      : {
                          label: directPurchaseCopy.lineKind,
                          value: directPurchaseCopy.label(kind),
                        },
                    {
                      label: w.expected,
                      value: purchaseDay(line.terms.expected_date),
                    },
                  ]}
                />
                {quantities && (
                  <PurchaseQuantityFacts quantities={quantities} />
                )}
                {line.jobs.length > 0 && (
                  <section className="purchase-part">
                    <h3>{t("web.purchases.madeFor")}</h3>
                    <PurchaseJobs jobs={line.jobs} />
                  </section>
                )}
                {kind === "service" && (
                  <section className="purchase-part">
                    <h3>{directPurchaseCopy.vendorDate}</h3>
                    <ServiceVendorDate
                      key={line.service_date?.version ?? 0}
                      path={purchaseServiceDatePath(site, id, line.id)}
                      saved={line.service_date ?? null}
                      dispatched={record.order.status === "dispatched"}
                      editable={!!line.can_record_service_date}
                      hold={hold}
                      zone={zone}
                      refresh={reload}
                    />
                  </section>
                )}
                {line.receiving && (
                  <PurchaseReceiving
                    order={receipt}
                    allocationLine={line.id}
                    activitySlot={receiptRail}
                    filled={
                      line === firstToReceive && !actions.includes("approve")
                    }
                    hold={hold}
                    onOpenRequest={onOpenRequest}
                    onOpenJob={onOpenJob}
                    zone={zone}
                    refresh={() => {
                      reload();
                      onReceiving?.();
                    }}
                  />
                )}
                {record.can_edit && draft?.line === line.id && amendForm}
                {record.can_edit && !draft && (
                  <PurchaseFoot inline>
                    <button
                      className="hum-btn hum-btn--secondary"
                      type="button"
                      disabled={!!hold}
                      aria-busy={checking || undefined}
                      onClick={() => {
                        const start = {
                          line: line.id,
                          units: String(line.assigned_units),
                          date: line.terms.expected_date ?? "",
                          vendor: "",
                        };
                        setOpened(start);
                        changeDraft(start);
                      }}
                    >
                      {w.edit}
                    </button>
                  </PurchaseFoot>
                )}
              </PurchasePanel>
            );
          })}
        </section>
        {(record?.lines.some((line) => line.receiving) ||
          Boolean(dispatch)) && (
          <aside
            className="purchase-activity"
            aria-label={w.activity}
            ref={setReceiptRail}
          >
            <h2>{w.activity}</h2>
            {dispatch && (
              <PurchaseDispatchEntry dispatch={dispatch} zone={zone} />
            )}
          </aside>
        )}
      </div>
      {(actions.length > 0 || decisionFailed || note) && (
        <PurchaseFoot
          note={
            <>
              {decisionFailed && (
                <div role="alert">
                  <PurchaseWarning>{w.sendAgain}</PurchaseWarning>
                </div>
              )}
              {actions.length > 0 && total && (
                <p>
                  {w.total} ·{" "}
                  <strong>
                    {total.total} {total.currency}
                  </strong>
                </p>
              )}
              {note && <p>{note}</p>}
              {actions.length > 0 && (
                <Row
                  label={w.decisionReason}
                  help={
                    actions.includes("reject") && !reason.trim()
                      ? t("web.purchases.rejectReason")
                      : null
                  }
                >
                  {(control) => (
                    <textarea
                      {...control}
                      className="hum-input at-input at-textarea"
                      rows={1}
                      value={reason}
                      maxLength={2000}
                      readOnly={!!busy}
                      onChange={(event) => setReason(event.currentTarget.value)}
                    />
                  )}
                </Row>
              )}
            </>
          }
        >
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              className={
                action === "approve" ? "hum-btn" : "hum-btn hum-btn--secondary"
              }
              disabled={
                !!busy || !!hold || (action === "reject" && !reason.trim())
              }
              aria-busy={
                busy === action ||
                (checking && (action === "approve" || !!reason.trim())) ||
                undefined
              }
              onClick={() => void decide(action)}
            >
              {busy === action && spinner}
              {w[action]}
            </button>
          ))}
        </PurchaseFoot>
      )}
      {cancel.question}
      {back.question}
    </div>
  );
}
