import { t } from "@hum/i18n/web";
import type {
  AutomationRule,
  AutomationRuleChoices,
  AutomationRulesError,
  AutomationRulesView,
  RuleEventKind,
  Site,
  UnavailableRule,
} from "@hum/session";
import {
  type FormEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { Select } from "@/select.tsx";
import type { Result } from "../api-call.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import type {
  AutomationRulesApi,
  RulesRefused,
} from "../automation-rules-api.ts";
import {
  type ActionRow,
  actionLabels,
  actionMisfits,
  actionsOffered,
  addedByLostSave,
  type ConditionDraft,
  conditionKinds,
  draftOfRule,
  emptyActions,
  emptyCondition,
  eventGroups,
  eventName,
  failureText,
  footAction,
  isDirty,
  listedRules,
  misfitNote,
  misfits,
  movedTo,
  overlapNotes,
  plainRule,
  previewAsk,
  previewMissing,
  type RuleDraft,
  ruleInput,
  ruleProblems,
  ruleSentence,
} from "../automation-rules-model.ts";
import { pageHeading } from "../focus-return.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
import { submitInPlace } from "../submit-in-place.ts";
import {
  ChooseChecks,
  ConditionRow,
  FillBlanks,
  RaiseWork,
  SuggestPurchase,
  TellPeople,
  UseChecklist,
  Warning,
} from "./RuleFields.tsx";
import { RulePreviewPanel, useRulePreview } from "./RulePreview.tsx";

/** One rule on its page: built and changed there, or read there by someone who has lost the role. */
export function RuleEditor({
  mayBuild,
  rule,
  rules,
  title,
  choices,
  site,
  admin,
  online,
  api,
  ask,
  reload,
  notify,
  onRule,
  onDirty,
  onRefusal,
  onLeave,
  onDone,
}: {
  mayBuild: boolean;
  /** As last saved, or null while a new one isn't. */
  rule: AutomationRule | null;
  /** The site's list as last read, in the order the rules run, with those Hum can't read. */
  rules: readonly (AutomationRule | UnavailableRule)[];
  title: string;
  choices: AutomationRuleChoices;
  site: Pick<Site, "id" | "name" | "time_zone">;
  admin: boolean;
  online: boolean;
  api: AutomationRulesApi;
  ask: (
    call: Promise<Result<AutomationRulesView, AutomationRulesError>>,
  ) => Promise<{ view: AutomationRulesView } | { refused: RulesRefused }>;
  reload: () => Promise<AutomationRulesView | null>;
  notify: (message: string, done?: boolean) => void;
  onRule: (rule: AutomationRule) => void;
  onDirty: (dirty: boolean) => void;
  /** Told of a preview Hum refused; `ask` tells of the rest itself. */
  onRefusal: (refusal: RulesRefused) => void;
  /** Asks first when something isn't saved. */
  onLeave: () => void;
  onDone: () => void;
}) {
  /** One for every try at this add, so one whose answer was lost isn't made twice. */
  const [newId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState(() => draftOfRule(rule));
  /** The rule this one goes above when it is saved, or null to keep its place. */
  const [above, setAbove] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  /** Words being typed; the preview waits until the field is left. */
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<RulesRefused | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<string | null>(null);
  const id = useId();

  const ruleId = rule?.id ?? newId;
  const edited = isDirty(draft, draftOfRule(rule));
  const dirty = edited || above !== null;
  const place = above ?? rule?.id;
  // Unchanged, it is asked about just as it is saved, so the answer's key fits it.
  const asked =
    rule && !edited
      ? {
          event: rule.event,
          conditions: rule.conditions,
          actions: rule.actions,
        }
      : previewAsk(draft);
  const preview = useRulePreview({
    api,
    site: site.id,
    ask:
      mayBuild && asked ? { ...asked, ...(place ? { id: place } : {}) } : null,
    waiting: typing || !online,
    onRefusal,
  });
  const others = rules.filter((r) => r.id !== ruleId);
  const at = rules.findIndex((r) => r.id === place);
  const overlaps = asked
    ? (overlapNotes(rules, choices, {
        id: ruleId,
        rule: asked,
        index: at < 0 ? others.length : at,
      }).get(ruleId) ?? [])
    : [];
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => {
    pageHeading()?.focus();
  }, []);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const set = (patch: Partial<RuleDraft>) => {
    setDraft((was) => ({ ...was, ...patch }));
    if (refused?.error === "invalid") setRefused(null);
  };
  const setRow = (key: string, patch: Partial<ConditionDraft>) =>
    set({
      conditions: draft.conditions.map((row) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    });

  const problems = tried ? ruleProblems(draft, choices) : {};
  const unfit = misfits(draft);
  const unfitActions = actionMisfits(draft);
  const misfit = misfitNote(draft);
  const action = footAction(rule, {
    dirty,
    fresh: preview.key !== null,
    admin,
  });
  const sentence = ruleSentence(draft);

  const adopt = (saved: AutomationRule) => {
    onRule(saved);
    setDraft(draftOfRule(saved));
    setAbove(null);
    setTried(false);
  };
  const refuse = (failure: RulesRefused) => {
    flushSync(() => {
      setBusy(false);
      setRefused(failure);
      setAlert(failureText(failure, site.time_zone));
    });
  };

  const save = async () => {
    if (busy || !online || !mayBuild || misfit) return;
    flushSync(() => {
      setTried(true);
      setTyping(false);
    });
    if (Object.keys(ruleProblems(draft, choices)).length > 0) {
      if (!focusFirstWrong(form.current))
        document.getElementById(`${id}-add-action`)?.focus();
      return;
    }
    setBusy(true);
    setAlert(null);
    setRefused(null);
    const input = ruleInput(draft);
    let answer = await ask(
      rule ? api.edit(site.id, rule, input) : api.add(site.id, newId, input),
    );
    if ("view" in answer && above) {
      const list = listedRules(answer.view);
      const rest = list.filter((r) => r.id !== ruleId);
      const index = rest.findIndex((r) => r.id === above);
      if (index >= 0) {
        const saved = answer.view.rules.find((r) => r.id === ruleId);
        if (saved) onRule(saved);
        answer = await ask(api.reorder(site.id, movedTo(list, ruleId, index)));
      }
    }
    if ("view" in answer) {
      setAbove(null);
      const saved = answer.view.rules.find((r) => r.id === (rule?.id ?? newId));
      notify(t("web.automationRules.saved", { name: input.name }), true);
      if (!saved || saved.state.kind === "on") {
        onDone();
        return;
      }
      flushSync(() => {
        setBusy(false);
        adopt(saved);
      });
      if (primary.current?.disabled === false) primary.current.focus();
      else pageHeading()?.focus();
      return;
    }
    const failure = answer.refused;
    // What can be chosen may have changed too, so the fields say what is gone.
    const latest =
      failure.error === "invalid" || failure.error === "not_found"
        ? await reload()
        : null;
    const added = addedByLostSave(failure, latest?.rules ?? [], newId);
    refuse(failure);
    if (added) {
      onRule(added);
      setAlert(t("web.automationRules.alreadyAdded"));
    }
  };

  const switchOn = async () => {
    if (busy || !online || !mayBuild || !rule) return;
    setBusy(true);
    setAlert(null);
    setRefused(null);
    const key = rule.needs_preview ? preview.key : null;
    const answer = await ask(api.switchOn(site.id, rule, key));
    if ("view" in answer) {
      notify(t("web.automationRules.onNow", { name: rule.name }), true);
      onDone();
      return;
    }
    // Nothing is unsaved here, so the page can go on from the rule as it is now.
    const latest =
      answer.refused.error === "no_connection" ? null : await reload();
    const theirs = latest?.rules.find((r) => r.id === rule.id);
    if (theirs) adopt(theirs);
    if (answer.refused.error === "preview_needed") preview.again();
    refuse(answer.refused);
    if (primary.current?.disabled !== false) pageHeading()?.focus();
  };

  const showTheirs = async () => {
    setBusy(true);
    const latest = await reload();
    setBusy(false);
    if (!latest) {
      setAlert(t("web.automationRules.noAnswer"));
      return;
    }
    const theirs = latest.rules.find((r) => r.id === rule?.id);
    if (!theirs) {
      refuse({ error: "not_found" });
      return;
    }
    setAlert(null);
    setRefused(null);
    adopt(theirs);
    pageHeading()?.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action.kind === "save") void save();
  };

  const addCondition = () => {
    const key = crypto.randomUUID();
    focusNext.current = `${id}-${key}`;
    set({
      conditions: [...draft.conditions, { key, ...emptyCondition("") }],
    });
  };
  const addAction = (row: ActionRow) => {
    focusNext.current = `${id}-${row}`;
    set({ [row]: emptyActions[row] });
  };
  const actionRow = (row: ActionRow) => ({
    id: `${id}-${row}`,
    misfit: unfitActions.includes(row),
    disabled: busy,
    onRemove: () => {
      focusNext.current = `${id}-add-action`;
      set({ [row]: null });
    },
  });
  const offered = actionsOffered(draft);
  const authorGone =
    rule?.state.kind === "paused_by_hum" && rule.state.reason === "author_gone";
  const waits = "waits" in action && action.waits;
  const note = alert
    ? null
    : !online
      ? t("web.automationRules.offlineHelp")
      : misfit
        ? misfit
        : rule?.state.kind === "restored" && !admin
          ? t("web.automationRules.adminOnly")
          : waits
            ? t("web.automationRules.waits")
            : action.kind === "resume" && authorGone
              ? t("web.automationRules.becomeAuthor")
              : null;
  const primaryLabel = {
    save: [t("web.automationRules.save"), t("web.automationRules.saving")],
    "switch-on": [
      t("web.automationRules.switchOn"),
      t("web.automationRules.switchingOn"),
    ],
    resume: [
      t("web.automationRules.resume"),
      t("web.automationRules.resuming"),
    ],
  };

  if (!mayBuild)
    return (
      <>
        <div className="sites-body">
          <div className="sites-title">
            <h1 className="hum-type-title-page">{title}</h1>
          </div>
          <div className="settings-page">
            <SheetNote
              tone="neutral"
              icon="lock"
              title={t("web.automationRules.noAccess")}
              body={t("web.automationRules.noAccessHelp", { site: site.name })}
            />
            <section className="form-panel">
              <dl className="automation-plain">
                {plainRule(draft).map(({ label, values }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    {values.map((value, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move, and two can say the same.
                      <dd key={index}>{value}</dd>
                    ))}
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
        <div className="settings-foot">
          <div className="settings-foot-row">
            {edited ? (
              <div className="settings-foot-note" role="status">
                <p>{t("web.automationRules.unsaved")}</p>
              </div>
            ) : null}
            <div className="settings-foot-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onLeave}
              >
                {t("web.automationRules.close")}
              </button>
            </div>
          </div>
        </div>
      </>
    );

  return (
    <>
      <div className="sites-body">
        <div className="sites-title">
          <h1 className="hum-type-title-page">{title}</h1>
        </div>
        <div className="settings-page is-wide automation-page">
          <div className="automation-editor">
            <form
              id={`${id}-form`}
              ref={form}
              className="automation-form"
              noValidate
              onSubmit={submitInPlace(submit)}
            >
              <section className="form-panel automation-name-panel">
                <Row
                  label={t("web.automationRules.name")}
                  error={problems.name}
                >
                  {(control) => (
                    <input
                      {...control}
                      className="hum-input"
                      value={draft.name}
                      disabled={busy}
                      onChange={(event) => set({ name: event.target.value })}
                    />
                  )}
                </Row>
              </section>

              <fieldset
                className="form-panel"
                aria-labelledby={`${id}-when`}
                aria-describedby={`${id}-when-help`}
              >
                <h2 id={`${id}-when`}>{t("web.automationRules.when")}</h2>
                <Row
                  label={t("web.automationRules.event")}
                  error={problems.event}
                >
                  {(control) => (
                    <Select
                      {...control}
                      value={draft.event}
                      disabled={busy}
                      onChange={(event) =>
                        set({ event: event.target.value as RuleEventKind })
                      }
                    >
                      <option value="" disabled>
                        {t("web.automationRules.chooseEvent")}
                      </option>
                      {eventGroups.map(({ label, events }) => (
                        <optgroup key={label} label={label}>
                          {events.map((event) => (
                            <option key={event} value={event}>
                              {eventName(event)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  )}
                </Row>
                <p id={`${id}-when-help`} className="at-help">
                  {t("web.automationRules.whenHelp")}
                </p>
              </fieldset>

              <fieldset
                className="form-panel"
                aria-labelledby={`${id}-if`}
                aria-describedby={`${id}-or`}
              >
                <h2 id={`${id}-if`}>{t("web.automationRules.if")}</h2>
                {draft.conditions.length === 0 ? (
                  <p>{t("web.automationRules.every.time")}</p>
                ) : null}
                {draft.conditions.map((row) => (
                  <ConditionRow
                    key={row.key}
                    id={`${id}-${row.key}`}
                    row={row}
                    kinds={conditionKinds(draft, row)}
                    choices={choices}
                    problem={problems[row.key]}
                    misfit={unfit.includes(row)}
                    disabled={busy}
                    onChange={(patch) => setRow(row.key, patch)}
                    onTyping={setTyping}
                    onRemove={() => {
                      focusNext.current = `${id}-add-condition`;
                      setTyping(false);
                      set({
                        conditions: draft.conditions.filter(
                          (other) => other !== row,
                        ),
                      });
                    }}
                  />
                ))}
                <button
                  id={`${id}-add-condition`}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy}
                  onClick={addCondition}
                >
                  <Icon id="plus" size={16} />
                  {t("web.automationRules.addCondition")}
                </button>
                <p id={`${id}-or`} className="at-help">
                  {t("web.automationRules.or")}
                </p>
              </fieldset>

              <fieldset className="form-panel" aria-labelledby={`${id}-then`}>
                <h2 id={`${id}-then`} tabIndex={-1}>
                  {t("web.automationRules.then")}
                </h2>
                {draft.fill ? (
                  <FillBlanks
                    {...actionRow("fill")}
                    draft={draft}
                    fill={draft.fill}
                    choices={choices}
                    problems={problems}
                    onChange={(fill) => set({ fill })}
                  />
                ) : null}
                {draft.readiness ? (
                  <ChooseChecks
                    {...actionRow("readiness")}
                    checks={draft.readiness}
                    problem={problems.readiness}
                    onChange={(readiness) => set({ readiness })}
                  />
                ) : null}
                {draft.checklist ? (
                  <UseChecklist
                    {...actionRow("checklist")}
                    checklist={draft.checklist}
                    choices={choices}
                    problem={problems.checklist}
                    onChange={(checklist) => set({ checklist })}
                  />
                ) : null}
                {draft.raise ? (
                  <RaiseWork
                    {...actionRow("raise")}
                    work={draft.raise}
                    problems={problems}
                    onChange={(raise) => set({ raise })}
                    onTyping={setTyping}
                  />
                ) : null}
                {draft.purchase ? (
                  <SuggestPurchase
                    {...actionRow("purchase")}
                    purchase={draft.purchase}
                    choices={choices}
                    problems={problems}
                    onChange={(purchase) => set({ purchase })}
                    onTyping={setTyping}
                  />
                ) : null}
                {draft.notify ? (
                  <TellPeople
                    {...actionRow("notify")}
                    notify={draft.notify}
                    choices={choices}
                    problem={problems.notify}
                    onChange={(notify) => set({ notify })}
                  />
                ) : null}
                {overlaps.map(({ key, above: higher, text }) => (
                  <div key={key} className="automation-overlap">
                    <Warning text={text} />
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      disabled={busy}
                      onClick={() => {
                        focusNext.current = `${id}-then`;
                        setAbove(higher);
                      }}
                    >
                      {t("web.automationRules.moveUp")}
                    </button>
                  </div>
                ))}
                {offered.length ? (
                  <MenuTrigger>
                    <button
                      id={`${id}-add-action`}
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-describedby={
                        problems.actions ? `${id}-no-action` : undefined
                      }
                      disabled={busy}
                    >
                      <Icon id="plus" size={16} />
                      {t("web.automationRules.addAction")}
                    </button>
                    <Menu aria-label={t("web.automationRules.addAction")}>
                      {offered.map((row) => (
                        <MenuItem
                          key={row}
                          id={row}
                          onAction={() => addAction(row)}
                        >
                          {actionLabels[row]}
                        </MenuItem>
                      ))}
                    </Menu>
                  </MenuTrigger>
                ) : null}
                {problems.actions ? (
                  <p
                    id={`${id}-no-action`}
                    className="hum-field-error"
                    role="alert"
                  >
                    {problems.actions}
                  </p>
                ) : null}
              </fieldset>
            </form>
            <RulePreviewPanel
              preview={preview}
              draft={draft}
              missing={previewMissing(draft)}
              online={online}
              timeZone={site.time_zone}
            />
            {sentence ? (
              <section
                className="automation-readback"
                aria-label={t("web.automationRules.readBack")}
              >
                <p>{sentence}</p>
              </section>
            ) : null}
          </div>
        </div>
      </div>

      <div ref={liftToast} className="settings-foot">
        <div className="settings-foot-row automation-foot">
          {alert || note ? (
            <div
              className={`settings-foot-note${alert ? " is-error" : ""}`}
              role={alert ? "alert" : "status"}
            >
              {alert ? <Icon id="alert" size={16} /> : null}
              <p>{alert ?? note}</p>
            </div>
          ) : null}
          <div className="settings-foot-actions">
            {refused?.error === "automation_rule_changed" && dirty ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy || !online}
                onClick={() => void showTheirs()}
              >
                {t("web.automationRules.showTheirs")}
              </button>
            ) : null}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={onLeave}
            >
              {rule && !dirty
                ? t("web.automationRules.close")
                : t("web.automationRules.cancel")}
            </button>
            {action.kind === "none" || action.kind === "admin-only" ? null : (
              <button
                ref={primary}
                type={action.kind === "save" ? "submit" : "button"}
                form={action.kind === "save" ? `${id}-form` : undefined}
                className="hum-btn hum-btn--primary"
                aria-busy={busy || undefined}
                aria-disabled={busy || undefined}
                disabled={
                  !online ||
                  waits ||
                  (action.kind === "save" && misfit !== null)
                }
                onClick={
                  action.kind === "save" ? undefined : () => void switchOn()
                }
              >
                {primaryLabel[action.kind][busy ? 1 : 0]}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
