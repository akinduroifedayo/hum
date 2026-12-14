import {
  type AssetType,
  type AssetTypeCommand,
  type DefaultPm,
  defaultPmFormText,
  defaultPmShortLine,
  defaultPmText,
  defaultPmTimingLine,
  showMore,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { ContextMenu, type MenuPoint } from "@/context-menu.tsx";
import { MenuItem } from "@/menu.tsx";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import { formatDay } from "../asset-types-model.ts";
import { defaultPmsCopy as copy } from "../default-pms-copy.ts";
import { arrowDownOpens, underMore } from "../locations/menu-point.ts";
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
import type { WriteOutcome } from "./useAssetTypes.ts";

type Open =
  | { kind: "add" }
  | { kind: "edit"; pm: DefaultPm }
  | { kind: "read"; pm: DefaultPm }
  | { kind: "remove"; pm: DefaultPm };

/**
 * A type's `Default PMs` section (#527): the list every new asset of the
 * type copies, switched off, with its add, edit, move and remove.
 */
export function DefaultPms({
  type,
  organisation,
  timeZone,
  mayEdit,
  canEdit,
  online,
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
  /** The person's role may change default PMs, online or not. */
  mayEdit: boolean;
  /** Edit controls show: online, allowed and the type not archived. */
  canEdit: boolean;
  /** The catalog can be reached, so an open form may save. */
  online: boolean;
  narrow: boolean;
  changed: { at: string; by: string } | null;
  send: (command: AssetTypeCommand) => Promise<WriteOutcome>;
  /** The page's write, with its banners and, given `done`, its toast. */
  change: (
    command: AssetTypeCommand,
    what: string,
    done: string | null,
  ) => Promise<WriteOutcome>;
  notify: (message: string, done?: boolean) => void;
  /** Scroll here once, when another page asked for this type's defaults. */
  scrollTo?: boolean;
  onScrolled?: () => void;
  look: "loading" | "failed" | "list";
  /** Asks for the type's own read again. */
  onRetry: () => void;
}) {
  const pms = type.defaultPms;
  const [shown, setShown] = useState(10);
  const [open, setOpen] = useState<Open | null>(null);
  const [menu, setMenu] = useState<{ id: string; at: MenuPoint } | null>(null);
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
    if (!canEdit) {
      setMenu(null);
      setOpen((o) => (o?.kind === "remove" ? null : o));
    }
  }, [canEdit]);

  const focusLater = (find: () => HTMLElement | null | undefined) =>
    requestAnimationFrame(() => find()?.focus());
  const moreOf = (id: string) =>
    sectionRef.current?.querySelector<HTMLElement>(`[data-dpm-more="${id}"]`);
  const rowOf = (id: string) =>
    sectionRef.current?.querySelector<HTMLElement>(`[data-dpm-row="${id}"]`);

  const show = (next: Open) => {
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setMenu(null);
    setOpen(next);
  };
  const close = () => {
    setOpen(null);
    const back = returnTo.current;
    focusLater(() => (back?.isConnected ? back : addRef.current));
  };

  const move = async (pm: DefaultPm, direction: "up" | "down") => {
    setMenu(null);
    // The row moving and one announcement of its place say it; no toast.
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
  const menuPm = menu ? pms.find((p) => p.id === menu.id) : undefined;
  const moves = menuPm ? defaultPmMoves(pms, menuPm.id) : null;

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
        </div>
        {canEdit ? (
          <button
            ref={addRef}
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => show({ kind: "add" })}
          >
            {defaultPmText.add()}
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
      ) : (
        <>
          <p className="at-section-note">
            {defaultPmText.intro(type.name, { phone: false })}
          </p>
          <p className="dpm-starting">{defaultPmText.startingPoints()}</p>
        </>
      )}
      {pms.length > 0 || type.frequentCheck ? (
        <ul className="dpm-rows">
          {list.visible.map((pm) => (
            <li key={pm.id} className="dpm-row">
              <button
                type="button"
                className="dpm-row-open"
                data-dpm-row={pm.id}
                onClick={() =>
                  show(canEdit ? { kind: "edit", pm } : { kind: "read", pm })
                }
              >
                <span className="dpm-row-title">{pm.title}</span>
                <span className="dpm-row-line">
                  {narrow ? defaultPmShortLine(pm) : defaultPmTimingLine(pm)}
                </span>
              </button>
              {canEdit ? (
                <button
                  type="button"
                  className="loc-row-more at-more dpm-more"
                  data-dpm-more={pm.id}
                  aria-label={defaultPmFormText.rowActions(pm.title)}
                  aria-haspopup="menu"
                  onClick={(e) =>
                    setMenu({ id: pm.id, at: underMore(e.currentTarget) })
                  }
                  onKeyDown={arrowDownOpens((at) => setMenu({ id: pm.id, at }))}
                >
                  <Icon id="more" size={14} />
                </button>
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
      {menu && menuPm && moves && canEdit ? (
        <ContextMenu
          at={menu.at}
          onClose={() => setMenu(null)}
          aria-label={defaultPmFormText.rowActions(menuPm.title)}
        >
          <MenuItem
            id="edit"
            icon="pencil"
            onAction={() => show({ kind: "edit", pm: menuPm })}
          >
            {defaultPmFormText.edit()}
          </MenuItem>
          <MenuItem
            id="up"
            icon="arrow-up"
            isDisabled={!moves.up}
            onAction={() => void move(menuPm, "up")}
          >
            {defaultPmFormText.moveUp()}
          </MenuItem>
          <MenuItem
            id="down"
            icon="arrow-down"
            isDisabled={!moves.down}
            onAction={() => void move(menuPm, "down")}
          >
            {defaultPmFormText.moveDown()}
          </MenuItem>
          <MenuItem
            id="remove"
            icon="close"
            onAction={() => show({ kind: "remove", pm: menuPm })}
          >
            {defaultPmText.remove()}
          </MenuItem>
        </ContextMenu>
      ) : null}
      {open?.kind === "add" || open?.kind === "edit" ? (
        <DefaultPmFormDialog
          key={open.kind === "edit" ? open.pm.id : "add"}
          type={type}
          organisation={organisation}
          pm={open.kind === "edit" ? open.pm : null}
          online={online}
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
          onRemove={(pm) => setOpen({ kind: "remove", pm })}
          onClose={close}
        />
      ) : open?.kind === "read" ? (
        <DefaultPmReadDialog
          type={type}
          organisation={organisation}
          pm={open.pm}
          onClose={close}
        />
      ) : open?.kind === "remove" ? (
        <RemoveDefaultPmDialog
          type={type}
          organisation={organisation}
          pm={open.pm}
          online={online}
          onRemove={() => remove(open.pm)}
          onClose={close}
        />
      ) : null}
    </section>
  );
}

/** Skeleton rows in the shape of the list, while the type page loads. */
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
