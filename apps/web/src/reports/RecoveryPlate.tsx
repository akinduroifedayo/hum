import { t } from "@hum/i18n/web";
import type { PmRecoveryRow } from "@hum/session";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/item.tsx";
import { pmComplianceOfflineText } from "../pm-compliance-copy.ts";
import { pmRecoveryIcons } from "../pm-compliance-model.ts";
import {
  pmRecoveryMeta,
  pmRecoveryMissingText,
  pmRecoveryStatusText,
} from "../pm-recovery-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import type { PmCompliance } from "./usePmCompliance.ts";

export function RecoveryPlate({
  recovery,
  online,
  timeZone,
  onOpenOrder,
  onOpenPm,
}: {
  recovery: PmCompliance["recovery"];
  online: boolean;
  timeZone: string;
  onOpenOrder: ((id: string) => void) | undefined;
  onOpenPm: (id: string) => void;
}) {
  const { saved, failed, busy, reload } = recovery;
  const rows = saved?.value.rows;
  return (
    <section className="pmc-plate wash-card">
      <header className="pmc-plate-head">
        <h2 className="hum-type-title-section">{t("web.pm-recovery.title")}</h2>
        <p className="pmc-note">{t("web.pm-recovery.note")}</p>
      </header>
      {saved && !online ? (
        <p className="pmc-offline pmc-cycles-none" role="status">
          <Icon id="wifi-off" size={14} />
          <span>{pmComplianceOfflineText(saved.at, timeZone)}</span>
        </p>
      ) : null}
      {(failed && online) || (!saved && !online) ? (
        <LoadFailed
          className="pmc-failed"
          title={t("web.pm-recovery.failed")}
          body={
            online
              ? t("web.pm-recovery.failedBody")
              : t("web.pm-recovery.offlineBody")
          }
          offline={!online}
          onRetry={reload}
          busy={busy}
        />
      ) : null}
      {rows?.length === 0 ? (
        <p className="pmc-cycles-none">{t("web.pm-recovery.none")}</p>
      ) : rows ? (
        <ItemGroup className="pmc-cycle-rows">
          {rows.map((row) => (
            <RecoveryRow
              key={row.work_order.id}
              row={row}
              onOpenOrder={onOpenOrder}
              onOpenPm={onOpenPm}
            />
          ))}
        </ItemGroup>
      ) : online && !failed ? (
        <div className="pmc-skeleton">
          <SkeletonLines rows={3} label={t("web.pm-recovery.loading")} />
        </div>
      ) : null}
    </section>
  );
}

function RecoveryRow({
  row,
  onOpenOrder,
  onOpenPm,
}: {
  row: PmRecoveryRow;
  onOpenOrder: ((id: string) => void) | undefined;
  onOpenPm: (id: string) => void;
}) {
  const { pm, work_order: order } = row;
  const missing = pmRecoveryMissingText(row);
  return (
    <Item className="pmc-cycle-record">
      <button
        type="button"
        className="pmc-cycle"
        onClick={() => onOpenPm(pm.id)}
      >
        <ItemContent>
          <span className="pmc-off-title">
            <ItemTitle className="hum-type-row-title">
              {pm.name ?? pm.number}
            </ItemTitle>
            {pm.number ? <span className="pmc-code">{pm.number}</span> : null}
          </span>
          <ItemDescription className="pmc-meta">
            {pmRecoveryMeta(row)}
          </ItemDescription>
          <span className="pmc-cycle-status">
            <Icon id={pmRecoveryIcons[row.status ?? "unknown"]} size={14} />
            <span>{pmRecoveryStatusText(row)}</span>
          </span>
          {missing ? <span className="pmc-cycle-extra">{missing}</span> : null}
        </ItemContent>
        <Icon id="chevron-right" size={15} />
      </button>
      {onOpenOrder && order.number ? (
        <ItemActions>
          <button
            type="button"
            className="hum-btn hum-btn--secondary pmc-order-link"
            aria-label={t("web.pm-compliance.sheet.openOrder", {
              code: order.number,
            })}
            onClick={() => onOpenOrder(order.id)}
          >
            <Icon id="work-order" size={15} /> {order.number}
          </button>
        </ItemActions>
      ) : null}
    </Item>
  );
}
