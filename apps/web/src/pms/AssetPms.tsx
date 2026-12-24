import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  type AssetType,
  assetPmDetail,
  assetPmSwitchLabel,
  assetPms,
  defaultPmText,
  type PmRow,
  type PmSwitchMove,
  pmSwitchLabel,
  pmSwitchOffer,
  siteToday,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/badge.tsx";
import { defaultPmsCopy as copy } from "../default-pms-copy.ts";
import { readingText } from "../meters-copy.ts";
import { switchedText } from "../pm-meter-copy.ts";
import { stateText } from "../pms-copy.ts";
import { pmDueOf, pmRowView, stateChips } from "../pms-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import "../default-pms.css";
import { SwitchDialog } from "./PmSwitch.tsx";
import type { usePms } from "./usePms.ts";

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; pms: PmRow[] };

export function AssetPms({
  asset,
  types,
  pms,
  timeZone,
  notify,
  onOpenPm,
  onNewPm,
  onViewDefaults,
  onOpenWorkOrder,
}: {
  asset: AssetRow;
  types: ReadonlyMap<string, AssetType>;
  pms: ReturnType<typeof usePms>;
  timeZone: string;
  notify: (message: string, done?: boolean) => void;
  onOpenPm: (id: string) => void;
  onNewPm: (assetId: string) => void;
  onViewDefaults: (typeId: string) => void;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { api, siteId, online, may } = pms;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [switching, setSwitching] = useState<{
    move: PmSwitchMove;
    pm: PmRow;
  } | null>(null);
  const today = siteToday(new Date(), timeZone);
  const sectionRef = useRef<HTMLElement>(null);
  const onSignedOut = useRef(pms.onSignedOut);
  onSignedOut.current = pms.onSignedOut;

  useEffect(() => {
    if (!may.read) return;
    let live = true;
    void api.list(siteId).then((result) => {
      if (!live) return;
      if (result.ok) return setLoad({ kind: "loaded", pms: result.value });
      if (SIGNED_OUT.includes(result.error.error)) onSignedOut.current();
      setLoad((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
    });
    return () => {
      live = false;
    };
  }, [api, siteId, may.read, online, tries]);

  if (!may.read) return null;
  const reload = () => setTries((n) => n + 1);
  const closeSwitch = (pmId: string) => {
    setSwitching(null);
    requestAnimationFrame(() =>
      sectionRef.current
        ?.querySelector<HTMLElement>(`[data-apm-row="${pmId}"]`)
        ?.focus(),
    );
  };
  const headId = `asset-pms-${asset.id}`;

  if (load.kind === "failed")
    return (
      <section className="asset-section" aria-labelledby={headId}>
        <div className="asset-section-title">
          <h2 id={headId} className="hum-type-title-section">
            {copy.assetHeading()}
          </h2>
        </div>
        <div className="at-banner" role="alert">
          <Icon id="alert" size={18} />
          <div>
            <p className="at-banner-title">{copy.assetLoadFailed()}</p>
            <p>{statesCopy.serverBody}</p>
          </div>
          <TryAgain onClick={reload} />
        </div>
      </section>
    );

  const mine =
    load.kind === "loaded"
      ? assetPms(load.pms, asset.id, [...types.values()])
      : null;
  const copiedFrom = mine?.copiedFrom ?? null;
  const maySwitch = may.build && online;

  return (
    <section
      ref={sectionRef}
      className="asset-section apm-section"
      aria-labelledby={headId}
      aria-busy={load.kind === "loading" || undefined}
    >
      <div className="asset-section-title apm-head">
        <h2 id={headId} className="hum-type-title-section">
          {copy.assetHeading()}{" "}
          {mine ? <span className="at-count">{mine.rows.length}</span> : null}
        </h2>
        {may.build ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => onNewPm(asset.id)}
          >
            <Icon id="plus" size={14} />
            {copy.newPm()}
          </button>
        ) : null}
      </div>
      {mine === null ? (
        <div className="dpm-skeleton-row" aria-hidden="true">
          <span className="hum-skeleton" style={{ width: 220 }} />
          <span className="hum-skeleton" style={{ width: 300 }} />
        </div>
      ) : (
        <>
          {copiedFrom ? (
            <div className="asset-pm-origin">
              <details>
                <summary>
                  {mine.sharedSource ??
                    t("web.assets.copiedPm", { type: copiedFrom.name })}
                </summary>
                <p className="at-section-note">
                  {defaultPmText.assetIntro(copiedFrom.name, { phone: false })}
                </p>
                <p className="dpm-starting">
                  {defaultPmText.assetStartingPoints({ mayBuild: may.build })}
                </p>
              </details>
              {types.has(copiedFrom.id) ? (
                <button
                  type="button"
                  className="at-link apm-defaults"
                  onClick={() => onViewDefaults(copiedFrom.id)}
                >
                  {defaultPmText.viewDefaults(copiedFrom.name)}
                </button>
              ) : null}
            </div>
          ) : null}
          {mine.rows.length === 0 && !mine.frequentCheck ? (
            <p className="asset-empty">{copy.assetNone()}</p>
          ) : (
            <ul className="dpm-rows">
              {mine.rows.map((pm) => {
                const view = pmRowView(pm);
                const chip = stateChips[view.state];
                const move = pmSwitchOffer(view, may, online);
                return (
                  <li key={pm.id} className="dpm-row apm-row">
                    <button
                      type="button"
                      className="dpm-row-open"
                      data-apm-row={pm.id}
                      onClick={() => onOpenPm(pm.id)}
                    >
                      <span className="apm-row-top">
                        {pm.code ? (
                          <span className="apm-code">{pm.code}</span>
                        ) : null}
                        <span className="dpm-row-title">{pm.title}</span>
                        <Badge color={chip.color} icon={chip.icon}>
                          {stateText(view.state)}
                        </Badge>
                      </span>
                      <span className="dpm-row-line">
                        {assetPmDetail(pm, pmDueOf(pm, new Date(), today), {
                          today,
                          reading: readingText,
                          sharedSource: mine.sharedSource,
                        })}
                      </span>
                    </button>
                    {move ? (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary apm-switch"
                        aria-label={assetPmSwitchLabel(move, pm)}
                        onClick={() => setSwitching({ move, pm })}
                      >
                        {pmSwitchLabel(move)}
                      </button>
                    ) : null}
                  </li>
                );
              })}
              {mine.frequentCheck ? (
                <li className="dpm-row dpm-frequent">
                  <Icon id="info" size={16} />
                  <span>{defaultPmText.frequentCheck()}</span>
                </li>
              ) : null}
            </ul>
          )}
          {copiedFrom ? (
            <p className="dpm-foot">
              {defaultPmText.assetFoot(mine.on, mine.off, { maySwitch })}
            </p>
          ) : null}
        </>
      )}
      {switching ? (
        <SwitchDialog
          move={switching.move}
          view={pmRowView(switching.pm)}
          today={today}
          online={online}
          send={(reason) =>
            switching.move === "off"
              ? api.switchOff(siteId, switching.pm.id, reason)
              : api.switchOn(siteId, switching.pm.id)
          }
          read={() => api.detail(siteId, switching.pm.id)}
          onDone={(next) => {
            const move = switching.move;
            closeSwitch(switching.pm.id);
            reload();
            notify(switchedText(move, next, today));
          }}
          onRead={reload}
          onLeft={(answer) => {
            closeSwitch(switching.pm.id);
            if (answer.kind === "signed_out") return pms.onSignedOut();
            if (answer.role) pms.deny("build");
            reload();
          }}
          onOpenWorkOrder={onOpenWorkOrder}
          onClose={() => closeSwitch(switching.pm.id)}
        />
      ) : null}
    </section>
  );
}
