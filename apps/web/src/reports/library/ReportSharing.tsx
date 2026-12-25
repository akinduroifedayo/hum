import { t } from "@hum/i18n/web";
import type {
  ReportGrant,
  ReportGrantAccess,
  ReportSharing as Sharing,
  SiteCrew,
  SitePerson,
} from "@hum/session";
import { useCallback, useState } from "react";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { createReportSharingApi } from "../../report-sharing-api.ts";
import { useSender } from "../../shell/useSender.ts";
import {
  AccessChoice,
  ActionNotice,
  AddPerson,
  Choice,
  Loaded,
  PersonChoice,
} from "./pieces.tsx";
import {
  accessText,
  audienceKey,
  audienceOptions,
  audienceText,
  peopleToChoose,
  reachText,
} from "./report-library-model.ts";
import { type Answer, both, useLibraryAction } from "./useLibrary.ts";

const reports = createReportBuilderApi();
const sharing = createReportSharingApi();

/** Who can open the report, for its owner. */
export function ReportSharing({
  siteId,
  reportId,
  ownerId,
  online,
  onSignedOut,
  people,
  crews,
}: {
  siteId: string;
  reportId: string;
  ownerId: string;
  online: boolean;
  onSignedOut: () => void;
  people: readonly SitePerson[];
  crews: readonly SiteCrew[];
}) {
  const read = usePmRead(
    `sharing:${siteId}:${reportId}`,
    true,
    online,
    useCallback(
      () =>
        both(sharing.read(siteId, reportId), reports.grants(siteId, reportId)),
      [siteId, reportId],
    ),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const change = (work: () => Answer<unknown>, clear?: () => void) =>
    void action.run(work, () => {
      clear?.();
      read.reload();
      return t("web.report-library.share.changed");
    });

  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.share.failed")}
      >
        {([shared, grants]) => (
          <SharingList
            shared={shared}
            grants={grants}
            people={people}
            crews={crews}
            ownerId={ownerId}
            busy={action.busy}
            disabled={!online || action.busy}
            onGrant={(person, access, clear) =>
              change(
                () => reports.grant(siteId, reportId, person, access),
                clear,
              )
            }
            onRevoke={(person) =>
              change(() => reports.revoke(siteId, reportId, person))
            }
            onShare={(audience, access, clear) =>
              change(
                () => sharing.share(siteId, reportId, audience, access),
                clear,
              )
            }
            onUnshare={(audience) =>
              change(() => sharing.unshare(siteId, reportId, audience))
            }
            onBlock={(person, clear) =>
              change(() => sharing.block(siteId, reportId, person), clear)
            }
            onUnblock={(person) =>
              change(() => sharing.unblock(siteId, reportId, person))
            }
          />
        )}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

type Audience = Sharing["audiences"][number]["audience"];

export function SharingList({
  shared,
  grants,
  people,
  crews,
  ownerId,
  busy,
  disabled,
  onGrant,
  onRevoke,
  onShare,
  onUnshare,
  onBlock,
  onUnblock,
}: {
  shared: Sharing;
  grants: readonly ReportGrant[];
  people: readonly SitePerson[];
  crews: readonly SiteCrew[];
  ownerId: string;
  /** While a change is on its way. */
  busy: boolean;
  /** Nothing can be sent now: busy, or offline. */
  disabled: boolean;
  /** Adding calls `clear` once it is saved. */
  onGrant: (
    person: string,
    access: ReportGrantAccess,
    clear: () => void,
  ) => void;
  onRevoke: (person: string) => void;
  onShare: (
    audience: Audience,
    access: ReportGrantAccess,
    clear: () => void,
  ) => void;
  onUnshare: (audience: Audience) => void;
  onBlock: (person: string, clear: () => void) => void;
  onUnblock: (person: string) => void;
}) {
  const [person, setPerson] = useState("");
  const [personAccess, setPersonAccess] = useState<ReportGrantAccess>("viewer");
  const [group, setGroup] = useState("");
  const [groupAccess, setGroupAccess] = useState<ReportGrantAccess>("viewer");
  const personForm = useSender(busy);
  const groupForm = useSender(busy);
  const blocked = shared.blocks.map(({ person_id }) => person_id);
  const givable = peopleToChoose(people, [ownerId, ...blocked]);
  const chosen = givable.find(({ id }) => id === person);
  const groups = audienceOptions(crews);
  const audience = groups.find(({ key }) => key === group);
  const remove = (name: string, onClick: () => void) => (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      aria-label={t("web.report-library.share.removeName", { name })}
      disabled={disabled}
      onClick={onClick}
    >
      {t("web.report-library.remove")}
    </button>
  );
  return (
    <>
      <h4>{t("web.report-library.share.given")}</h4>
      {grants.length + shared.audiences.length === 0 ? (
        <p className="rl-empty">{t("web.report-library.share.none")}</p>
      ) : (
        <ul className="rl-list">
          {shared.audiences.map(({ audience: to, name, access }) => (
            <li key={audienceKey(to)} className="rl-line">
              <span className="rl-row-text">
                <span>{audienceText(to, name)}</span>
                <small>{accessText(access)}</small>
              </span>
              {remove(audienceText(to, name), () => onUnshare(to))}
            </li>
          ))}
          {grants.map(({ person_id, name, access }) => (
            <li key={person_id} className="rl-line">
              <span className="rl-row-text">
                <span>{name}</span>
                <small>{accessText(access)}</small>
              </span>
              {remove(name, () => onRevoke(person_id))}
            </li>
          ))}
        </ul>
      )}

      <div className="rl-inline">
        <PersonChoice
          label={t("web.report-library.share.person")}
          people={givable}
          value={chosen?.id ?? ""}
          disabled={busy}
          onChange={setPerson}
        />
        <AccessChoice
          value={personAccess}
          disabled={busy}
          onChange={setPersonAccess}
        />
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={disabled || !chosen}
          aria-busy={personForm.sending || undefined}
          onClick={(event) => {
            if (!chosen) return;
            personForm.sends(event.currentTarget);
            onGrant(chosen.id, personAccess, () => setPerson(""));
          }}
        >
          {t("web.report-library.share.withPerson")}
        </button>
      </div>
      <div className="rl-inline">
        <Choice
          label={t("web.report-library.share.group")}
          value={audience?.key ?? ""}
          disabled={busy}
          onChange={setGroup}
        >
          <option value="">{t("web.report-library.share.chooseGroup")}</option>
          {groups.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Choice>
        <AccessChoice
          value={groupAccess}
          disabled={busy}
          onChange={setGroupAccess}
        />
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={disabled || !audience}
          aria-busy={groupForm.sending || undefined}
          onClick={(event) => {
            if (!audience) return;
            groupForm.sends(event.currentTarget);
            onShare(audience.audience, groupAccess, () => setGroup(""));
          }}
        >
          {t("web.report-library.share.withGroup")}
        </button>
      </div>
      <p className="rl-help">{t("web.report-library.share.records")}</p>

      <h4>{t("web.report-library.share.readers")}</h4>
      {shared.readers.length === 0 ? (
        <p className="rl-empty">{t("web.report-library.share.onlyYou")}</p>
      ) : (
        <ul className="rl-list">
          {shared.readers.map(({ person_id, name, access, through }) => (
            <li key={person_id} className="rl-line">
              <span className="rl-row-text">
                <span>{name}</span>
                <small>
                  {accessText(access)} · {reachText(through, crews)}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}

      <h4>{t("web.report-library.block.title")}</h4>
      <p className="rl-help">{t("web.report-library.block.help")}</p>
      {shared.blocks.length > 0 ? (
        <ul className="rl-list">
          {shared.blocks.map(({ person_id, name }) => (
            <li key={person_id} className="rl-line">
              <span>{name}</span>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-label={t("web.report-library.block.undoName", { name })}
                disabled={disabled}
                onClick={() => onUnblock(person_id)}
              >
                {t("web.report-library.block.undo")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <AddPerson
        label={t("web.report-library.block.person")}
        submit={t("web.report-library.block.add")}
        people={givable}
        busy={busy}
        disabled={disabled}
        onAdd={onBlock}
      />
    </>
  );
}
