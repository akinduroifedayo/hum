import { t } from "@hum/i18n/web";
import {
  type PmAfterSave as Outcome,
  type PmOpenOrder,
  type PmRowOpenOrder,
  pmApplyBody,
  pmApplyRefusal,
  pmPointsText,
  pmSavedOrderText,
  workOrderStatusLabels,
} from "@hum/session";
import { useState } from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { pmApplyRefusalText } from "../pm-contents-model.ts";
import { pointFormat } from "../pm-meter-copy.ts";
import type { createPmsApi, PmDetail } from "../pms-api.ts";
import { Icon } from "../shell/Icon.tsx";

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];

/** `PM saved` / `WO-1240 stays open and keeps its due reading, 14,520 hr.`, for an order with a due reading. */
function SavedNote({
  order,
  today,
  unit,
}: {
  order: PmOpenOrder | PmRowOpenOrder;
  today: string;
  unit: string;
}) {
  const text =
    "due_reading" in order && order.due_reading !== null
      ? pmSavedOrderText(order, pointFormat(today, unit))
      : null;
  if (!text) return null;
  return (
    <div className="pm-form-note" role="note">
      <Icon id="reading" size={16} />
      <p>
        <strong>{text.title}. </strong>
        {text.body}
      </p>
    </div>
  );
}

function OrderCard({
  order,
  line,
}: {
  order: PmOpenOrder | PmRowOpenOrder;
  line: string;
}) {
  const code = order.code ?? t("web.pms.openOrder");
  return (
    <div className="pm-order-card">
      <Icon id="work-order" size={16} />
      <div>
        <p className="pm-order-title">
          {order.status
            ? t("web.pm-contents.orderLine", {
                code,
                status: workOrderStatusLabels[order.status],
              })
            : code}
        </p>
        <p className="pm-meta">{line}</p>
      </div>
    </div>
  );
}

/**
 * What follows `Save PM` when the PM has an open work order (DESIGN.md, Apply
 * to this PM's one eligible order): ask a Planner whether to update it, or
 * say why it keeps its version. `Keep current version` is the default. If
 * Hum refuses the update, the reason shows with the version the order has.
 */
export function PmAfterSave({
  outcome,
  api,
  siteId,
  pmId,
  online,
  today,
  unit = "",
  onApplied,
  onRefreshed,
  onSignedOut,
  onClose,
}: {
  outcome: Exclude<Outcome, { kind: "none" }>;
  api: ReturnType<typeof createPmsApi>;
  siteId: string;
  pmId: string;
  online: boolean;
  today: string;
  /** The PM's meter unit, for an order due at a reading. */
  unit?: string;
  onApplied: (detail: PmDetail) => void;
  onRefreshed: (detail: PmDetail) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{
    text: string;
    now?: PmRowOpenOrder | null;
  } | null>(null);
  // `afterSaved` passes a meter-only order on, with no day.
  const order: PmOpenOrder | PmRowOpenOrder = outcome.order;
  const code = order.code ?? t("web.pms.openOrder");
  const due = pmPointsText(order, pointFormat(today, unit)) ?? "";

  async function update() {
    if (outcome.kind !== "ask" || busy || !online) return;
    setBusy(true);
    const result = await api.apply(siteId, pmId, pmApplyBody(outcome));
    if (result.ok) {
      setBusy(false);
      onApplied(result.value);
      return;
    }
    if (SIGNED_OUT.includes(result.error.error)) {
      setBusy(false);
      onSignedOut();
      return;
    }
    const text = pmApplyRefusalText(pmApplyRefusal(result.error.error), code);
    setRefused({ text });
    const current = await api.detail(siteId, pmId);
    setBusy(false);
    if (current.ok) {
      onRefreshed(current.value);
      setRefused({ text, now: current.value.open });
    } else setRefused({ text, now: null });
  }

  if (outcome.kind !== "ask")
    return (
      <Modal
        width={480}
        title={t("web.pm-contents.keepsTitle")}
        intro={
          outcome.kind === "started"
            ? t("web.pm-contents.keepsStarted")
            : t("web.pm-contents.keepsNotAllowed")
        }
        busy={false}
        onClose={onClose}
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
        }}
        body={
          <>
            <OrderCard
              order={order}
              line={
                outcome.keeps === null
                  ? t("web.pm-contents.keepsLineNone", { date: due })
                  : t("web.pm-contents.keepsLine", {
                      number: outcome.keeps,
                      date: due,
                    })
              }
            />
            <SavedNote order={order} today={today} unit={unit} />
          </>
        }
        note={null}
        actions={
          <button
            type="submit"
            className="hum-btn hum-btn--secondary"
            // biome-ignore lint/a11y/noAutofocus: the dialog's one action
            autoFocus
          >
            {t("web.pm-contents.done")}
          </button>
        }
      />
    );

  const now = refused?.now;
  return (
    <Modal
      width={480}
      title={t("web.pm-contents.askTitle")}
      intro={
        outcome.from === null
          ? t("web.pm-contents.askBodyNew", { to: outcome.to })
          : t("web.pm-contents.askBody", {
              from: outcome.from,
              to: outcome.to,
            })
      }
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (!refused) void update();
      }}
      body={
        <>
          <OrderCard
            order={order}
            line={
              outcome.from === null
                ? t("web.pm-contents.orderMoveNew", {
                    to: outcome.to,
                    date: due,
                  })
                : t("web.pm-contents.orderMove", {
                    from: outcome.from,
                    to: outcome.to,
                    date: due,
                  })
            }
          />
          <SavedNote order={order} today={today} unit={unit} />
          {refused ? (
            <div className="pm-form-note is-alert" role="alert">
              <Icon id="alert" size={16} />
              <div>
                <p>{refused.text}</p>
                {now === undefined ? (
                  <p>{t("web.pm-contents.checking")}</p>
                ) : now === null ? (
                  <p>{t("web.pm-contents.noOpenOrderNow")}</p>
                ) : now.version !== null ? (
                  <p>
                    {t("web.pm-contents.carriesNow", {
                      code: now.code ?? code,
                      number: now.version,
                    })}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      }
      note={!online && !refused ? t("web.pm-contents.applyOffline") : null}
      actions={
        refused ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("web.pm-contents.done")}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={onClose}
              // biome-ignore lint/a11y/noAutofocus: keeping the version is the default
              autoFocus
            >
              {t("web.pm-contents.keepVersion")}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={busy || undefined}
              disabled={busy || !online}
            >
              {busy
                ? t("web.pm-contents.updating")
                : t("web.pm-contents.updateOrder")}
            </button>
          </>
        )
      }
    />
  );
}
