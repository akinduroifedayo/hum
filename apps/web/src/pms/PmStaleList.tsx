import { t } from "@hum/i18n/web";
import {
  type PmRow,
  type PmStaleRow,
  pmNamed,
  pmStaleRows,
  pmStaleText,
  siteToday,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/badge.tsx";
import { lookIsNext } from "../look.ts";
import { pmRowOf } from "../pm-state-model.ts";
import { isRouteDetail, type PmAnswer, type PmDetail } from "../pms-api.ts";
import { stateText } from "../pms-copy.ts";
import { pmDayText, stateChips } from "../pms-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView } from "../shell/States.tsx";
import { PmListMissing, PmListNotes } from "./PmListStates.tsx";
import { PmControlDialog } from "./PmSwitch.tsx";
import type { Pms } from "./usePms.ts";

function StaleRow({
  row: { pm, state, action },
  today,
  onOpenPm,
  onOpenWorkOrder,
  onRaise,
}: {
  row: PmStaleRow;
  today: string;
  onOpenPm: (id: string) => void;
  onOpenWorkOrder: (id: string) => void;
  onRaise: (pm: PmRow) => void;
}) {
  const chip = stateChips[state];
  return (
    <li className="pm-stale-row">
      <div className="pm-stale-main">
        <button
          type="button"
          className="pm-row-open"
          title={lookIsNext() ? pm.title : undefined}
          onClick={() => onOpenPm(pm.id)}
        >
          <span className="pm-row-title">{pm.title}</span>
          {pm.code ? <span className="hum-tag-id">{pm.code}</span> : null}
        </button>
        <p className="pm-stale-facts">
          {pm.asset_name ? <span>{pm.asset_name}</span> : null}
          {pm.asset_code ? (
            <span className="hum-tag-id">{pm.asset_code}</span>
          ) : null}
          {pm.last_completed_on ? (
            <span>
              {pmStaleText.lastDone(pmDayText(pm.last_completed_on, today))}
            </span>
          ) : null}
        </p>
      </div>
      <div className="pm-stale-end">
        {state === "on" ? null : (
          <Badge color={chip.color} icon={chip.icon}>
            {stateText(state)}
          </Badge>
        )}
        {action.kind === "open_order" ? (
          <button
            type="button"
            className="audit-link"
            onClick={() => onOpenWorkOrder(action.order.id)}
          >
            {action.order.code
              ? pmStaleText.openOrder(action.order.code)
              : pmStaleText.openOrderNoCode()}
          </button>
        ) : action.kind === "raise" ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={pmStaleText.raiseFor(pmNamed(pm))}
            onClick={() => onRaise(pm)}
          >
            {pmStaleText.raise()}
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function PmStaleList({
  pms,
  siteName,
  timeZone,
  onOpenWorkOrder,
}: {
  pms: Pms;
  siteName: string;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const today = siteToday(new Date(), timeZone);
  const [raising, setRaising] = useState<PmRow | null>(null);
  const [raised, setRaised] = useState<PmDetail["open"]>(null);
  const saved = pms.list.saved?.value ?? null;
  const rows =
    saved && pmStaleRows(saved, { may: pms.may, online: pms.online });

  const put = (detail: PmAnswer) => {
    if (!saved || isRouteDetail(detail)) return;
    const row = pmRowOf(detail);
    pms.list.put(saved.map((pm) => (pm.id === row.id ? row : pm)));
    pms.list.reload();
  };
  const close = () => {
    setRaising(null);
    heading.current?.focus();
  };

  return (
    <main className="shell-sheet pm-list-sheet is-washed">
      <header className="pm-list-head">
        <div>
          <ol className="sheet-crumbs is-chevron at-crumbs pm-crumbs pm-stale-crumbs">
            <li>
              <button type="button" className="at-crumb" onClick={pms.openList}>
                {t("web.pms.title")}
              </button>
            </li>
            <li aria-current="page">{pmStaleText.entry()}</li>
          </ol>
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {pmStaleText.title()}
          </h1>
          <p className="pm-list-site">{siteName}</p>
        </div>
      </header>
      {rows === null ? (
        <PmListMissing pms={pms} />
      ) : (
        <>
          {raised ? (
            <div className="pm-state-note pm-stale-raised" role="status">
              <Icon id="check-circle" size={16} />
              <div>
                <p>{pmStaleText.raised(raised.code)}</p>
                <button
                  type="button"
                  className="audit-link"
                  onClick={() => onOpenWorkOrder(raised.id)}
                >
                  {raised.code
                    ? pmStaleText.openOrder(raised.code)
                    : pmStaleText.openOrderNoCode()}
                </button>
              </div>
            </div>
          ) : null}
          {rows.length === 0 ? (
            <>
              <PmListNotes pms={pms} timeZone={timeZone} />
              <EmptyView
                className="pm-empty"
                title={pmStaleText.emptyTitle()}
                body={pmStaleText.emptyBody()}
                actions={
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={pms.openList}
                  >
                    {pmStaleText.back()}
                  </button>
                }
              />
            </>
          ) : (
            <>
              <p className="pm-stale-intro">{pmStaleText.intro()}</p>
              <div className="pm-table-wrap wash-card">
                <PmListNotes pms={pms} timeZone={timeZone} />
                <ul className="pm-stale-rows">
                  {rows.map((row) => (
                    <StaleRow
                      key={row.pm.id}
                      row={row}
                      today={today}
                      onOpenPm={pms.openPm}
                      onOpenWorkOrder={onOpenWorkOrder}
                      onRaise={(pm) => {
                        setRaised(null);
                        setRaising(pm);
                      }}
                    />
                  ))}
                </ul>
              </div>
            </>
          )}
        </>
      )}
      {raising ? (
        <PmControlDialog
          control="raise"
          pm={raising}
          words={{
            title: pmStaleText.raiseTitle(),
            body: [pmStaleText.raiseBody()],
          }}
          submitLabel={pmStaleText.raise()}
          online={pms.online}
          send={() => pms.api.raise(pms.siteId, raising.id)}
          read={() => pms.api.detail(pms.siteId, raising.id)}
          onDone={(detail) => {
            put(detail);
            setRaised(detail.open);
            close();
          }}
          onRead={put}
          onLeft={(answer) => {
            close();
            if (answer.kind === "signed_out") return pms.onSignedOut();
            if (answer.role) pms.deny("apply");
            pms.list.reload();
          }}
          onOpenWorkOrder={onOpenWorkOrder}
          onClose={close}
        />
      ) : null}
    </main>
  );
}
