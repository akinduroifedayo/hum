import { t } from "@hum/i18n/web";
import {
  type AutomationRuleChoices,
  criticalityLevels,
  priorities,
  type RuleCondition,
  type RuleRefKind,
  type RuleWebhookState,
  roleName,
  ruleRecipientRoles,
  urgencies,
  urgencyLabels,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { ReactNode } from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import { Select } from "@/select.tsx";
import { Row } from "../asset-types/TypeDialogs.tsx";
import {
  type ConditionDraft,
  chooseLabels,
  conditionLabels,
  goneText,
  isGone,
  type Named,
  type RuleDraft,
  thingKind,
  type WebhookDraft,
  webhookOffText,
} from "../automation-rules-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";

type Notify = NonNullable<RuleDraft["notify"]>;

export function Warning({ id, text }: { id?: string; text: string }) {
  return (
    <p id={id} className="automation-warning">
      <Icon id="alert" size={14} />
      {text}
    </p>
  );
}

function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary reason-move"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon id="close" size={14} />
    </button>
  );
}

export function ConditionRow({
  id,
  row,
  kinds,
  choices,
  problem,
  misfit,
  disabled,
  onChange,
  onTyping,
  onRemove,
}: {
  id: string;
  row: ConditionDraft;
  kinds: RuleCondition["kind"][];
  choices: AutomationRuleChoices;
  problem: string | undefined;
  misfit: boolean;
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
  onRemove: () => void;
}) {
  const { kind, value } = row;
  const thing = thingKind(kind);
  const warning = misfit
    ? t("web.automationRules.misfit")
    : thing && isGone(choices, thing, value)
      ? goneText(thing, row.name)
      : null;
  return (
    <div className="automation-condition">
      <div className="automation-condition-parts">
        <Row
          id={id}
          label={t("web.automationRules.condition")}
          hideLabel
          error={kind ? null : problem}
        >
          {(control) => (
            <Select
              {...control}
              aria-describedby={
                [control["aria-describedby"], warning && `${id}-warning`]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              value={kind}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  kind: event.target.value as RuleCondition["kind"],
                  value: "",
                  name: "",
                })
              }
            >
              <option value="" disabled>
                {t("web.automationRules.chooseCondition")}
              </option>
              {kinds.map((each) => (
                <option key={each} value={each}>
                  {conditionLabels[each]}
                </option>
              ))}
            </Select>
          )}
        </Row>
        {kind ? (
          <ConditionValue
            row={{ ...row, kind }}
            choices={choices}
            problem={problem}
            disabled={disabled}
            onChange={onChange}
            onTyping={onTyping}
          />
        ) : null}
        <RemoveButton
          label={
            kind
              ? t("web.automationRules.removeKind", {
                  kind: conditionLabels[kind],
                })
              : t("web.automationRules.removeCondition")
          }
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      {warning ? <Warning id={`${id}-warning`} text={warning} /> : null}
    </div>
  );
}

function ConditionValue({
  row,
  choices,
  problem,
  disabled,
  onChange,
  onTyping,
}: {
  row: ConditionDraft & { kind: RuleCondition["kind"] };
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { kind, value, name } = row;
  const label = conditionLabels[kind];
  const thing = thingKind(kind);
  // Something gone stays in the list while it is still chosen.
  const offered = thing
    ? isGone(choices, thing, value)
      ? [{ id: value, code: null, name, work_type: null }, ...choices[thing]]
      : choices[thing]
    : [];
  const nameOf = (id: string) => offered.find((o) => o.id === id)?.name ?? "";
  if (kind === "asset" || kind === "location" || kind === "raised_by")
    return (
      <RecordPicker
        label={label}
        placeholder={chooseLabels[kind]}
        hint={
          kind === "location" ? t("web.automationRules.placeHelp") : undefined
        }
        error={problem}
        options={offered}
        value={value || null}
        disabled={disabled}
        onChange={(id) => onChange({ value: id ?? "", name: nameOf(id ?? "") })}
      />
    );
  if (kind === "title_words")
    return (
      <Row
        label={label}
        hideLabel
        error={problem}
        help={t("web.automationRules.wordsHelp")}
      >
        {(control) => (
          <input
            {...control}
            className="hum-input"
            value={value}
            disabled={disabled}
            onChange={(event) => {
              onTyping(true);
              onChange({ value: event.target.value });
            }}
            onBlur={() => onTyping(false)}
          />
        )}
      </Row>
    );
  return (
    <Row label={label} hideLabel error={problem}>
      {(control) => (
        <Select
          {...control}
          value={value}
          disabled={disabled}
          onChange={({ target }) =>
            onChange({ value: target.value, name: nameOf(target.value) })
          }
        >
          <option value="" disabled>
            {chooseLabels[kind]}
          </option>
          {optionsOf(kind, offered)}
        </Select>
      )}
    </Row>
  );
}

function optionsOf(
  kind: RuleCondition["kind"],
  offered: AutomationRuleChoices[RuleRefKind],
): ReactNode {
  const option = (value: string | number, label: string) => (
    <option key={value} value={value}>
      {label}
    </option>
  );
  const things = (list: typeof offered) =>
    list.map(({ id, name }) => option(id, name));
  switch (kind) {
    case "work_type":
      return workTypes.map((type) => option(type, workTypeLabels[type]));
    case "priority":
      return priorities.map((priority) => option(priority, String(priority)));
    case "urgency":
      return urgencies.map((urgency) =>
        option(urgency, urgencyLabels[urgency]),
      );
    case "criticality":
      return criticalityLevels.map((level) => option(level, level));
    case "sub_type":
      return (
        <>
          {things(offered.filter((o) => o.work_type === null))}
          {workTypes.map((type) => {
            const under = offered.filter((o) => o.work_type === type);
            return under.length ? (
              <optgroup key={type} label={workTypeLabels[type]}>
                {things(under)}
              </optgroup>
            ) : null;
          })}
        </>
      );
    default:
      return things(offered);
  }
}

export function TellPeople({
  id,
  notify,
  choices,
  problem,
  disabled,
  onChange,
  onRemove,
}: {
  id: string;
  notify: Notify;
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (notify: Notify) => void;
  onRemove: () => void;
}) {
  const { people, roles, crews } = notify;
  const goneCrews = crews.filter((c) => isGone(choices, "crew", c.id));
  const gonePeople = people.filter((p) => isGone(choices, "person", p.id));
  const crewsOffered: Named[] = [...goneCrews, ...choices.crew];
  return (
    <div className="automation-action">
      <div className="automation-action-head">
        <h3 id={id} tabIndex={-1}>
          {t("web.automationRules.tell")}
        </h3>
        <RemoveButton
          label={t("web.automationRules.removeTell")}
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      <div className="automation-tell">
        <CheckboxGroup
          label={t("web.automationRules.roles")}
          value={roles}
          isDisabled={disabled}
          isInvalid={problem !== undefined}
          errorMessage={problem}
          validationBehavior="aria"
          onChange={(picked) =>
            onChange({
              ...notify,
              roles: ruleRecipientRoles.filter((r) => picked.includes(r)),
            })
          }
        >
          {ruleRecipientRoles.map((role) => (
            <Checkbox key={role} value={role}>
              {roleName(role)}
            </Checkbox>
          ))}
        </CheckboxGroup>
        {crewsOffered.length ? (
          <CheckboxGroup
            label={t("web.automationRules.crews")}
            value={crews.map((c) => c.id)}
            isDisabled={disabled}
            onChange={(picked) =>
              onChange({
                ...notify,
                crews: crewsOffered
                  .filter((c) => picked.includes(c.id))
                  .map(({ id, name }) => ({ id, name })),
              })
            }
          >
            {crewsOffered.map((crew) => (
              <Checkbox key={crew.id} value={crew.id}>
                {crew.name}
              </Checkbox>
            ))}
          </CheckboxGroup>
        ) : null}
      </div>
      {goneCrews.map(({ id, name }) => (
        <Warning key={id} text={goneText("crew", name)} />
      ))}
      {/* The list stays open for the next person. Tab would choose the lit row, so only the browser hears it. */}
      <div
        onKeyDownCapture={(event) => {
          if (event.key === "Tab") event.stopPropagation();
        }}
      >
        <RecordPicker
          label={t("web.automationRules.people")}
          placeholder={t("web.automationRules.addPerson")}
          options={choices.person.filter(
            (p) => !people.some((told) => told.id === p.id),
          )}
          value={null}
          disabled={disabled}
          onChange={(id) => {
            const person = choices.person.find((p) => p.id === id);
            if (person)
              onChange({
                ...notify,
                people: [...people, { id: person.id, name: person.name }],
              });
          }}
        />
      </div>
      {people.length ? (
        <ul className="automation-people">
          {people.map((person) => (
            <li key={person.id}>
              {person.name}
              <RemoveButton
                label={t("web.automationRules.removePerson", {
                  name: person.name,
                })}
                disabled={disabled}
                onClick={() => {
                  onChange({
                    ...notify,
                    people: people.filter((p) => p !== person),
                  });
                  document.getElementById(id)?.focus();
                }}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {gonePeople.map(({ id, name }) => (
        <Warning key={id} text={goneText("person", name)} />
      ))}
      <p className="at-help">{t("web.automationRules.tellHelp")}</p>
    </div>
  );
}

const webhookOption = (name: string, state: RuleWebhookState | undefined) => {
  switch (state) {
    case "paused":
      return t("web.automationRules.webhookState.paused", { name });
    case "off":
      return t("web.automationRules.webhookState.off", { name });
    default:
      return t("web.automationRules.webhookState.on", { name });
  }
};

export function CallWebhook({
  id,
  webhook,
  taken,
  choices,
  problem,
  disabled,
  onChange,
  onRemove,
}: {
  id: string;
  webhook: WebhookDraft;
  /** The webhooks the rule's other actions call. */
  taken: readonly string[];
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (webhook: Named) => void;
  onRemove: () => void;
}) {
  const { id: value, name } = webhook;
  const gone = isGone(choices, "webhook", value);
  const now = choices.webhook.find((w) => w.id === value);
  const warning = gone
    ? goneText("webhook", name)
    : now && webhookOffText(now.state, now.name);
  const none = !choices.webhook.length;
  return (
    <div className="automation-action">
      <div className="automation-action-head">
        <h3>{t("web.automationRules.webhook")}</h3>
        <RemoveButton
          label={
            value
              ? t("web.automationRules.removeNamedWebhook", { name })
              : t("web.automationRules.removeWebhook")
          }
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      <Row
        id={id}
        label={t("web.automationRules.webhookLabel")}
        error={problem}
        help={
          none
            ? t("web.automationRules.noWebhooks")
            : t("web.automationRules.webhookHelp")
        }
      >
        {(control) => (
          <Select
            {...control}
            aria-describedby={
              [control["aria-describedby"], warning && `${id}-warning`]
                .filter(Boolean)
                .join(" ") || undefined
            }
            value={value}
            disabled={disabled}
            onChange={({ target }) => {
              const picked = choices.webhook.find((w) => w.id === target.value);
              if (picked) onChange({ id: picked.id, name: picked.name });
            }}
          >
            <option value="" disabled>
              {t("web.automationRules.chooseWebhook")}
            </option>
            {gone ? <option value={value}>{name}</option> : null}
            {choices.webhook
              .filter((w) => !taken.includes(w.id))
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {webhookOption(w.name, w.state)}
                </option>
              ))}
          </Select>
        )}
      </Row>
      {warning ? <Warning id={`${id}-warning`} text={warning} /> : null}
    </div>
  );
}
