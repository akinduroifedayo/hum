import { t } from "@hum/i18n/web";
import {
  type AutomationRule,
  type AutomationRuleChoices,
  type AutomationRulesError,
  type AutomationRulesView,
  type RuleEventKind,
  ruleEventLabel,
  type Site,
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
import type {
  AutomationRulesApi,
  RulesRefused,
} from "../automation-rules-api.ts";
import {
  addedByLostSave,
  type ConditionDraft,
  conditionKinds,
  draftOfRule,
  eventGroups,
  failureText,
  footAction,
  isDirty,
  misfits,
  previewMissing,
  type RuleDraft,
  ruleInput,
  ruleProblems,
  ruleQuestion,
  ruleSentence,
} from "../automation-rules-model.ts";
import { pageHeading } from "../focus-return.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
import { submitInPlace } from "../submit-in-place.ts";
import { CallWebhook, ConditionRow, TellPeople } from "./RuleFields.tsx";
import { RulePreviewPanel, useRulePreview } from "./RulePreview.tsx";

export function RuleEditor({
  rule,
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
  onLeave,
  onDone,
}: {
  /** As last saved, or null while a new one isn't. */
  rule: AutomationRule | null;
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
  /** Asks first when something isn't saved. */
  onLeave: () => void;
  onDone: () => void;
}) {
  /** One for every try at this add, so one whose answer was lost isn't made twice. */
  const [newId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState(() => draftOfRule(rule));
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

  const preview = useRulePreview({
    api,
    site: site.id,
    question: ruleQuestion(draft),
    waiting: typing || !online,
  });

  const dirty = isDirty(draft, draftOfRule(rule));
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

  const problems = tried ? ruleProblems(draft) : {};
  const unfit = misfits(draft);
  const action = footAction(rule, {
    dirty,
    fresh: preview.key !== null,
    admin,
  });
  const sentence = ruleSentence(draft);

  const adopt = (saved: AutomationRule) => {
    onRule(saved);
    setDraft(draftOfRule(saved));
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
    if (busy || !online || unfit.length > 0) return;
    flushSync(() => {
      setTried(true);
      setTyping(false);
    });
    if (Object.keys(ruleProblems(draft)).length > 0) {
      if (!focusFirstWrong(form.current))
        document.getElementById(`${id}-add-action`)?.focus();
      return;
    }
    setBusy(true);
    setAlert(null);
    setRefused(null);
    const input = ruleInput(draft);
    const answer = await ask(
      rule ? api.edit(site.id, rule, input) : api.add(site.id, newId, input),
    );
    if ("view" in answer) {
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
    if (busy || !online || !rule) return;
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
      conditions: [...draft.conditions, { key, kind: "", value: "", name: "" }],
    });
  };
  const addWebhook = () => {
    const key = crypto.randomUUID();
    focusNext.current = `${id}-${key}`;
    set({ webhooks: [...draft.webhooks, { key, id: "", name: "" }] });
  };
  const noAction = !draft.notify && !draft.webhooks.length;
  const authorGone =
    rule?.state.kind === "paused_by_hum" && rule.state.reason === "author_gone";
  const waits = "waits" in action && action.waits;
  const note = alert
    ? null
    : !online
      ? t("web.automationRules.offlineHelp")
      : unfit.length
        ? t("web.automationRules.misfitFoot")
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
                              {ruleEventLabel(event)}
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
                <h2 id={`${id}-then`}>{t("web.automationRules.then")}</h2>
                {draft.notify ? (
                  <TellPeople
                    id={`${id}-tell`}
                    notify={draft.notify}
                    choices={choices}
                    problem={problems.actions}
                    disabled={busy}
                    onChange={(notify) => set({ notify })}
                    onRemove={() => {
                      focusNext.current = `${id}-add-action`;
                      set({ notify: null });
                    }}
                  />
                ) : null}
                {draft.webhooks.map((webhook) => (
                  <CallWebhook
                    key={webhook.key}
                    id={`${id}-${webhook.key}`}
                    webhook={webhook}
                    taken={draft.webhooks
                      .filter((other) => other !== webhook)
                      .map((other) => other.id)}
                    choices={choices}
                    problem={problems[webhook.key]}
                    disabled={busy}
                    onChange={(picked) =>
                      set({
                        webhooks: draft.webhooks.map((other) =>
                          other === webhook ? { ...webhook, ...picked } : other,
                        ),
                      })
                    }
                    onRemove={() => {
                      focusNext.current = `${id}-add-action`;
                      set({
                        webhooks: draft.webhooks.filter(
                          (other) => other !== webhook,
                        ),
                      });
                    }}
                  />
                ))}
                <MenuTrigger>
                  <button
                    id={`${id}-add-action`}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    aria-describedby={
                      noAction && problems.actions
                        ? `${id}-no-action`
                        : undefined
                    }
                    disabled={busy}
                  >
                    <Icon id="plus" size={16} />
                    {t("web.automationRules.addAction")}
                  </button>
                  <Menu aria-label={t("web.automationRules.addAction")}>
                    {draft.notify ? null : (
                      <MenuItem
                        onAction={() => {
                          focusNext.current = `${id}-tell`;
                          set({ notify: { people: [], roles: [], crews: [] } });
                        }}
                      >
                        {t("web.automationRules.tell")}
                      </MenuItem>
                    )}
                    <MenuItem onAction={addWebhook}>
                      {t("web.automationRules.webhook")}
                    </MenuItem>
                  </Menu>
                </MenuTrigger>
                {noAction && problems.actions ? (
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
                  (action.kind === "save" && unfit.length > 0)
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
