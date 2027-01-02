import { t } from "@hum/i18n/web";
import {
  type AgentDetail,
  type AgentKey,
  type AgentWithKey,
  agentGrantCopy,
  agentGrantToast,
  type IssuedAgentKey,
  keyOffNote,
  mayMakeRoleEdit,
  openRoleEdit,
  type RoleEdit,
  revokeConfirm,
  roleEditChange,
  roleName,
  type Site,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import {
  type AgentSwitch,
  grantKeysOff,
  grantRefusal,
  siteGrantCount,
} from "../agent-grants-model.ts";
import type { AgentFailure, AgentsApi } from "../agents-api.ts";
import { agentsCopy } from "../agents-copy.ts";
import {
  agentFailureEffect,
  agentPageReducer,
  agentSubLine,
  issueKeyBlocked,
  keyDetail,
  mayUseKeys,
  onlyAdminLine,
  openAgentPage,
  programSource,
  revokedDetail,
  roleHolder,
  staleRolesMessage,
} from "../agents-model.ts";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { SourceTile } from "../audit/AuditEntry.tsx";
import {
  agentOffText,
  restoreMadeReadOnly,
} from "../off-since-restore-model.ts";
import { peopleCopy, refusedAction } from "../people-copy.ts";
import { shortDay } from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import {
  AgentGrants,
  AgentNeverGranted,
  AgentReadOnly,
} from "./AgentGrants.tsx";
import { AgentActivity } from "./AgentLastActivity.tsx";
import { CopyButton, copyText, LinkField } from "./CopyLink.tsx";
import {
  ChangeButton,
  PersonSkeleton,
  RoleChips,
  RoleEditor,
} from "./PersonPage.tsx";
import { ProgramBadge } from "./ProgramBadge.tsx";

/**
 * The key just issued, shown once at the top of the page (#557). It lives
 * only in this component's memory: never stored, logged or put in the URL.
 */
function KeyOnce({
  name,
  issued,
  comeIntoView,
  onDone,
}: {
  name: string;
  issued: IssuedAgentKey;
  /** Its button is far below this card, on a page that may be scrolled. */
  comeIntoView: boolean;
  onDone: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!comeIntoView) return;
    card.current?.scrollIntoView({ block: "center" });
    card.current
      ?.querySelector<HTMLElement>("button")
      ?.focus({ preventScroll: true });
  }, [comeIntoView, issued]);
  return (
    <section ref={card} className="link-card agent-key-once">
      <h2 className="link-card-title agent-key-once-title">
        <Icon id="key" size={iconSize.compact} />
        {agentsCopy.onceTitle(name)}
      </h2>
      <div className="link-card-copy">
        <LinkField url={issued.key} />
        <CopyButton
          label={agentsCopy.copy}
          onCopy={() => copyText(Promise.resolve(issued.key))}
        />
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={onDone}
        >
          {peopleCopy.done}
        </button>
      </div>
      <p className="link-card-help">{agentsCopy.onceHelp}</p>
    </section>
  );
}

function RevokeConfirm({
  agent,
  agentKey,
  busy,
  onRevoke,
  onKeep,
}: {
  agent: Pick<AgentDetail, "name" | "waiting_proposals">;
  agentKey: AgentKey;
  busy: boolean;
  onRevoke: () => void;
  onKeep: () => void;
}) {
  const words = revokeConfirm(agent.name, agent.waiting_proposals);
  return (
    <Modal
      width={480}
      className="agent-revoke"
      title={words.title}
      intro={words.body}
      busy={busy}
      onClose={onKeep}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onRevoke();
      }}
      note={null}
      body={
        <p className="agent-keybox">
          <Icon id="key" size={iconSize.compact} />
          {agentsCopy.keyEndingIn}{" "}
          <span className="agent-mono">{agentKey.last_four}</span>
        </p>
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            // biome-ignore lint/a11y/noAutofocus: the dialog opens on the safe choice
            autoFocus
            onClick={onKeep}
          >
            {words.keep}
          </button>
          <button
            type="submit"
            className="hum-btn is-destructive"
            aria-busy={busy}
          >
            {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
            {words.revoke}
          </button>
        </>
      }
    />
  );
}

/** The #51 role list: a company-level role first, then each site's roles. */
function AgentRoles({
  agent,
  hideGrantCount,
  online,
  editing,
  busy,
  onEdit,
  onSave,
  onCancel,
}: {
  agent: AgentDetail;
  hideGrantCount: boolean;
  online: boolean;
  editing: RoleEdit | null;
  busy: boolean;
  onEdit: (edit: RoleEdit) => void;
  onSave: (edit: RoleEdit) => void;
  onCancel: () => void;
}) {
  const holder = roleHolder(agent);
  const editor = editing ? (
    <RoleEditor
      person={holder}
      edit={editing}
      busy={busy}
      onEdit={onEdit}
      onSave={onSave}
      onCancel={onCancel}
    />
  ) : null;
  const open = (edit: RoleEdit) =>
    online && !editing && mayMakeRoleEdit(holder, edit) ? edit : null;
  const companyEdit = open(openRoleEdit(holder, { scope: "company" }));
  const count = (siteId: string) => {
    const text = hideGrantCount ? null : siteGrantCount(agent, siteId);
    return text ? <span className="agent-grant-count">{text}</span> : null;
  };
  const addEdit = agent.addable_sites[0]
    ? open(
        openRoleEdit(holder, {
          scope: "site",
          site_id: agent.addable_sites[0].id,
        }),
      )
    : null;
  return (
    <section className="person-section">
      <div className="person-section-head">
        <h2 className="person-section-title">{agentsCopy.roles}</h2>
      </div>
      <ul className="person-rows">
        {agent.company_role || agent.may_edit_company_role ? (
          <li className="site-role-row">
            <span className="role-site" aria-hidden="true">
              <Icon id="building" size={iconSize.small} />
            </span>
            <span className="site-role-name">
              {agent.company_role
                ? `${roleName(agent.company_role)} · ${peopleCopy.everySite}`
                : peopleCopy.noCompanyRole}
            </span>
            {companyEdit ? (
              <ChangeButton
                label={peopleCopy.changeCompanyRole}
                onClick={() => onEdit(companyEdit)}
              />
            ) : null}
            {editing?.scope === "company" ? editor : null}
          </li>
        ) : null}
        {agent.sites.map((s) => {
          const change = open(
            openRoleEdit(holder, { scope: "site", site_id: s.id }),
          );
          return (
            <li key={s.id} className="site-role-row">
              <span className="role-site" aria-hidden="true">
                {s.code}
              </span>
              <span className="site-role-name">{s.name}</span>
              <span className="agent-role-cell">
                <RoleChips
                  roles={s.roles}
                  muted={false}
                  inherited={agent.company_role}
                />
                {count(s.id)}
              </span>
              {change ? (
                <ChangeButton
                  label={peopleCopy.changeRolesAt(s.name)}
                  onClick={() => onEdit(change)}
                />
              ) : null}
              {editing?.scope === "site" &&
              !editing.adding &&
              editing.site_id === s.id
                ? editor
                : null}
            </li>
          );
        })}
      </ul>
      {editing?.scope === "site" && editing.adding ? editor : null}
      {addEdit ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary person-section-more"
          onClick={() => onEdit(addEdit)}
        >
          <Icon id="plus" size={iconSize.compact} />
          {peopleCopy.giveAnotherSite}
        </button>
      ) : null}
      {!online && agent.sites.some((s) => s.may_edit) ? (
        <p className="person-note">{peopleCopy.rolesOffline}</p>
      ) : null}
    </section>
  );
}

/**
 * An outside agent's page (DESIGN.md "Agent detail", #571, #573): header,
 * roles, read-only, grants, never granted, keys, and Last activity on compact
 * layouts. Opened from its People row.
 */
export function AgentPage({
  id,
  issued,
  api,
  site,
  online,
  compact,
  notify,
  onFailure,
  onTaken,
  onShown,
  onChanged,
  onGone,
  onOpenTrail,
  offSince = null,
  onKeyIssued,
}: {
  id: string;
  /**
   * The agent and its key just added: the key shows once. Read on the first
   * render only; `onTaken` lets the caller drop its copy.
   */
  issued: AgentWithKey | null;
  onTaken: () => void;
  api: AgentsApi;
  site: Site;
  online: boolean;
  compact: boolean;
  notify: (message: string) => void;
  onFailure: (failure: AgentFailure, action?: string) => void;
  /** The agent as now shown, for the rail and the list. */
  onShown: (agent: AgentDetail) => void;
  /** Its roles or keys changed: the list reloads. */
  onChanged: () => void;
  /** Out of the Admin's sight, or gone: back to the list. */
  onGone: () => void;
  /** Opens the audit trail filtered to this agent; unset when it can't open. */
  onOpenTrail?: () => void;
  /** The day of the restore that switched it off, until a new key (#1487). */
  offSince?: string | null;
  onKeyIssued?: () => void;
}) {
  const [added] = useState(issued !== null);
  const [page, dispatch] = useReducer(agentPageReducer, null, () =>
    openAgentPage(issued?.agent ?? null),
  );
  const [shownKey, setShownKey] = useState<IssuedAgentKey | null>(
    issued?.key ?? null,
  );
  useEffect(() => {
    if (added) onTaken();
  }, [added, onTaken]);
  const sending = useRef(false);
  const detailRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++detailRequest.current;
    api.detail(id).then((result) => {
      if (request !== detailRequest.current) return;
      dispatch({ type: "loaded", result });
      if (result.ok) return;
      const effect = agentFailureEffect(result.error);
      if (effect === "stale") onGone();
      else onFailure(result.error);
    });
  }, [api, id, onFailure, onGone]);

  useEffect(() => {
    if (!added) load();
  }, [added, load]);
  // Someone else switched it on: what this page read is from before that.
  const keyIssuedHere = useRef(false);
  const wasOff = useRef(offSince !== null);
  useEffect(() => {
    if (wasOff.current && offSince === null && !keyIssuedHere.current) load();
    wasOff.current = offSince !== null;
  }, [offSince, load]);

  const agent = page.kind === "ready" ? page.agent : null;
  useEffect(() => {
    if (agent) onShown(agent);
  }, [agent, onShown]);

  const failed = (failure: AgentFailure, action?: string) => {
    sending.current = false;
    dispatch({ type: "refused" });
    if (
      agentFailureEffect(failure) === "stale" &&
      failure.error !== "roles_changed"
    ) {
      onGone();
      return;
    }
    onFailure(failure, action);
    if (failure.error !== "no_connection") load();
  };

  const answered = (next: AgentDetail | null) => {
    sending.current = false;
    detailRequest.current++;
    dispatch({ type: "answered", agent: next });
    if (next) onChanged();
    else onGone();
  };

  const saveRoles = (edit: RoleEdit) => {
    if (page.kind !== "ready" || sending.current || page.busy) return;
    sending.current = true;
    dispatch({ type: "started", action: "roles" });
    api.changeRoles(id, roleEditChange(edit)).then((result) => {
      if (result.ok) {
        if (result.value.agent)
          notify(peopleCopy.rolesChanged(result.value.agent.name));
        answered(result.value.agent);
        return;
      }
      const failure = result.error;
      const stale = staleRolesMessage(failure, page.agent.name);
      if (stale) {
        // What the editor offers changed since the page loaded (#287):
        // reloading brings it up to date.
        sending.current = false;
        dispatch({ type: "refused" });
        dispatch({ type: "edit_closed" });
        notify(stale);
        load();
        return;
      }
      failed(failure, refusedAction.roles);
    });
  };

  // A switch saves at once and is never queued: offline, it can't be pressed.
  const saveSwitch = (change: AgentSwitch) => {
    if (page.kind !== "ready" || sending.current || page.busy || !online)
      return;
    const shown = page.agent;
    sending.current = true;
    dispatch({ type: "switch_started", change });
    const request =
      change.kind === "grant"
        ? api.setGrant(id, {
            site_id: change.site_id,
            action: change.action,
            on: change.on,
          })
        : api.setReadOnly(id, { on: change.on });
    request.then((result) => {
      if (result.ok) {
        if (change.kind === "grant") {
          const updated = result.value.agent;
          const site = updated?.grants?.find(
            (g) => g.site_id === change.site_id,
          );
          if (updated && site)
            notify(
              agentGrantToast(
                shown.name,
                change.action,
                site.code,
                change.on,
                site.reviewed_actions?.includes(change.action),
                grantKeysOff(updated) || Boolean(updated.read_only),
              ),
            );
        }
        answered(result.value.agent);
        return;
      }
      const reason = grantRefusal(result.error);
      if (reason) {
        sending.current = false;
        dispatch({ type: "refused" });
        notify(reason);
        load();
        return;
      }
      failed(
        result.error,
        change.kind === "grant"
          ? agentsCopy.refusedGrants(shown.kind)
          : agentsCopy.refusedReadOnly(shown.kind),
      );
    });
  };

  const issueKey = () => {
    if (page.kind !== "ready" || sending.current || page.busy) return;
    if (!mayUseKeys(page.agent, online)) return;
    sending.current = true;
    dispatch({ type: "started", action: "issue" });
    api.issueKey(id).then((result) => {
      // The person it acts for lost access since the page loaded (#1008).
      if (!result.ok && result.error.error === "access_ended") {
        sending.current = false;
        dispatch({ type: "refused" });
        load();
        return;
      }
      if (!result.ok) return failed(result.error);
      keyIssuedHere.current = true;
      setShownKey(result.value.key);
      onKeyIssued?.();
      answered(result.value.agent);
    });
  };

  const revokeKey = (keyId: string) => {
    if (page.kind !== "ready" || sending.current || page.busy) return;
    sending.current = true;
    dispatch({ type: "started", action: "revoke" });
    api.revokeKey(id, keyId).then((result) => {
      if (!result.ok) return failed(result.error);
      setShownKey((was) => (was?.id === keyId ? null : was));
      answered(result.value.agent);
    });
  };

  if (page.kind === "loading") return <PersonSkeleton />;
  if (page.kind === "failed" || !agent) return null;

  const now = new Date();
  const keysUsable = mayUseKeys(agent, online);
  const revoking = agent.keys.find((k) => k.id === page.revoking) ?? null;
  const addedDay = shortDay(agent.added_at, now, undefined, site.time_zone);
  const keyOff = keyOffNote(agent, (iso) => shortDay(iso, now));
  const issueBlocked = issueKeyBlocked(agent);
  const offText = offSince === null ? null : agentOffText(offSince);
  // The new key takes this read-only away, so nothing here calls it a choice.
  const byRestore = offText !== null && restoreMadeReadOnly(agent);

  return (
    <div className="person-page agent-page">
      {shownKey ? (
        <KeyOnce
          name={agent.name}
          issued={shownKey}
          comeIntoView={keyIssuedHere.current}
          onDone={() => setShownKey(null)}
        />
      ) : null}

      <header className="person-head agent-head">
        <SourceTile source={programSource(agent)} />
        <div className="person-head-text">
          <span className="agent-head-badge">
            <ProgramBadge kind={agent.kind} />
          </span>
          <h1 className="hum-type-title-page person-name">{agent.name}</h1>
          <p className="person-email">{agentSubLine(agent)}</p>
          <p className="agent-added">
            {agent.added_by
              ? agentsCopy.addedBy(agent.added_by, addedDay)
              : agentsCopy.addedOn(addedDay)}
          </p>
        </div>
        {offText ? (
          <Badge icon="lock" className="person-head-pill">
            {offText}
          </Badge>
        ) : agent.revoked ? (
          <Badge icon="lock" className="person-head-pill">
            {agentsCopy.keyRevoked}
          </Badge>
        ) : agent.read_only ? (
          <Badge icon="hold" className="person-head-pill">
            {agentGrantCopy.readOnly}
          </Badge>
        ) : null}

        <SectionMenu scope=".person-page" headings="h2.person-section-title" />
      </header>

      {keyOff ? (
        <section className="ended-card">
          <Icon id="person" />
          <div>
            <h2 className="ended-card-title">{keyOff.title}</h2>
            <p className="ended-card-body">{keyOff.body}</p>
          </div>
        </section>
      ) : null}

      <AgentRoles
        agent={agent}
        hideGrantCount={byRestore || grantKeysOff(agent)}
        online={online}
        editing={page.editing}
        busy={page.busy === "roles"}
        onEdit={(edit) =>
          dispatch({
            type: page.editing ? "edit_changed" : "edit_opened",
            edit,
          })
        }
        onSave={saveRoles}
        onCancel={() => dispatch({ type: "edit_closed" })}
      />

      {byRestore ? null : (
        <AgentReadOnly
          agent={agent}
          online={online}
          saving={page.saving}
          disabled={page.busy !== null}
          adminLine={
            agent.may_act ? null : onlyAdminLine(agent.name, agent.admins)
          }
          onSwitch={saveSwitch}
        />
      )}

      <AgentGrants
        agent={byRestore ? { ...agent, read_only: null } : agent}
        online={online}
        saving={page.saving}
        disabled={page.busy !== null}
        timeZone={site.time_zone}
        onSwitch={saveSwitch}
      />

      <AgentNeverGranted agent={agent} />

      <section className="person-section">
        <div className="person-section-head">
          <h2 className="person-section-title">{agentsCopy.key}</h2>
        </div>
        {agent.may_act && !online ? (
          <p className="person-note">{peopleCopy.offlineChange}</p>
        ) : null}
        <ul className="person-rows">
          {agent.keys.map((k) => (
            <li key={k.id} className="access-row agent-key-row">
              <Icon id="key" size={iconSize.compact} />
              <div className="agent-key-text">
                <p className="access-row-title">
                  {agentsCopy.keyEndingIn}{" "}
                  <span className="agent-mono">{k.last_four}</span>
                </p>
                <p className="access-row-help">
                  {keyDetail(k, now, site.time_zone, agent)}
                </p>
              </div>
              {agent.may_act ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!keysUsable || page.busy !== null}
                  onClick={() =>
                    dispatch({ type: "revoke_opened", keyId: k.id })
                  }
                >
                  {agentsCopy.revokeKey}
                </button>
              ) : null}
            </li>
          ))}
          {agent.revoked ? (
            <li className="access-row agent-key-row">
              <Icon id="ban" size={iconSize.compact} />
              <div className="agent-key-text">
                <p className="access-row-title">{agentsCopy.keyRevoked}</p>
                <p className="access-row-help">
                  {offText ?? revokedDetail(agent.revoked, now, site.time_zone)}
                </p>
              </div>
            </li>
          ) : null}
        </ul>
        {agent.may_act && issueBlocked ? (
          <p className="person-note">{issueBlocked}</p>
        ) : agent.may_act ? (
          <div className="agent-key-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              aria-busy={page.busy === "issue"}
              disabled={!keysUsable || page.busy !== null}
              onClick={issueKey}
            >
              {page.busy === "issue" ? (
                <span className="hum-spinner" aria-hidden="true" />
              ) : (
                <Icon id="key" size={iconSize.compact} />
              )}
              {offText
                ? t("web.offSinceRestore.issueKey")
                : agentsCopy.issueNewKey}
            </button>
          </div>
        ) : null}
      </section>

      {compact ? (
        <AgentActivity
          agent={agent}
          timeZone={site.time_zone}
          rail={false}
          onOpenTrail={onOpenTrail}
        />
      ) : null}

      {revoking && keysUsable ? (
        <RevokeConfirm
          agent={agent}
          agentKey={revoking}
          busy={page.busy === "revoke"}
          onRevoke={() => revokeKey(revoking.id)}
          onKeep={() => dispatch({ type: "revoke_closed" })}
        />
      ) : null}
    </div>
  );
}
