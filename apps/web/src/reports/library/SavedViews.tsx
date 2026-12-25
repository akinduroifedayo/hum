import { t } from "@hum/i18n/web";
import {
  type BacklogView,
  backlogViewSettings,
  type HomePin,
  type HomePinLink,
  MAX_SAVED_VIEW_NAME,
  openSavedBacklogView,
  type PmComplianceViewSettings,
} from "@hum/session";
import { useCallback } from "react";
import { createBacklogViewsApi } from "../../backlog-views-api.ts";
import { createHomePinsApi } from "../../home-pins-api.ts";
import { createPmComplianceViewsApi } from "../../pm-compliance-views-api.ts";
import { usePmRead } from "../../pms/usePms.ts";
import {
  ActionNotice,
  Confirm,
  Loaded,
  ManagedRow,
  NameForm,
} from "./pieces.tsx";
import {
  type CurrentReport,
  isStale,
  linkedPinOf,
  type ViewRow,
  viewMeta,
  viewNameTaken,
  viewRows,
} from "./report-library-model.ts";
import {
  type Answer,
  both,
  useLibraryAction,
  useRequestIds,
} from "./useLibrary.ts";

const backlogViews = createBacklogViewsApi();
const pmViews = createPmComplianceViewsApi();
const pins = createHomePinsApi();

type StandardReport = Exclude<CurrentReport, { kind: "report" }>;

const saveStandardView = (
  siteId: string,
  id: string,
  name: string,
  revision: number,
  current: StandardReport,
): Answer<unknown> =>
  current.kind === "backlog"
    ? backlogViews.save(siteId, id, {
        name,
        revision,
        settings: backlogViewSettings(current.view),
      })
    : pmViews.save(siteId, id, { name, revision, settings: current.settings });

const renameView = (siteId: string, row: ViewRow, name: string) => {
  const { id, revision } = row.view;
  const saved: Answer<unknown> =
    row.kind === "backlog"
      ? backlogViews.save(siteId, id, {
          name,
          revision,
          settings: row.view.settings,
        })
      : pmViews.save(siteId, id, {
          name,
          revision,
          settings: row.view.settings,
        });
  return saved;
};

/** A person's own Backlog and PM compliance views at one site. */
export function SavedViews({
  siteId,
  online,
  onSignedOut,
  current,
  onOpenBacklogView,
  onOpenPmView,
}: {
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
  current: CurrentReport | null;
  onOpenBacklogView: (view: BacklogView) => void;
  onOpenPmView: (settings: PmComplianceViewSettings) => void;
}) {
  const views = usePmRead(
    `views:${siteId}`,
    true,
    online,
    useCallback(
      () => both(backlogViews.list(siteId), pmViews.list(siteId)),
      [siteId],
    ),
    onSignedOut,
  );
  const pinned = usePmRead(
    `pins:${siteId}`,
    true,
    online,
    useCallback(() => pins.list(siteId), [siteId]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const ids = useRequestIds();
  const locked = !online || action.busy;
  const standard = current?.kind === "report" ? null : current;

  const refused = (key?: string) => (error: string) => {
    if (!isStale(error)) return;
    if (key) ids.settle(key);
    views.reload();
    pinned.reload();
  };
  const save = (name: string, clear: () => void) => {
    if (!standard) return;
    const key = `view:${standard.kind}`;
    void action.run(
      () => saveStandardView(siteId, ids.idFor(key), name, 0, standard),
      () => {
        ids.settle(key);
        clear();
        views.reload();
        return t("web.report-library.views.saved");
      },
      refused(key),
    );
  };
  const open = (row: ViewRow) =>
    row.kind === "backlog"
      ? onOpenBacklogView(openSavedBacklogView(row.view))
      : onOpenPmView(row.view.settings);

  return (
    <div className="rl-stack">
      <Loaded
        read={views}
        online={online}
        title={t("web.report-library.views.failed")}
      >
        {([backlog, pm]) => {
          const rows = viewRows(backlog, pm);
          return (
            <>
              {rows.length === 0 ? (
                <p className="rl-empty">{t("web.report-library.views.none")}</p>
              ) : (
                <ul className="rl-list">
                  {rows.map((row) => (
                    <SavedViewItem
                      key={row.view.id}
                      row={row}
                      busy={action.busy}
                      disabled={locked}
                      pins={pinned.saved?.value ?? null}
                      taken={(name) =>
                        viewNameTaken(rows, row.kind, name, row.view.id)
                      }
                      onOpen={() => open(row)}
                      onRename={(name) =>
                        void action.run(
                          () => renameView(siteId, row, name),
                          () => {
                            views.reload();
                            pinned.reload();
                            return t("web.report-library.views.renamed");
                          },
                          refused(),
                        )
                      }
                      onUpdate={
                        standard?.kind === row.kind
                          ? () =>
                              void action.run(
                                () =>
                                  saveStandardView(
                                    siteId,
                                    row.view.id,
                                    row.view.name,
                                    row.view.revision,
                                    standard,
                                  ),
                                () => {
                                  views.reload();
                                  pinned.reload();
                                  return t("web.report-library.views.updated");
                                },
                                refused(),
                              )
                          : null
                      }
                      onPin={(link) => {
                        const key = `pin:${link}:${row.view.id}`;
                        void action.run(
                          () =>
                            pins.add(siteId, ids.idFor(key), {
                              kind: row.kind,
                              view_id: row.view.id,
                              link,
                            }),
                          () => {
                            ids.settle(key);
                            pinned.reload();
                            return t("web.report-library.pin.added");
                          },
                          refused(key),
                        );
                      }}
                      onUnpin={(pin) =>
                        void action.run(
                          () => pins.remove(siteId, pin),
                          () => {
                            pinned.reload();
                            return t("web.report-library.pin.removed");
                          },
                          refused(),
                        )
                      }
                      onRemove={() =>
                        void action.run(
                          (): Answer<unknown> =>
                            row.kind === "backlog"
                              ? backlogViews.remove(siteId, row.view.id)
                              : pmViews.remove(siteId, row.view.id),
                          () => {
                            views.reload();
                            pinned.reload();
                            return t("web.report-library.views.deleted");
                          },
                          refused(),
                        )
                      }
                    />
                  ))}
                </ul>
              )}
              {standard ? (
                <NameForm
                  label={t("web.report-library.views.saveCurrent")}
                  submit={t("web.report-library.views.save")}
                  max={MAX_SAVED_VIEW_NAME}
                  busy={action.busy}
                  disabled={locked}
                  taken={(name) => viewNameTaken(rows, standard.kind, name)}
                  onSubmit={save}
                />
              ) : null}
              <p className="rl-help">{t("web.report-library.views.private")}</p>
            </>
          );
        }}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

export function SavedViewItem({
  row,
  pins: home,
  busy,
  disabled,
  taken,
  onOpen,
  onRename,
  onUpdate,
  onPin,
  onUnpin,
  onRemove,
}: {
  row: ViewRow;
  /** Null until Home's pins are read. */
  pins: readonly HomePin[] | null;
  busy: boolean;
  disabled: boolean;
  taken: (name: string) => boolean;
  onOpen: () => void;
  onRename: (name: string) => void;
  /** Null when the page behind shows another kind of report. */
  onUpdate: (() => void) | null;
  onPin: (link: HomePinLink) => void;
  onUnpin: (pin: string) => void;
  onRemove: () => void;
}) {
  const linked = home ? linkedPinOf(home, row) : undefined;
  return (
    <ManagedRow
      name={row.view.name}
      meta={[
        viewMeta(row),
        ...(linked ? [t("web.report-library.pin.onHome")] : []),
      ].join(" · ")}
      onOpen={onOpen}
    >
      <NameForm
        key={row.view.name}
        label={t("web.report-library.rename")}
        submit={t("web.report-library.renameSave")}
        initial={row.view.name}
        max={MAX_SAVED_VIEW_NAME}
        busy={busy}
        disabled={disabled}
        taken={taken}
        onSubmit={onRename}
      />
      <div className="rl-actions">
        {onUpdate ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={disabled}
            onClick={onUpdate}
          >
            {t("web.report-library.views.update")}
          </button>
        ) : null}
        {home ? (
          <>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={disabled}
              onClick={() => (linked ? onUnpin(linked.id) : onPin("linked"))}
            >
              {linked
                ? t("web.report-library.pin.remove")
                : t("web.report-library.pin.linked")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={disabled}
              onClick={() => onPin("copy")}
            >
              {t("web.report-library.pin.copy")}
            </button>
          </>
        ) : null}
        <Confirm
          label={t("web.report-library.delete")}
          question={
            linked
              ? t("web.report-library.views.deletePinned")
              : t("web.report-library.views.deleteAsk")
          }
          confirm={t("web.report-library.views.deleteConfirm")}
          disabled={disabled}
          onConfirm={onRemove}
        />
      </div>
      <p className="rl-help">{t("web.report-library.pin.help")}</p>
    </ManagedRow>
  );
}
