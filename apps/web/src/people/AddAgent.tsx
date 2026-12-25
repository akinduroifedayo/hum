import {
  COMPANY_ROLES,
  type PersonRow,
  type RoleToggleNotice,
  rolesOfferedAt,
  roleToggleNotice,
  type Site,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  type FormEvent,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import type { AgentsApi } from "../agents-api.ts";
import { agentsCopy } from "../agents-copy.ts";
import {
  type AgentAddEvent,
  type AgentAddStatus,
  actsForChoices,
  agentFormReducer,
  agentProblemMessage,
  agentRequest,
  openAgentForm,
} from "../agents-model.ts";
import { Field, SheetNote } from "../auth/Field.tsx";
import { authCopy } from "../auth-copy.ts";
import { peopleCopy } from "../people-copy.ts";
import { requesterClearedBy, sitesLeft } from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RolePicker, SitePicker } from "./RolePicker.tsx";

export type AgentAddOutcome = Extract<
  AgentAddStatus,
  { kind: "added" } | { kind: "failed" }
>;

/**
 * Add agent (DESIGN.md "Add agent", #571): name, who it acts for, and roles
 * in the same editor a person gets (#51). The answer carries the key, which
 * the agent page shows once.
 */
export function AddAgent({
  site,
  sites,
  people,
  mayGiveCompanyRole,
  signInSites,
  online,
  api,
  onDone,
  onCancel,
}: {
  site: Site;
  /** Sites where the signed-in person may give roles. */
  sites: readonly Site[];
  people: readonly PersonRow[];
  mayGiveCompanyRole: boolean;
  signInSites: readonly string[];
  online: boolean;
  api: AgentsApi;
  onDone: (outcome: AgentAddOutcome) => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const [form, dispatch] = useReducer(agentFormReducer, undefined, () =>
    openAgentForm(site.id, signInSites),
  );
  const { values, status } = form;
  const editing = status.kind === "editing" ? status : null;
  const problem = editing?.problem ?? null;
  const note = editing?.note ?? null;
  const busy = status.kind === "adding";

  useEffect(() => {
    if (status.kind === "added" || status.kind === "failed") onDone(status);
  }, [status, onDone]);

  useEffect(() => {
    if (problem)
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], input')
        ?.focus();
  }, [problem]);

  // Add stands at the foot of a long form and the note at its head.
  useEffect(() => {
    if (note)
      formRef.current
        ?.querySelector(".auth-note")
        ?.scrollIntoView({ block: "center" });
  }, [note]);

  // The one line under a site's roles saying what the last pick cleared
  // (#287); it goes at the next change or submit.
  const [cleared, setCleared] = useState<{
    indexes: readonly number[];
    notice: RoleToggleNotice;
  } | null>(null);
  const change = (event: AgentAddEvent) => {
    const notice =
      event.type === "role_toggled"
        ? roleToggleNotice(values.sites[event.index]?.roles ?? [], event.role)
        : null;
    const companyCleared =
      event.type === "company_picked"
        ? requesterClearedBy({ ...values, email: "" })
        : [];
    setCleared(
      notice && event.type === "role_toggled"
        ? { indexes: [event.index], notice }
        : companyCleared.length > 0
          ? { indexes: companyCleared, notice: "requester_cleared" }
          : null,
    );
    dispatch(event);
  };
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "";
  const noticeAt = (index: number, siteId: string) =>
    !cleared?.indexes.includes(index)
      ? null
      : cleared.notice === "others_cleared"
        ? peopleCopy.othersCleared(siteName(siteId))
        : peopleCopy.requesterCleared;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setCleared(null);
    const event = { type: "submitted", online } as const;
    const next = agentFormReducer(form, event);
    dispatch(event);
    if (next.status.kind !== "adding" || sending.current) return;
    sending.current = true;
    api.add(agentRequest(next.values)).then((result) => {
      sending.current = false;
      dispatch({ type: "answered", result });
    });
  };

  const errorFor = (field: "name" | "acts_for") =>
    problem?.field === field
      ? agentProblemMessage(problem.field, problem.problem)
      : null;
  const rolesError =
    problem && (problem.field === "roles" || problem.field === "sites")
      ? agentProblemMessage(problem.field, problem.problem)
      : null;
  const left = sitesLeft(sites, { ...values, email: "" });
  const offeredAt = (siteId: string) =>
    rolesOfferedAt(signInSites, siteId, [], values.companyRole ?? null);
  const choices = actsForChoices(people);

  return (
    <form
      ref={formRef}
      className="add-person"
      aria-labelledby={titleId}
      onSubmit={submit}
      noValidate
    >
      <header className="add-head">
        <h1 id={titleId} className="hum-type-title-page">
          {agentsCopy.addAgent}
        </h1>
      </header>
      {note === "no_connection" ? (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          title={peopleCopy.offlineTitle}
          body={peopleCopy.offlineChange}
        />
      ) : note === "server_error" ? (
        <SheetNote
          tone="neutral"
          title={authCopy.serverErrorTitle}
          body={authCopy.serverErrorBody}
        />
      ) : null}
      <div className={`add-fields${busy ? " is-busy" : ""}`}>
        <div className="form-panel add-pair">
          <Field label={agentsCopy.name} error={errorFor("name")}>
            {(control) => (
              <input
                {...control}
                className="hum-input auth-input"
                autoComplete="off"
                readOnly={busy}
                value={values.name}
                onChange={(e) =>
                  change({ type: "named", value: e.target.value })
                }
              />
            )}
          </Field>
          <Field label={agentsCopy.actsForLabel} error={errorFor("acts_for")}>
            {(control) => (
              <Select
                {...control}
                disabled={busy}
                value={values.actsFor ?? ""}
                onChange={(e) =>
                  change({
                    type: "acts_for_picked",
                    personId: e.target.value || null,
                  })
                }
              >
                <option value="">{agentsCopy.nobody}</option>
                {choices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <section className="form-panel add-places">
          <h2>{agentsCopy.roles}</h2>
          {values.sites.map((row, index) => (
            <div key={row.site_id} className="add-site">
              <div className="add-site-picker-row">
                <SitePicker
                  value={row.site_id}
                  sites={sites.filter(
                    (s) =>
                      s.id === row.site_id || left.some((l) => l.id === s.id),
                  )}
                  busy={busy}
                  onPick={(siteId) =>
                    change({ type: "site_picked", index, siteId })
                  }
                />
              </div>
              <RolePicker
                title={peopleCopy.rolesAt(siteName(row.site_id))}
                aside={peopleCopy.siteRolesAside(offeredAt(row.site_id))}
                pick="many"
                name={`agent-roles-${index}`}
                roles={offeredAt(row.site_id)}
                picked={row.roles}
                notice={noticeAt(index, row.site_id)}
                busy={busy}
                onPick={(role) => change({ type: "role_toggled", index, role })}
                onRemove={
                  index === 0
                    ? undefined
                    : () => change({ type: "site_removed", index })
                }
              />
            </div>
          ))}
          {values.companyRole !== undefined ? (
            <RolePicker
              title={peopleCopy.companyRole}
              aside={peopleCopy.appliesEverywhere}
              pick="one"
              name="agent-company-role"
              roles={COMPANY_ROLES}
              picked={values.companyRole ? [values.companyRole] : []}
              busy={busy}
              onPick={(role) => change({ type: "company_picked", role })}
              onRemove={() => change({ type: "company_removed" })}
            />
          ) : null}
          {rolesError ? (
            <p className="hum-field-error auth-error" role="alert">
              <span>
                <Icon id="alert" size={iconSize.compact} />
                {rolesError}
              </span>
            </p>
          ) : null}
          <div className="add-more">
            {left[0] ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={() =>
                  left[0] && change({ type: "site_added", siteId: left[0].id })
                }
              >
                <Icon id="plus" size={iconSize.compact} />
                {peopleCopy.giveAnotherSite}
              </button>
            ) : null}
            {mayGiveCompanyRole && values.companyRole === undefined ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={() => change({ type: "company_opened" })}
              >
                <Icon id="plus" size={iconSize.compact} />
                {peopleCopy.giveCompanyRole}
              </button>
            ) : null}
          </div>
        </section>
      </div>
      <div className="add-foot">
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          aria-busy={busy}
        >
          {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
          {agentsCopy.addAndIssue}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {peopleCopy.cancel}
        </button>
      </div>
    </form>
  );
}
