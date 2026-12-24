import { t } from "@hum/i18n/web";
import {
  MAX_REPORT_NAME,
  type ReportFolder,
  type ReportLibraryItem,
  type ReportRightsChoice,
  type ReportRightsPerson,
  type ReportRightsStep,
  reportRightsChange,
  type SitePerson,
} from "@hum/session";
import { useCallback, useId, useState } from "react";
import { flushSync } from "react-dom";
import { Select } from "@/select.tsx";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { createReportLibraryApi } from "../../report-library-api.ts";
import { focusFirstWrong } from "../../shell/field-check.ts";
import { useLeftCheck } from "../../shell/useLeftCheck.ts";
import { useSender } from "../../shell/useSender.ts";
import {
  ActionNotice,
  AddPerson,
  Choice,
  Confirm,
  Loaded,
  NameForm,
} from "./pieces.tsx";
import {
  accessText,
  isStale,
  peopleToChoose,
  readTags,
  sameName,
} from "./report-library-model.ts";
import { type Answer, useLibraryAction, useRequestIds } from "./useLibrary.ts";

const library = createReportLibraryApi();
const reports = createReportBuilderApi();

interface Place {
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
  /** Reads the library again after a change. */
  onChanged: () => void;
}

/** This person's own tags and folder for a report. */
export function OrganizeReport({
  siteId,
  online,
  onSignedOut,
  onChanged,
  report,
  folders,
}: Place & {
  report: ReportLibraryItem;
  folders: readonly ReportFolder[];
}) {
  const [text, setText] = useState(report.tags.join(", "));
  const id = useId();
  const action = useLibraryAction(onSignedOut);
  const read = readTags(text);
  const problem = "problem" in read ? read.problem : null;
  const { error, leave } = useLeftCheck(
    problem === "too_many"
      ? t("web.report-library.tags.tooMany")
      : problem === "too_long"
        ? t("web.report-library.tags.tooLong")
        : null,
  );
  const { sending, sends } = useSender(action.busy);
  const locked = !online || action.busy;
  return (
    <div className="rl-stack">
      <form
        className="rl-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          if (!("tags" in read)) {
            flushSync(leave);
            focusFirstWrong(event.currentTarget);
            return;
          }
          const { tags } = read;
          sends(event.currentTarget);
          void action.run(
            () => library.change(siteId, report.report_id, { tags }),
            () => {
              onChanged();
              return t("web.report-library.tags.saved");
            },
          );
        }}
      >
        <label className="hum-label" htmlFor={id}>
          {t("web.report-library.tags.label")}
        </label>
        <div className="rl-inline">
          <input
            id={id}
            className="hum-input"
            value={text}
            disabled={action.busy}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-help`}
            onChange={(event) => setText(event.target.value)}
            onBlur={leave}
          />
          <button
            type="submit"
            className="hum-btn hum-btn--secondary"
            disabled={locked}
            aria-busy={sending || undefined}
          >
            {t("web.report-library.tags.save")}
          </button>
        </div>
        <p
          id={`${id}-help`}
          className={error ? "hum-field-error" : "rl-help"}
          role={error ? "alert" : undefined}
        >
          {error ?? t("web.report-library.tags.help")}
        </p>
      </form>
      <ActionNotice action={action} />
      <MoveReport
        siteId={siteId}
        online={online}
        onSignedOut={onSignedOut}
        onChanged={onChanged}
        report={report}
        folders={folders}
      />
    </div>
  );
}

function MoveReport({
  siteId,
  online,
  onSignedOut,
  onChanged,
  report,
  folders,
}: Place & {
  report: ReportLibraryItem;
  folders: readonly ReportFolder[];
}) {
  const own = folders.filter(({ access }) => access === "owner");
  const current =
    own.find((folder) => report.folder_ids.includes(folder.id))?.id ?? "";
  const [target, setTarget] = useState(current);
  const [choices, setChoices] = useState<ReportRightsChoice[]>([]);
  const action = useLibraryAction(onSignedOut);
  const { sending, sends } = useSender(action.busy);
  const locked = !online || action.busy;
  const asks = report.access === "owner" && target !== "";
  const rights = usePmRead(
    `rights:${siteId}:${target}:${report.report_id}`,
    asks,
    online,
    useCallback(
      () => library.rights(siteId, target, report.report_id),
      [siteId, target, report.report_id],
    ),
    onSignedOut,
  );
  const moving = target !== current;
  const shared = own.find(({ id }) => id === target)?.shared ?? false;

  const confirm = (choice: ReportRightsChoice) => {
    const { access, person_id } = choice;
    void action.run(
      (): Answer<unknown> =>
        access === null
          ? reports.revoke(siteId, report.report_id, person_id)
          : reports.grant(siteId, report.report_id, person_id, access),
      () => {
        setChoices((was) => was.filter((each) => each.person_id !== person_id));
        rights.reload();
        return t("web.report-library.share.changed");
      },
    );
  };

  if (own.length === 0)
    return <p className="rl-help">{t("web.report-library.folder.noneOwn")}</p>;
  return (
    <div className="rl-stack">
      <Choice
        label={t("web.report-library.folder.label")}
        value={target}
        disabled={action.busy}
        onChange={(next) => {
          setTarget(next);
          setChoices([]);
        }}
      >
        <option value="">{t("web.report-library.folder.noFolder")}</option>
        {own.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Choice>
      {asks && shared ? (
        <Loaded
          read={rights}
          online={online}
          title={t("web.report-library.folder.rightsFailed")}
        >
          {(people) =>
            people ? (
              <FolderRights
                people={people}
                choices={choices}
                moved={!moving}
                disabled={locked}
                onChoices={setChoices}
                onConfirm={confirm}
              />
            ) : null
          }
        </Loaded>
      ) : null}
      {moving ? (
        <div className="rl-actions">
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            disabled={
              locked ||
              (asks && shared && (!rights.saved || rights.failed !== null))
            }
            aria-busy={sending || undefined}
            onClick={(event) => {
              sends(event.currentTarget);
              void action.run(
                () =>
                  library.change(siteId, report.report_id, {
                    folder_id: target || null,
                  }),
                () => {
                  onChanged();
                  return t("web.report-library.folder.moved");
                },
              );
            }}
          >
            {t("web.report-library.folder.move")}
          </button>
        </div>
      ) : null}
      <ActionNotice action={action} />
    </div>
  );
}

const stepText = ({ name, to }: ReportRightsStep) =>
  t("web.report-library.folder.step", { name, access: accessText(to) });

/** Moving changes nobody's access. Each change is confirmed on its own afterwards. */
export function FolderRights({
  people,
  choices,
  moved,
  disabled,
  onChoices,
  onConfirm,
}: {
  people: readonly ReportRightsPerson[];
  choices: readonly ReportRightsChoice[];
  moved: boolean;
  disabled: boolean;
  onChoices: (choices: ReportRightsChoice[]) => void;
  onConfirm: (choice: ReportRightsChoice) => void;
}) {
  const { gains, loses } = reportRightsChange(people, choices);
  return (
    <div className="rl-stack">
      <p className="rl-help">{t("web.report-library.folder.noChange")}</p>
      <ul className="rl-list">
        {people.map(({ person_id, name, access, blocked }) => {
          const choice = choices.find((each) => each.person_id === person_id);
          return (
            <li key={person_id} className="rl-line">
              <span className="rl-row-text">
                <span>{name}</span>
                <small>
                  {blocked
                    ? t("web.report-library.block.blocked")
                    : accessText(access)}
                </small>
              </span>
              {blocked ? null : (
                <Select
                  className="hum-input"
                  aria-label={t("web.report-library.folder.accessFor", {
                    name,
                  })}
                  value={choice ? (choice.access ?? "none") : ""}
                  disabled={disabled}
                  onChange={(event) => {
                    const next = event.target.value;
                    const others = choices.filter(
                      (each) => each.person_id !== person_id,
                    );
                    onChoices(
                      next === ""
                        ? others
                        : [
                            ...others,
                            {
                              person_id,
                              access:
                                next === "viewer" || next === "editor"
                                  ? next
                                  : null,
                            },
                          ],
                    );
                  }}
                >
                  <option value="">
                    {t("web.report-library.folder.keep")}
                  </option>
                  <option value="viewer">{accessText("viewer")}</option>
                  <option value="editor">{accessText("editor")}</option>
                  <option value="none">
                    {t("web.report-library.folder.removeOwn")}
                  </option>
                </Select>
              )}
            </li>
          );
        })}
      </ul>
      {gains.length > 0 ? (
        <p>
          {t("web.report-library.folder.gains", {
            people: gains.map(stepText).join(", "),
          })}
        </p>
      ) : null}
      {loses.length > 0 ? (
        <p>
          {t("web.report-library.folder.loses", {
            people: loses.map(stepText).join(", "),
          })}
        </p>
      ) : null}
      {choices.length > 0 ? (
        moved ? (
          <ul className="rl-list">
            {choices.map((choice) => {
              const name =
                people.find(({ person_id }) => person_id === choice.person_id)
                  ?.name ?? t("web.report-library.unknownPerson");
              return (
                <li key={choice.person_id} className="rl-line">
                  <span>
                    {t("web.report-library.folder.step", {
                      name,
                      access: accessText(choice.access),
                    })}
                  </span>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    aria-label={t("web.report-library.folder.confirmName", {
                      name,
                    })}
                    disabled={disabled}
                    onClick={() => onConfirm(choice)}
                  >
                    {t("web.report-library.folder.confirm")}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rl-help">{t("web.report-library.folder.after")}</p>
        )
      ) : null}
    </div>
  );
}

/** Makes, renames, shares and deletes this person's own folders. */
export function ManageFolders({
  siteId,
  online,
  onSignedOut,
  onChanged,
  folders,
  people,
  personId,
}: Place & {
  folders: readonly ReportFolder[];
  people: readonly SitePerson[];
  personId: string;
}) {
  const action = useLibraryAction(onSignedOut);
  const ids = useRequestIds();
  const [chosen, setChosen] = useState("");
  const own = folders.filter(({ access }) => access === "owner");
  const folder = own.find(({ id }) => id === chosen);
  const locked = !online || action.busy;
  const taken = (name: string, except?: string) =>
    own.some((each) => each.id !== except && sameName(each.name, name));
  const refused = (error: string) => {
    if (isStale(error)) onChanged();
  };
  return (
    <div className="rl-stack">
      <NameForm
        label={t("web.report-library.folder.new")}
        submit={t("web.report-library.folder.create")}
        max={MAX_REPORT_NAME}
        busy={action.busy}
        disabled={locked}
        taken={taken}
        onSubmit={(name, clear) =>
          void action.run(
            () =>
              library.saveFolder(siteId, ids.idFor("folder"), {
                name,
                revision: 0,
              }),
            (made) => {
              ids.settle("folder");
              clear();
              setChosen(made.id);
              onChanged();
              return t("web.report-library.folder.created");
            },
            (error) => {
              if (isStale(error)) ids.settle("folder");
              refused(error);
            },
          )
        }
      />
      {own.length > 0 ? (
        <Choice
          label={t("web.report-library.folder.manage")}
          value={folder?.id ?? ""}
          disabled={action.busy}
          onChange={setChosen}
        >
          <option value="">{t("web.report-library.folder.choose")}</option>
          {own.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Choice>
      ) : null}
      {folder ? (
        <>
          <NameForm
            key={`${folder.id}:${folder.revision}`}
            label={t("web.report-library.rename")}
            submit={t("web.report-library.renameSave")}
            initial={folder.name}
            max={MAX_REPORT_NAME}
            busy={action.busy}
            disabled={locked}
            taken={(name) => taken(name, folder.id)}
            onSubmit={(name) =>
              void action.run(
                () =>
                  library.saveFolder(siteId, folder.id, {
                    name,
                    revision: folder.revision,
                  }),
                () => {
                  onChanged();
                  return t("web.report-library.folder.renamed");
                },
                refused,
              )
            }
          />
          <FolderPeople
            key={folder.id}
            siteId={siteId}
            online={online}
            onSignedOut={onSignedOut}
            onChanged={onChanged}
            folder={folder}
            people={people}
            personId={personId}
          />
          <Confirm
            label={t("web.report-library.folder.delete")}
            question={t("web.report-library.folder.deleteAsk")}
            confirm={t("web.report-library.folder.delete")}
            disabled={locked}
            onConfirm={() =>
              void action.run(
                () => library.removeFolder(siteId, folder.id),
                () => {
                  onChanged();
                  return t("web.report-library.folder.deleted");
                },
              )
            }
          />
        </>
      ) : null}
      <ActionNotice action={action} />
    </div>
  );
}

function FolderPeople({
  siteId,
  online,
  onSignedOut,
  onChanged,
  folder,
  people,
  personId,
}: Place & {
  folder: ReportFolder;
  people: readonly SitePerson[];
  personId: string;
}) {
  const read = usePmRead(
    `folder:${siteId}:${folder.id}`,
    true,
    online,
    useCallback(() => library.people(siteId, folder.id), [siteId, folder.id]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const locked = !online || action.busy;
  return (
    <div className="rl-stack">
      <p className="rl-help">{t("web.report-library.folder.shareHelp")}</p>
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.folder.peopleFailed")}
      >
        {(shared) => (
          <>
            <ul className="rl-list">
              {shared.map(({ person_id, name }) => (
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
                        () => library.unshare(siteId, folder.id, person_id),
                        (left) => {
                          read.put(left);
                          onChanged();
                          return t("web.report-library.folder.shareChanged");
                        },
                      )
                    }
                  >
                    {t("web.report-library.remove")}
                  </button>
                </li>
              ))}
            </ul>
            <AddPerson
              label={t("web.report-library.folder.sharePerson")}
              submit={t("web.report-library.folder.share")}
              people={peopleToChoose(people, [
                personId,
                ...shared.map(({ person_id }) => person_id),
              ])}
              busy={action.busy}
              disabled={locked}
              onAdd={(person, clear) =>
                void action.run(
                  () => library.share(siteId, folder.id, person),
                  (now) => {
                    clear();
                    read.put(now);
                    onChanged();
                    return t("web.report-library.folder.shareChanged");
                  },
                )
              }
            />
          </>
        )}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}
