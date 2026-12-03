import type { LocationRow } from "@hum/session";
import type { ReactNode, RefObject } from "react";
import { DraftForm } from "../locations/DraftForm.tsx";
import type { Locations } from "../locations/useLocations.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import type { NodeId, Tree } from "../locations-model.ts";
import { Icon } from "./Icon.tsx";

interface Crumb {
  id: NodeId;
  name: string;
}

/** Site › … › parent › location once a path is longer than four places. */
function crumbsFor(tree: Tree | null, siteName: string, selected: NodeId) {
  const all: Crumb[] = [{ id: null, name: siteName }];
  if (tree && selected !== null) {
    for (const a of tree.path(selected)) all.push({ id: a.id, name: a.name });
    const self = tree.get(selected);
    if (self) all.push({ id: self.id, name: self.name });
  }
  const full = words.fullPath(all.map((c) => c.name));
  if (all.length <= 4) return { shown: all, hidden: false, full };
  return {
    shown: [all[0] as Crumb, ...all.slice(-2)],
    hidden: true,
    full,
  };
}

export function WorkSheet({
  siteName,
  siteCode,
  locations,
  drawer,
  rail,
}: {
  siteName: string;
  siteCode: string;
  locations: Locations;
  drawer?: {
    open: boolean;
    controls: string;
    triggerRef: RefObject<HTMLButtonElement | null>;
    onOpen: () => void;
  };
  rail?: ReactNode;
}) {
  const { state, dispatch, editable, startAdd } = locations;
  const { load, selected, edit, notice } = state;
  const tree = load.kind === "loaded" ? load.tree : null;
  const crumbs = crumbsFor(tree, siteName, selected);
  const emptySite =
    load.kind === "loaded" && load.rows.length === 0 && edit.kind !== "adding";

  return (
    <main className="shell-sheet loc-sheet">
      <header className="sheet-head">
        {drawer ? (
          <button
            ref={drawer.triggerRef}
            type="button"
            className="hum-btn hum-btn--secondary sheet-tray-button"
            aria-label={words.openTree}
            aria-expanded={drawer.open}
            aria-controls={drawer.controls}
            onClick={drawer.onOpen}
          >
            <Icon id="tree" size={14} />
            {words.tree}
          </button>
        ) : null}
        <nav aria-label={words.breadcrumb} className="loc-crumbs-nav">
          <ol className="sheet-crumbs is-chevron loc-crumbs">
            {crumbs.shown.map((c, i) => {
              const last = i === crumbs.shown.length - 1;
              return (
                <li
                  key={c.id ?? ""}
                  aria-current={last ? "page" : undefined}
                  className={i === 1 && crumbs.hidden ? "has-gap" : undefined}
                >
                  {i === 1 && crumbs.hidden ? (
                    <span className="loc-crumb-gap" title={crumbs.full}>
                      …
                    </span>
                  ) : null}
                  {last ? (
                    <span className="loc-crumb" title={c.name}>
                      {c.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="loc-crumb"
                      title={c.name}
                      onClick={() => dispatch({ type: "selected", id: c.id })}
                    >
                      {c.name}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        {editable && !emptySite ? (
          <div
            className={`loc-actions${edit.kind === "adding" ? " is-quiet" : ""}`}
          >
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => startAdd(selected)}
            >
              {words.addLocation}
            </button>
          </div>
        ) : null}
      </header>
      <div className="loc-body">
        {notice ? (
          <div className="sites-banner loc-banner" role="alert">
            <div>
              {notice.kind === "role_refused" ? (
                <>
                  <p className="sites-banner-title">{words.refusedTitle}</p>
                  <p>{words.refusedBody(siteName)}</p>
                </>
              ) : (
                <p>
                  {notice.what === "parent"
                    ? words.parentGone
                    : words.locationGone}
                </p>
              )}
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "notice_dismissed" })}
            >
              {words.ok}
            </button>
          </div>
        ) : null}
        {load.kind === "loaded" &&
        load.mayEdit &&
        !locations.online &&
        edit.kind === "none" ? (
          <div className="loc-offline" role="status">
            <Icon id="wifi-off" size={16} />
            <div>
              <p className="loc-offline-title">{words.offlineTitle}</p>
              <p>{words.offlineBody}</p>
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "reload" })}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : null}
        {load.kind === "loading" ? (
          <SheetSkeleton />
        ) : load.kind === "failed" ? (
          <div className="loc-failed" role="alert">
            <Icon id="wifi-off" size={16} />
            <div>
              <p className="loc-offline-title">
                {load.failure.error === "no_connection"
                  ? words.loadFailedTitle
                  : words.serverErrorTitle}
              </p>
              <p>
                {load.failure.error === "no_connection"
                  ? words.loadNoConnection
                  : words.serverErrorBody}
              </p>
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => dispatch({ type: "reload" })}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : emptySite ? (
          <div className="sheet-empty loc-empty">
            <div className="sheet-cad">
              <Icon id="building" size={32} />
            </div>
            <h1 className="hum-type-title-page">{words.emptyTitle}</h1>
            <p className="hum-type-body sheet-empty-body">
              {editable ? words.emptyBody : words.emptyBodyReadOnly(siteName)}
            </p>
            {editable ? (
              <div className="sheet-actions">
                <button
                  type="button"
                  className="hum-btn hum-btn--primary"
                  onClick={() => startAdd(null)}
                >
                  {words.addLocation}
                </button>
              </div>
            ) : null}
          </div>
        ) : tree ? (
          <Contents
            locations={locations}
            tree={tree}
            total={load.kind === "loaded" ? load.rows.length : 0}
            siteName={siteName}
            siteCode={siteCode}
          />
        ) : null}
      </div>
      {rail}
    </main>
  );
}

function Contents({
  locations,
  tree,
  total,
  siteName,
  siteCode,
}: {
  locations: Locations;
  tree: Tree;
  total: number;
  siteName: string;
  siteCode: string;
}) {
  const { state, dispatch, editable, online, openMenu, submit } = locations;
  const { selected, edit } = state;
  const self = selected === null ? null : (tree.get(selected) ?? null);
  const name = self?.name ?? siteName;
  const kids = tree.children(selected);
  const direct = kids.length;
  const all = selected === null ? total : tree.countBelow(selected);
  const saving = edit.kind !== "none" && edit.phase === "saving";
  const problem = edit.kind !== "none" ? edit.problem : null;
  const draft = {
    problem,
    saving,
    online,
    onChange: (value: string) =>
      dispatch({ type: "draft_edited", name: value }),
    onSubmit: submit,
    onCancel: () => dispatch({ type: "cancelled" }),
  };
  const renaming = (id: string) =>
    edit.kind === "renaming" && edit.id === id ? edit : null;
  const renameSelf = self ? renaming(self.id) : null;

  return (
    <>
      <div className="loc-title">
        <p className="loc-eyebrow">
          <span className="loc-code">{self ? self.code : siteCode}</span>
          {self ? words.location : words.site}
        </p>
        {renameSelf && self ? (
          <DraftForm
            {...draft}
            label={words.locationName(self.code)}
            value={renameSelf.name}
            help={words.renameHelp(self.code)}
            keysHelp={words.keysHelpRename}
            offlineText={words.renameOffline}
            submitLabel={words.saveName}
            savingLabel={words.saving}
          />
        ) : (
          <h1 className="hum-type-title-page loc-name">{name}</h1>
        )}
        {direct > 0 ? (
          <p className="loc-subtitle">{words.inside(direct, all)}</p>
        ) : null}
      </div>
      <table className="loc-table">
        <thead>
          <tr>
            <th scope="col" className="loc-col-code">
              {words.columns.code}
            </th>
            <th scope="col">{words.columns.name}</th>
            <th scope="col" className="loc-col-inside">
              {words.columns.inside}
            </th>
            <th scope="col" className="loc-col-menu">
              <span className="sr-only">{words.rowActions(name)}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {edit.kind === "adding" ? (
            <tr className="loc-draft-row">
              <td className="loc-col-code" />
              <td colSpan={3}>
                <DraftForm
                  {...draft}
                  label={words.newLocationName}
                  value={edit.name}
                  help={words.addHelp(name)}
                  keysHelp={words.keysHelpAdd}
                  offlineText={words.addOffline}
                  submitLabel={words.addLocation}
                  savingLabel={words.adding}
                />
              </td>
            </tr>
          ) : null}
          {kids.map((row) => {
            const draftRename = renaming(row.id);
            return draftRename ? (
              <tr key={row.id} className="loc-draft-row">
                <td className="loc-col-code loc-code">{row.code}</td>
                <td colSpan={3}>
                  <DraftForm
                    {...draft}
                    label={words.locationName(row.code)}
                    value={draftRename.name}
                    help={words.renameHelp(row.code)}
                    keysHelp={words.keysHelpRename}
                    offlineText={words.renameOffline}
                    submitLabel={words.saveName}
                    savingLabel={words.saving}
                  />
                </td>
              </tr>
            ) : (
              <ContentRow
                key={row.id}
                row={row}
                inside={tree.countBelow(row.id)}
                editable={editable}
                onOpen={() => dispatch({ type: "selected", id: row.id })}
                onMenu={(at) => openMenu(row.id, at)}
              />
            );
          })}
          {direct === 0 && edit.kind !== "adding" ? (
            <tr>
              <td colSpan={4} className="loc-nothing">
                {words.nothingInside(name)}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </>
  );
}

function ContentRow({
  row,
  inside,
  editable,
  onOpen,
  onMenu,
}: {
  row: LocationRow;
  inside: number;
  editable: boolean;
  onOpen: () => void;
  onMenu: (at: { x: number; y: number }) => void;
}) {
  return (
    <tr
      className="loc-content-row"
      onClick={onOpen}
      onContextMenu={(e) => {
        if (!editable) return;
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <td className="loc-col-code loc-code">{row.code}</td>
      <td className="loc-col-name">
        <button
          type="button"
          className="loc-open"
          title={row.name}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          onKeyDown={(e) => {
            if (
              editable &&
              (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))
            ) {
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              onMenu({ x: r.left, y: r.bottom + 2 });
            }
          }}
        >
          <Icon id="pin" size={14} />
          <span>{row.name}</span>
        </button>
      </td>
      <td className="loc-col-inside loc-count">
        {inside > 0 ? words.locationCount(inside) : ""}
      </td>
      <td className="loc-col-menu">
        {editable ? (
          <button
            type="button"
            className="loc-row-more"
            aria-label={words.rowActions(row.name)}
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              onMenu({ x: r.right - 220, y: r.bottom + 2 });
            }}
          >
            <Icon id="more" size={14} />
          </button>
        ) : null}
      </td>
    </tr>
  );
}

function SheetSkeleton() {
  const widths = [180, 240, 140, 220, 200, 240, 200, 140, 220, 240];
  return (
    <div role="status" aria-busy="true" aria-label={words.loading}>
      <div className="loc-title">
        <span className="skeleton" style={{ width: 90 }} />
        <span className="skeleton loc-skeleton-title" style={{ width: 160 }} />
      </div>
      <table className="loc-table">
        <thead>
          <tr>
            <th scope="col" className="loc-col-code">
              {words.columns.code}
            </th>
            <th scope="col">{words.columns.name}</th>
            <th scope="col" className="loc-col-inside">
              {words.columns.inside}
            </th>
            <th scope="col" className="loc-col-menu" />
          </tr>
        </thead>
        <tbody>
          {widths.map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton rows
            <tr key={i} className="is-skeleton">
              <td className="loc-col-code">
                <span className="skeleton" style={{ width: 62 }} />
              </td>
              <td>
                <span className="skeleton" style={{ width: w }} />
              </td>
              <td className="loc-col-inside">
                <span className="skeleton" style={{ width: 70 }} />
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
