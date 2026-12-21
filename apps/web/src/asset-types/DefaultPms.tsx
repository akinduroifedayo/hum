import {
  type AssetType,
  type AssetTypeCommand,
  type DefaultPm,
  defaultPmFormText,
  defaultPmSchedule,
  defaultPmText,
  defaultPmTimingLine,
  showMore,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { MenuItem } from "@/menu.tsx";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import { formatDay } from "../asset-types-model.ts";
import { defaultPmsCopy as copy } from "../default-pms-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed } from "../shell/States.tsx";
import "../default-pms.css";
import {
  DefaultPmFormDialog,
  DefaultPmReadDialog,
  RemoveDefaultPmDialog,
} from "./DefaultPmDialog.tsx";
import {
  defaultPmMoves,
  defaultPmsFoot,
  focusAfterRemoval,
} from "./default-pms-model.ts";
import { RowMore } from "./RowMore.tsx";
import type { WriteOutcome } from "./useAssetTypes.ts";

type Open =
  | { kind: "add" }
  | { kind: "edit"; pm: DefaultPm }
  | { kind: "read"; pm: DefaultPm };

function PmTiming({ pm }: { pm: DefaultPm }) {
  const { interval, lead, steps } = defaultPmSchedule(pm);
  return (
    <span className="dpm-row-line" aria-hidden="true">
      <span>
        <Icon id="calendar" size={14} />
        {interval}
      </span>
      <span>
        <Icon id="clock" size={14} />
        {lead}
      </span>
      <span>
        <Icon id="checklist" size={14} />
        {steps}
      </span>
    </span>
  );
}

export function DefaultPms({
  type,
  organisation,
  timeZone,
  mayEdit,
  showControls,
  reachable,
  narrow,
  changed,
  send,
  change,
  notify,
  scrollTo = false,
  onScrolled,
  look,
  onRetry,
}: {
  type: AssetType;
  organisation: string;
  timeZone: string;
  mayEdit: boolean;
  showControls: boolean;
  reachable: boolean;
  narrow: boolean;
  changed: { at: string; by: string } | null;
  send: (command: AssetTypeCommand) => Promise<WriteOutcome>;
  change: (
    command: AssetTypeCommand,
    what: string,
    toast: string | null,
  ) => Promise<WriteOutcome>;
  notify: (message: string, done?: boolean) => void;
  scrollTo?: boolean;
  onScrolled?: () => void;
  look: "loading" | "failed" | "list";
  onRetry: () => void;
}) {
  const pms = type.defaultPms;
  const [shown, setShown] = useState(10);
  const [open, setOpen] = useState<Open | null>(null);
  const [removing, setRemoving] = useState<DefaultPm | null>(null);
  const [placed, setPlaced] = useState("");
  const sectionRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const headId = `at-default-pms-${type.id}`;

  useEffect(() => {
    if (!scrollTo) return;
    sectionRef.current?.scrollIntoView({ block: "start" });
    onScrolled?.();
  }, [scrollTo, onScrolled]);

  useEffect(() => {
    if (!showControls) setRemoving(null);
  }, [showControls]);

  const focusLater = (find: () => HTMLElement | null | undefined) =>
    requestAnimationFrame(() => find()?.focus());
  const moreOf = (id: string) =>
    sectionRef.current?.querySelector<HTMLElement>(`[data-dpm-more="${id}"]`);
  const rowOf = (id: string) =>
    sectionRef.current?.querySelector<HTMLElement>(`[data-dpm-row="${id}"]`);

  const keepPlace = () => {
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  };
  const goBack = () => {
    const back = returnTo.current;
    focusLater(() => (back?.isConnected ? back : addRef.current));
  };
  const show = (next: Open) => {
    keepPlace();
    setOpen(next);
  };
  const close = () => {
    setOpen(null);
    goBack();
  };
  // The narrow form stays open under the confirm, so keeping the PM keeps what was typed.
  const keep = () => {
    setRemoving(null);
    if (open === null) goBack();
  };

  const move = async (pm: DefaultPm, direction: "up" | "down") => {
    const outcome = await change(
      { kind: "move-default-pm", defaultPmId: pm.id, direction },
      pm.title,
      null,
    );
    focusLater(() => moreOf(pm.id));
    if (outcome.kind !== "saved") return;
    const now = outcome.detail.type.defaultPms;
    const at = now.findIndex((p) => p.id === pm.id);
    if (at >= 0)
      setPlaced(defaultPmFormText.placeIn(pm.title, at + 1, now.length));
  };

  const remove = async (pm: DefaultPm) => {
    const next = focusAfterRemoval(pms, pm.id);
    const outcome = await change(
      { kind: "remove-default-pm", defaultPmId: pm.id },
      pm.title,
      copy.toastRemoved(pm.title, type.name),
    );
    setRemoving(null);
    setOpen(null);
    if (outcome.kind === "saved")
      focusLater(() => (next.kind === "row" ? rowOf(next.id) : addRef.current));
    else focusLater(() => returnTo.current);
  };

  if (look === "loading") return <DefaultPmsSkeleton />;
  if (look === "failed")
    return (
      <section className="at-section dpm-section">
        <LoadFailed
          title={defaultPmFormText.loadFailedTitle()}
          body={defaultPmFormText.loadFailedBody(type.name)}
          onRetry={onRetry}
        />
      </section>
    );

  const list = showMore(pms, shown);

  return (
    <section
      ref={sectionRef}
      className="at-section dpm-section"
      aria-labelledby={headId}
    >
      <div className="at-section-head">
        <div>
          <h2 id={headId} className="hum-type-title-section">
            {defaultPmText.heading()}
            <span className="at-count">{words.number(pms.length)}</span>
          </h2>
          {pms.length > 0 ? (
            <>
              <p className="at-section-note">
                {defaultPmText.intro(type.name, { phone: false })}
              </p>
              <p className="dpm-starting">{defaultPmText.startingPoints()}</p>
            </>
          ) : null}
        </div>
        {showControls ? (
          <button
            ref={addRef}
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => show({ kind: "add" })}
          >
            <Icon id="plus" size={14} />
            {defaultPmFormText.saveAdd()}
          </button>
        ) : null}
      </div>
      {pms.length === 0 ? (
        <div className="dpm-empty">
          <p className="dpm-empty-title">{defaultPmText.emptyTitle()}</p>
          <p className="at-section-note">
            {defaultPmText.emptyBody(type.name, { mayEdit })}
          </p>
        </div>
      ) : null}
      {pms.length > 0 || type.frequentCheck ? (
        <ul className="dpm-rows">
          {list.visible.map((pm) => (
            <li key={pm.id} className="dpm-row">
              <button
                type="button"
                className="dpm-row-open"
                aria-description={defaultPmTimingLine(pm)}
                data-dpm-row={pm.id}
                onClick={() =>
                  show(
                    showControls ? { kind: "edit", pm } : { kind: "read", pm },
                  )
                }
              >
                <span className="dpm-row-title">{pm.title}</span>
                <PmTiming pm={pm} />
              </button>
              {showControls ? (
                <PmMenu
                  pm={pm}
                  moves={defaultPmMoves(pms, pm.id)}
                  onEdit={() => show({ kind: "edit", pm })}
                  onMove={(direction) => void move(pm, direction)}
                  onRemove={() => {
                    keepPlace();
                    setRemoving(pm);
                  }}
                />
              ) : null}
            </li>
          ))}
          {list.more > 0 ? (
            <li className="dpm-row is-more">
              <button
                type="button"
                className="at-link"
                onClick={() => setShown((n) => n + 10)}
              >
                {defaultPmText.showMore(list.more)}
              </button>
            </li>
          ) : null}
          {type.frequentCheck ? (
            <li className="dpm-row dpm-frequent">
              <Icon id="info" size={16} />
              <span>{defaultPmText.frequentCheck()}</span>
            </li>
          ) : null}
        </ul>
      ) : null}
      {pms.length > 0 ? (
        <p className="dpm-foot">
          {defaultPmsFoot(changed, (iso) => formatDay(iso, timeZone))}
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {placed}
      </p>
      {open?.kind === "add" || open?.kind === "edit" ? (
        <DefaultPmFormDialog
          key={open.kind === "edit" ? open.pm.id : "add"}
          type={type}
          organisation={organisation}
          pm={open.kind === "edit" ? open.pm : null}
          canSave={reachable}
          narrow={narrow}
          send={send}
          onSaved={(title, adding) => {
            notify(
              adding
                ? copy.toastAdded(title, type.name)
                : copy.toastSaved(title),
              true,
            );
            close();
          }}
          onRemove={setRemoving}
          onClose={close}
        />
      ) : open?.kind === "read" ? (
        <DefaultPmReadDialog
          type={type}
          organisation={organisation}
          pm={open.pm}
          onClose={close}
        />
      ) : null}
      {removing ? (
        <RemoveDefaultPmDialog
          type={type}
          organisation={organisation}
          pm={removing}
          online={reachable}
          onRemove={() => remove(removing)}
          onClose={keep}
        />
      ) : null}
    </section>
  );
}

function PmMenu({
  pm,
  moves,
  onEdit,
  onMove,
  onRemove,
}: {
  pm: DefaultPm;
  moves: { up: boolean; down: boolean };
  onEdit: () => void;
  onMove: (direction: "up" | "down") => void;
  onRemove: () => void;
}) {
  return (
    <RowMore
      label={defaultPmFormText.rowActions(pm.title)}
      data-dpm-more={pm.id}
    >
      <MenuItem id="edit" icon="pencil" onAction={onEdit}>
        {defaultPmFormText.edit()}
      </MenuItem>
      <MenuItem
        id="up"
        icon="arrow-up"
        isDisabled={!moves.up}
        onAction={() => onMove("up")}
      >
        {defaultPmFormText.moveUp()}
      </MenuItem>
      <MenuItem
        id="down"
        icon="arrow-down"
        isDisabled={!moves.down}
        onAction={() => onMove("down")}
      >
        {defaultPmFormText.moveDown()}
      </MenuItem>
      <MenuItem id="remove" icon="close" onAction={onRemove}>
        {defaultPmText.remove()}
      </MenuItem>
    </RowMore>
  );
}

export function DefaultPmsSkeleton() {
  return (
    <div className="at-section" aria-busy="true">
      <span className="hum-skeleton" style={{ width: 128, height: 12 }} />
      {[214, 248, 186].map((w) => (
        <div key={w} className="dpm-skeleton-row">
          <span className="hum-skeleton" style={{ width: w }} />
          <span className="hum-skeleton" style={{ width: w + 96 }} />
        </div>
      ))}
    </div>
  );
}
