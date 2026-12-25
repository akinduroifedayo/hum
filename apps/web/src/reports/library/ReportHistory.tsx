import { t } from "@hum/i18n/web";
import {
  intervalDay,
  intervalTime,
  MAX_REPORT_NAME,
  type ReportSnapshot,
  type ReportSnapshotHead,
  type ReportVersionSummary,
  type SavedReportDraft,
  type SitePerson,
} from "@hum/session";
import { useCallback, useState } from "react";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { createReportSnapshotsApi } from "../../report-snapshots-api.ts";
import { CombinedLeftOut } from "../combined/CombinedLeftOut.tsx";
import {
  ActionNotice,
  AddPerson,
  Confirm,
  Disclosure,
  Loaded,
  NameForm,
} from "./pieces.tsx";
import {
  isStale,
  peopleToChoose,
  versionChangesText,
} from "./report-library-model.ts";
import { both, useLibraryAction, useRequestIds } from "./useLibrary.ts";

const reports = createReportBuilderApi();
const snapshots = createReportSnapshotsApi();

const whenText = (at: string, timeZone: string) =>
  `${intervalDay(at, { timeZone })}, ${intervalTime(at, timeZone)}`;

interface Place {
  siteId: string;
  reportId: string;
  timeZone: string;
  online: boolean;
  onSignedOut: () => void;
}

/** Each publication, for the report's owner and editors. */
export function ReportVersions({
  siteId,
  reportId,
  timeZone,
  online,
  onSignedOut,
  onOpenDraft,
}: Place & { onOpenDraft: (draft: SavedReportDraft) => void }) {
  const [older, setOlder] = useState<{
    versions: ReportVersionSummary[];
    next: number | null;
  } | null>(null);
  const read = usePmRead(
    `versions:${siteId}:${reportId}`,
    true,
    online,
    useCallback(
      () => both(reports.versions(siteId, reportId), reports.drafts(siteId)),
      [siteId, reportId],
    ),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const ids = useRequestIds();
  const locked = !online || action.busy;
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.versions.failed")}
      >
        {([page, drafts]) => {
          const all = [...page.versions, ...(older?.versions ?? [])];
          const next = older ? older.next : page.next;
          const latest = page.versions[0]?.revision;
          const draft = drafts.find(({ report_id }) => report_id === reportId);
          const restore = (revision: number) => {
            if (latest === undefined) return;
            void action.run(
              () =>
                reports.restore(siteId, reportId, revision, {
                  draft_id: draft?.id ?? ids.idFor(reportId),
                  base: latest,
                  revision: draft?.revision ?? 0,
                }),
              (made) => {
                ids.settle(reportId);
                onOpenDraft(made);
                return null;
              },
              (error) => {
                if (!isStale(error)) return;
                ids.settle(reportId);
                setOlder(null);
                read.reload();
              },
            );
          };
          return (
            <>
              <p className="rl-help">{t("web.report-library.versions.help")}</p>
              <ol className="rl-list">
                {all.map((version) => (
                  <li key={version.revision} className="rl-line">
                    <span className="rl-row-text">
                      <span className="hum-type-row-title">
                        {version.revision === latest
                          ? t("web.report-library.versions.current", {
                              name: version.name,
                            })
                          : version.name}
                      </span>
                      <small>
                        {t("web.report-library.versions.by", {
                          when: whenText(version.at, timeZone),
                          person:
                            version.by ?? t("web.report-library.unknownPerson"),
                        })}
                      </small>
                      <small>{versionChangesText(version)}</small>
                    </span>
                    {version.revision === latest ? null : draft ? (
                      <Confirm
                        label={t("web.report-library.versions.restore")}
                        question={t("web.report-library.versions.replaceDraft")}
                        confirm={t("web.report-library.versions.replace")}
                        disabled={locked}
                        onConfirm={() => restore(version.revision)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        disabled={locked}
                        onClick={() => restore(version.revision)}
                      >
                        {t("web.report-library.versions.restore")}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {next !== null ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={locked}
                  onClick={() =>
                    void action.run(
                      () => reports.versions(siteId, reportId, next),
                      (more) => {
                        setOlder({
                          versions: [
                            ...(older?.versions ?? []),
                            ...more.versions,
                          ],
                          next: more.next,
                        });
                        return null;
                      },
                    )
                  }
                >
                  {t("web.report-library.versions.older")}
                </button>
              ) : null}
            </>
          );
        }}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

/** Frozen copies of the report's results that this person may open. */
export function ReportSnapshots({
  siteId,
  reportId,
  timeZone,
  online,
  onSignedOut,
  runId,
  combined,
  people,
  onOpenSnapshot,
}: Place & {
  /** The person's finished run of this report as published. */
  runId: string | null;
  /** How many combined cards the report has, which a snapshot leaves out. */
  combined: number;
  people: readonly SitePerson[];
  onOpenSnapshot: (snapshot: ReportSnapshot) => void;
}) {
  const read = usePmRead(
    `snapshots:${siteId}:${reportId}`,
    true,
    online,
    useCallback(() => snapshots.list(siteId, reportId), [siteId, reportId]),
    onSignedOut,
  );
  const [withheld, setWithheld] = useState<string | null>(null);
  const action = useLibraryAction(onSignedOut);
  const ids = useRequestIds();
  const locked = !online || action.busy;
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.snapshots.failed")}
      >
        {(heads) =>
          heads.length === 0 ? (
            <p className="rl-empty">{t("web.report-library.snapshots.none")}</p>
          ) : (
            <ul className="rl-list">
              {heads.map((head) => (
                <li key={head.id}>
                  <div className="rl-line">
                    <span className="rl-row-text">
                      <span className="hum-type-row-title">{head.name}</span>
                      <small>
                        {t("web.report-library.snapshots.by", {
                          when: whenText(head.prepared_at, timeZone),
                          person: head.captured_by.name,
                        })}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-label={t("web.report-library.openName", {
                        name: head.name,
                      })}
                      disabled={locked}
                      onClick={() => {
                        setWithheld(null);
                        void action.run(
                          () => snapshots.open(siteId, head.id),
                          (opened) => {
                            if (opened.content) onOpenSnapshot(opened);
                            else setWithheld(head.id);
                            return null;
                          },
                        );
                      }}
                    >
                      {t("web.report-library.open")}
                    </button>
                  </div>
                  {withheld === head.id ? (
                    <p className="rl-notice is-failed" role="alert">
                      {t("web.report-library.snapshots.withheld")}
                    </p>
                  ) : null}
                  {head.mine ? (
                    <Disclosure
                      title={t("web.report-library.snapshots.readers")}
                    >
                      <SnapshotReaders
                        siteId={siteId}
                        head={head}
                        online={online}
                        onSignedOut={onSignedOut}
                        people={people}
                      />
                    </Disclosure>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {runId ? <CombinedLeftOut from="snapshot" count={combined} /> : null}
      {runId ? (
        <NameForm
          label={t("web.report-library.snapshots.name")}
          submit={t("web.report-library.snapshots.capture")}
          max={MAX_REPORT_NAME}
          busy={action.busy}
          disabled={locked}
          onSubmit={(name, clear) => {
            const key = `${runId}:${name}`;
            void action.run(
              () =>
                snapshots.capture(siteId, ids.idFor(key), {
                  name,
                  run_id: runId,
                }),
              () => {
                ids.settle(key);
                clear();
                read.reload();
                return t("web.report-library.snapshots.captured");
              },
              (error) => {
                if (isStale(error)) ids.settle(key);
              },
            );
          }}
        />
      ) : (
        <p className="rl-help">{t("web.report-library.snapshots.runFirst")}</p>
      )}
      <ActionNotice action={action} />
    </div>
  );
}

function SnapshotReaders({
  siteId,
  head,
  online,
  onSignedOut,
  people,
}: {
  siteId: string;
  head: ReportSnapshotHead;
  online: boolean;
  onSignedOut: () => void;
  people: readonly SitePerson[];
}) {
  const read = usePmRead(
    `readers:${siteId}:${head.id}`,
    true,
    online,
    useCallback(() => snapshots.readers(siteId, head.id), [siteId, head.id]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const locked = !online || action.busy;
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.snapshots.readersFailed")}
      >
        {(readers) => (
          <>
            {readers.length === 0 ? (
              <p className="rl-empty">
                {t("web.report-library.share.onlyYou")}
              </p>
            ) : (
              <ul className="rl-list">
                {readers.map(({ person_id, name }) => (
                  <li key={person_id} className="rl-line">
                    <span>{name}</span>
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-label={t("web.report-library.share.removeName", {
                        name,
                      })}
                      disabled={locked}
                      onClick={() =>
                        void action.run(
                          () =>
                            snapshots.removeReader(siteId, head.id, person_id),
                          (left) => {
                            read.put(left);
                            return t("web.report-library.share.changed");
                          },
                        )
                      }
                    >
                      {t("web.report-library.remove")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <AddPerson
              label={t("web.report-library.snapshots.reader")}
              submit={t("web.report-library.snapshots.addReader")}
              people={peopleToChoose(people, [
                head.captured_by.person_id,
                ...readers.map(({ person_id }) => person_id),
              ])}
              busy={action.busy}
              disabled={locked}
              onAdd={(person, clear) =>
                void action.run(
                  () => snapshots.addReader(siteId, head.id, person),
                  (now) => {
                    clear();
                    read.put(now);
                    return t("web.report-library.share.changed");
                  },
                )
              }
            />
            <p className="rl-help">
              {t("web.report-library.snapshots.readersHelp")}
            </p>
          </>
        )}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}
