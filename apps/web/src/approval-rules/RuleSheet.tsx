import { t } from "@hum/i18n/web";
import {
  type ApprovalChoices,
  type ApprovalRule,
  type ApprovalRuleInput,
  type ApprovalRulesError,
  type ApprovalRulesView,
  approvalRoles,
  estimatedCostText,
  type Role,
  roleName,
  type WorkType,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { AiSwitch } from "../ai/AiSettingsPage.tsx";
import type { Failure } from "../api-call.ts";
import {
  draftConditions,
  draftOfRule,
  failureText,
  overlapAbove,
  pickedPlace,
  type RuleDraft,
  type RuleProblems,
  refusedText,
  ruleInput,
  ruleProblems,
  typedPlace,
} from "../approval-rules-model.ts";
import { Impact, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import { onChoice } from "../segments.ts";
import { changed, focusFirstWrong } from "../shell/field-check.ts";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import { submitInPlace } from "../submit-in-place.ts";

type Refused = Failure<ApprovalRulesError>;

/** Adding a rule, or editing one, over the list. */
export function RuleSheet({
  rule: opened,
  view,
  choices,
  site,
  online,
  onSave,
  onReload,
  onClose,
}: {
  /** Null adds one, at the end of the list and switched on. */
  rule: ApprovalRule | null;
  view: ApprovalRulesView;
  choices: ApprovalChoices;
  site: { name: string; time_zone: string };
  online: boolean;
  /** `above` is the rule Move up put it above, or null. Resolves to what refused it. */
  onSave: (
    rule: ApprovalRule | null,
    input: ApprovalRuleInput,
    above: string | null,
    newId: string,
  ) => Promise<Refused | null>;
  onReload: () => Promise<ApprovalRulesView | null>;
  onClose: () => void;
}) {
  const [rule, setRule] = useState(opened);
  /** One for every try at this add, so one whose answer was lost isn't made twice. */
  const [newId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState(() => draftOfRule(opened));
  const [above, setAbove] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const { currency, rules } = view;

  const set = (patch: Partial<RuleDraft>) => {
    setDraft((was) => ({ ...was, ...patch }));
    if (refused?.error === "invalid") setRefused(null);
  };
  const own = tried ? ruleProblems(draft, currency, choices.places) : {};
  const problems: RuleProblems =
    refused?.error === "invalid"
      ? { ...own, ...refusedText(refused.field) }
      : own;
  const alert =
    refused && !(refused.error === "invalid" && problems[refused.field])
      ? refused.error === "approval_order_changed"
        ? t("web.approvalRules.targetGone")
        : failureText(refused, site.time_zone)
      : null;

  // A place that was removed stays in the list while it is still chosen.
  const chosen = draft.place;
  const places = useMemo(() => {
    const offered = choices.places.filter(
      (p) => !p.retired || p.id === rule?.place?.id || p.id === chosen?.id,
    );
    return chosen && !offered.some((p) => p.id === chosen.id)
      ? [chosen, ...offered]
      : offered;
  }, [choices.places, rule, chosen]);

  const position = rule
    ? rules.findIndex((r) => r.id === rule.id)
    : rules.length;
  const target = rules.findIndex((r) => r.id === above);
  const conditions = draftConditions(draft);
  // A new rule matches everything until something is typed.
  const higher =
    conditions &&
    (rule || changed(draft, draftOfRule(null))) &&
    overlapAbove(
      rules,
      { ...conditions, id: rule?.id, enabled: rule?.enabled ?? true },
      target < 0 ? position : Math.min(position, target),
      choices.places,
    );
  const holders = choices.people.filter((p) =>
    p.roles.some((r) => r === draft.role),
  ).length;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !online) return;
    if (Object.keys(ruleProblems(draft, currency, choices.places)).length > 0) {
      flushSync(() => setTried(true));
      focusFirstWrong(form.current);
      return;
    }
    setTried(true);
    setBusy(true);
    setRefused(null);
    const failure = await onSave(rule, ruleInput(draft), above, newId);
    if (!failure) return;
    const added =
      failure.error === "id_taken"
        ? (await onReload())?.rules.find((r) => r.id === newId)
        : undefined;
    flushSync(() => {
      setBusy(false);
      // The overlap notice then reads from where the rule really is.
      if (failure.error === "approval_order_changed") setAbove(null);
      // Saving again edits it as first added, so anyone's change since is told.
      if (added) setRule({ ...added, version: 1 });
      setRefused(failure);
    });
    focusFirstWrong(form.current);
  };

  const showTheirs = async () => {
    setBusy(true);
    const latest = await onReload();
    setBusy(false);
    if (!latest) return;
    const theirs = latest.rules.find((r) => r.id === rule?.id);
    if (!theirs) {
      setRefused({ error: "not_found" });
      return;
    }
    setRule(theirs);
    setDraft(draftOfRule(theirs));
    setAbove(null);
    setTried(false);
    setRefused(null);
  };

  return (
    <WeekSheet
      labelledBy={`${id}-title`}
      title={
        rule ? t("web.approvalRules.editTitle") : t("web.approvalRules.add")
      }
      busy={busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          {alert ? (
            <SheetNote
              tone="redline"
              icon="alert"
              body={alert}
              action={
                refused?.error === "approval_rule_changed" ? (
                  <Secondary
                    busy={busy}
                    label={t("web.approvalRules.showTheirs")}
                    onClick={() => void showTheirs()}
                  />
                ) : undefined
              }
            />
          ) : null}
          {online ? null : (
            <SheetNote
              tone="neutral"
              icon="wifi-off"
              title={t("web.approvalRules.offline")}
              body={t("web.approvalRules.offlineHelp")}
            />
          )}
          <div className="wk-row-actions">
            <Secondary
              busy={busy}
              label={t("web.approvalRules.cancel")}
              onClick={onClose}
            />
            <button
              type="submit"
              form={id}
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
              aria-busy={busy || undefined}
            >
              {busy
                ? t("web.approvalRules.saving")
                : t("web.approvalRules.save")}
            </button>
          </div>
        </>
      }
    >
      <form
        id={id}
        ref={form}
        className="approval-form"
        noValidate
        onSubmit={submitInPlace((event) => void save(event))}
      >
        <Row label={t("web.approvalRules.name")} error={problems.name}>
          {(control) => (
            <input
              {...control}
              className="hum-input"
              value={draft.name}
              disabled={busy}
              onChange={(e) => set({ name: e.target.value })}
            />
          )}
        </Row>

        <fieldset className="approval-group" aria-describedby={`${id}-when`}>
          <legend>{t("web.approvalRules.when")}</legend>
          <p id={`${id}-when`} className="at-help">
            {t("web.approvalRules.whenHelp", { site: site.name })}
          </p>
          <Row label={t("web.approvalRules.workType")}>
            {(control) => (
              <Select
                {...control}
                className="hum-input"
                value={draft.work_type}
                disabled={busy}
                onChange={(e) =>
                  set({ work_type: e.target.value as WorkType | "" })
                }
              >
                <option value="">{t("web.approvalRules.anyType")}</option>
                {workTypes.map((type) => (
                  <option key={type} value={type}>
                    {workTypeLabels[type]}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          <Row
            label={t("web.approvalRules.costOver")}
            error={problems.cost_over}
          >
            {(control) => (
              <input
                {...control}
                className="hum-input"
                inputMode="decimal"
                placeholder={t("web.approvalRules.anyCost", {
                  amount: estimatedCostText(currency, 2500),
                })}
                value={draft.cost}
                disabled={busy}
                onChange={(e) => set({ cost: e.target.value })}
              />
            )}
          </Row>
          <RecordPicker
            label={t("web.approvalRules.place")}
            placeholder={t("web.approvalRules.anyPlace")}
            hint={draft.place ? t("web.approvalRules.placeHelp") : undefined}
            error={problems.place}
            options={places}
            value={draft.place?.id ?? null}
            disabled={busy}
            typed={draft.placeText}
            onType={(text) => set(typedPlace(text))}
            onChange={(id) =>
              set(pickedPlace(places.find((p) => p.id === id) ?? null))
            }
          />
        </fieldset>

        {higher ? (
          <Impact
            tone="amber"
            icon="alert"
            title={t("web.approvalRules.overlapTitle", { name: higher.name })}
          >
            <p>{t("web.approvalRules.overlapHelp", { name: higher.name })}</p>
            <div>
              <Secondary
                busy={busy}
                label={t("web.approvalRules.moveUp")}
                onClick={() => setAbove(higher.id)}
              />
            </div>
          </Impact>
        ) : null}

        <fieldset className="approval-group">
          <legend>{t("web.approvalRules.who")}</legend>
          <SegmentedControl
            isField
            aria-label={t("web.approvalRules.who")}
            selectedKeys={[draft.by]}
            isDisabled={busy}
            onSelectionChange={onChoice<RuleDraft["by"]>((by) => set({ by }))}
          >
            <SegmentedControlItem id="person">
              {t("web.approvalRules.onePerson")}
            </SegmentedControlItem>
            <SegmentedControlItem id="role">
              {t("web.approvalRules.anyRole")}
            </SegmentedControlItem>
          </SegmentedControl>
          {draft.by === "person" ? (
            <Row
              label={t("web.approvalRules.person")}
              error={problems.approver}
            >
              {(control) => (
                <PersonSelect
                  {...control}
                  people={choices.people}
                  value={draft.person}
                  disabled={busy}
                  onChange={(person) => set({ person })}
                />
              )}
            </Row>
          ) : (
            <Row
              label={t("web.approvalRules.role")}
              error={problems.approver}
              help={
                !draft.role
                  ? null
                  : holders
                    ? t("web.approvalRules.holders", { count: holders })
                    : t("web.approvalRules.nobodyHolds")
              }
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={draft.role}
                  disabled={busy}
                  onChange={(e) => set({ role: e.target.value as Role })}
                >
                  <option value="" disabled>
                    {t("web.approvalRules.chooseRole")}
                  </option>
                  {approvalRoles.map((role) => (
                    <option key={role} value={role}>
                      {roleName(role)}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
          )}
          <Row
            label={t("web.approvalRules.backup")}
            help={t("web.approvalRules.backupHelp")}
            error={problems.backup}
          >
            {(control) => (
              <PersonSelect
                {...control}
                people={choices.people}
                value={draft.backup}
                disabled={busy}
                onChange={(backup) => set({ backup })}
              />
            )}
          </Row>
          <div className="ai-row ai-switch-row">
            <div className="ai-row-text">
              <span className="ai-row-label">
                {t("web.approvalRules.forbidOwn")}
              </span>
              <span className="ai-row-detail" id={`${id}-own`}>
                {t("web.approvalRules.forbidOwnHelp")}
              </span>
            </div>
            <div className="ai-lane">
              <AiSwitch
                label={t("web.approvalRules.forbidOwn")}
                describedBy={`${id}-own`}
                checked={draft.forbid_own_request}
                disabled={busy}
                onChange={(forbid_own_request) => set({ forbid_own_request })}
              />
            </div>
          </div>
        </fieldset>
      </form>
    </WeekSheet>
  );
}

function PersonSelect({
  people,
  onChange,
  ...control
}: {
  id: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
  people: ApprovalChoices["people"];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <Select
      {...control}
      className="hum-input"
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="" disabled>
        {t("web.approvalRules.choosePerson")}
      </option>
      {people.map((person) => (
        <option key={person.id} value={person.id}>
          {person.name}
        </option>
      ))}
    </Select>
  );
}
