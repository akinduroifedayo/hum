import { t } from "@hum/i18n/web";
import {
  type AutomationRule,
  type AutomationRuleChoices,
  type AutomationRulesError,
  type AutomationRulesView,
  MAX_RULE_REQUEST,
  type RuleDraftDecisionRequest,
  type RuleDraftError,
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
import { Select } from "@/select.tsx";
import type { Failure, Result } from "../api-call.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import {
  afterReject,
  confirmBody,
  type Drafted,
  decisionDescriptions,
  draftButtons,
  draftedFrom,
  draftMarks,
  draftMissing,
  draftNotes,
  draftPreview,
  lostRuleAccess,
  madeBy,
  replacesTyped,
  replyText,
} from "../automation-rule-draft-model.ts";
import type {
  AutomationRulesApi,
  DraftRefused,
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
  ruleSentence,
  ruleTrigger,
} from "../automation-rules-model.ts";
import { pageHeading } from "../focus-return.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
import { submitInPlace } from "../submit-in-place.ts";
import { ReplaceDialog, RuleDescribe } from "./RuleDescribe.tsx";
import {
  ConditionRow,
  DraftedMark,
  describedBy,
  Hint,
  TellPeople,
} from "./RuleFields.tsx";
import { RulePreviewPanel, useRulePreview } from "./RulePreview.tsx";

function revealControl(field: Element) {
  // React Aria focuses a clipped input inside the visible checkbox.
  const control = field.matches('input[type="checkbox"]')
    ? (field.closest("label") ?? field)
    : field;
  control.scrollIntoView({ block: "nearest" });
}

export function RuleEditor({
  rule,
  describing,
  title,
  choices,
  site,
  admin,
  online,
  api,
  ask,
  reload,
  notify,
  onRefused,
  onRule,
  onDirty,
  onLeave,
  onDone,
}: {
  /** As last saved, or null while a new one isn't. */
  rule: AutomationRule | null;
  /** Opened from `Describe a rule`, so a new one can be drafted from words. */
  describing: boolean;
  title: string;
  choices: AutomationRuleChoices;
  site: Pick<Site, "id" | "name" | "time_zone">;
  admin: boolean;
  online: boolean;
  api: AutomationRulesApi;
  ask: <E extends AutomationRulesError | RuleDraftError>(
    call: Promise<Result<AutomationRulesView, E>>,
    siteOnly?: boolean,
  ) => Promise<{ view: AutomationRulesView } | { refused: Failure<E> }>;
  reload: () => Promise<AutomationRulesView | null>;
  notify: (message: string, done?: boolean) => void;
  /** Hears each refusal that isn't of a save, so a lost role closes the page. */
  onRefused: (refusal: DraftRefused) => void;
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
  const [words, setWords] = useState("");
  const [said, setSaid] = useState<{ text: string; ai: boolean } | null>(null);
  /** Until the person confirms or rejects it. */
  const [drafted, setDrafted] = useState<Drafted | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [sending, setSending] = useState<AbortController | null>(null);
  /** What is being sent about the draft, for the button that says so. */
  const [deciding, setDeciding] = useState<"confirm" | "reject" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // After typing, even a pointer-focused Select can match :focus-visible.
  // Moving its trigger between pointerdown and click loses the first click.
  const pointer = useRef(false);
  useEffect(() => {
    const pressed = () => {
      pointer.current = true;
    };
    const keyed = () => {
      pointer.current = false;
    };
    document.addEventListener("pointerdown", pressed, true);
    document.addEventListener("keydown", keyed, true);
    return () => {
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("keydown", keyed, true);
    };
  }, []);
  const primary = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<string | null>(null);
  const id = useId();

  const missing = drafted ? draftMissing(drafted, draft, choices) : [];
  const preview = useRulePreview({
    api,
    site: site.id,
    trigger: ruleTrigger(draft),
    waiting: typing || !online,
    drafted: drafted !== null,
    held: missing.length > 0,
    onRefused,
  });
  const beside = drafted
    ? draftPreview({
        missing,
        typing,
        online,
        failed: preview.failed,
        current: preview.current,
      })
    : null;
  const describes = describing && !rule;
  const drafting = sending !== null;
  const locked = busy || drafting;
  const can = draftButtons({
    drafted,
    words,
    online,
    busy,
    drafting,
    preview: beside,
  });
  const marks = draftMarks(drafted, draft);
  const notes = draftNotes(drafted, draft, choices);

  const dirty = isDirty(draft, draftOfRule(rule));
  const unsaved = dirty || (describes && (!!words.trim() || !!drafted));
  useEffect(() => onDirty(unsaved), [unsaved, onDirty]);
  // Leaving the page stops a draft on its way, and nothing hears its answer.
  useLayoutEffect(() => () => sending?.abort(), [sending]);
  const live = useRef(true);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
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
    if (drafted) setAlert(null);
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

  const draftIt = async () => {
    if (!can.draft) return;
    setReplacing(false);
    const request = new AbortController();
    flushSync(() => {
      setSending(request);
      setAlert(null);
      setRefused(null);
      setSaid({ text: t("web.ruleDraft.working"), ai: true });
    });
    const answer = await api.draft(site.id, words, request.signal);
    if (request.signal.aborted) return;
    if (!answer.ok) {
      const { error } = answer;
      setSending(null);
      setSaid({
        text:
          error.error === "no_connection"
            ? t("web.ruleDraft.noAnswer")
            : error.error === "invalid"
              ? t("web.ruleDraft.unreadable", {
                  max: MAX_RULE_REQUEST.toLocaleString("en"),
                })
              : t("web.ruleDraft.unavailable"),
        ai: false,
      });
      onRefused(error);
      return;
    }
    const reply = answer.value;
    if (reply.kind !== "draft") {
      setSending(null);
      setSaid({ text: replyText(reply), ai: false });
      // The list then stops offering it.
      if (reply.kind === "none" && reply.reason === "ai_off") void reload();
      return;
    }
    const next = draftedFrom(reply, choices, crypto.randomUUID());
    const open = draftMissing(next, next.filled, choices).length > 0;
    flushSync(() => {
      setSending(null);
      setTried(false);
      setTyping(false);
      setDrafted(next);
      setDraft(next.filled);
      preview.seed(ruleTrigger(next.filled), open ? null : reply.preview);
      setSaid({
        text: open
          ? t("web.ruleDraft.draftedPartly")
          : t("web.ruleDraft.drafted"),
        ai: true,
      });
    });
    document.getElementById(`${id}-name`)?.focus();
  };

  /** Empties the fields a draft filled, and goes back to the words. */
  const empty = (text: string) => {
    flushSync(() => {
      setBusy(false);
      setDeciding(null);
      setTried(false);
      setTyping(false);
      setDrafted(null);
      setDraft(draftOfRule(null));
      preview.seed(null, null);
      setAlert(null);
      setRefused(null);
      setSaid({ text, ai: false });
    });
    box.current?.focus();
  };

  /** Goes on from the rule this draft became. */
  const becomes = (saved: AutomationRule, message: string) => {
    if (saved.state.kind === "on") {
      notify(message, true);
      onDone();
      return;
    }
    flushSync(() => {
      setBusy(false);
      setDeciding(null);
      setDrafted(null);
      setAlert(null);
      setRefused(null);
      adopt(saved);
      // Switching it on is a step of its own, with a preview of its own.
      preview.again();
    });
    notify(message, true);
    pageHeading()?.focus();
  };

  const decide = (decision: RuleDraftDecisionRequest) =>
    ask(
      api.decide(site.id, decision).then((answer) => {
        if (!answer.ok) return answer;
        const { rules, unavailable } = answer.value;
        return {
          ok: true as const,
          value: { rules, ...(unavailable && { unavailable }) },
        };
      }),
      true,
    );
  const stopped = (text: string, error: RulesRefused | null = null) => {
    flushSync(() => {
      setBusy(false);
      setDeciding(null);
      setRefused(error);
      setAlert(text);
    });
  };

  const confirm = async () => {
    if (!can.confirm || !drafted || !preview.key) return;
    flushSync(() => setTried(true));
    if (Object.keys(ruleProblems(draft)).length > 0) {
      if (!focusFirstWrong(form.current))
        document.getElementById(`${id}-add-action`)?.focus();
      return;
    }
    if (preview.old()) {
      preview.again();
      stopped(t("web.ruleDraft.previewOld"));
      return;
    }
    setBusy(true);
    setDeciding("confirm");
    setAlert(null);
    setRefused(null);
    const answer = await decide(confirmBody(drafted, draft, preview.key));
    if (!live.current) return;
    if ("view" in answer) {
      const saved = answer.view.rules.find((r) => r.id === drafted.id);
      if (saved)
        becomes(
          saved,
          saved.state.kind === "new"
            ? t("web.ruleDraft.savedOff", { name: saved.name })
            : t("web.ruleDraft.confirmedAlready"),
        );
      else {
        notify(t("web.ruleDraft.savedThenRemoved"));
        onDone();
      }
      return;
    }
    const failure = answer.refused;
    if (lostRuleAccess(failure)) return;
    switch (failure.error) {
      case "no_connection":
      case "server_error":
        stopped(t("web.ruleDraft.confirmUnsent"));
        return;
      case "preview_needed":
        preview.again();
        stopped(t("web.ruleDraft.previewOld"));
        return;
      case "draft_unsettled":
        flushSync(() =>
          setDrafted({
            ...drafted,
            refused: { rule: draft, open: failure.open },
          }),
        );
        stopped(t("web.ruleDraft.stillOpen"));
        return;
      case "draft_not_found":
        setDrafted({ ...drafted, dead: true });
        setSaid(null);
        stopped(t("web.ruleDraft.rejectFirst"));
        return;
      case "draft_decided":
      case "draft_expired": {
        // An earlier try may have saved it, and only its answer was lost.
        const latest = await reload();
        if (!live.current) return;
        if (!latest) {
          setDrafted({ ...drafted, dead: true });
          stopped(t("web.automationRules.loadFailed"));
          return;
        }
        const id =
          failure.error === "draft_decided" ? failure.rule_id : drafted.id;
        const made = id && madeBy({ ...drafted, id }, draft, latest.rules);
        if (!made) {
          setDrafted({ ...drafted, dead: true });
          setSaid(null);
          stopped(
            failure.error === "draft_decided"
              ? t("web.ruleDraft.decidedBefore")
              : t("web.ruleDraft.unknown"),
          );
        } else if (made.changed) {
          setDrafted(null);
          onRule(made.rule);
          stopped(t("web.automationRules.alreadyAdded"));
          pageHeading()?.focus();
        } else
          becomes(
            made.rule,
            made.rule.state.kind === "new"
              ? t("web.ruleDraft.savedOffAlready")
              : t("web.ruleDraft.confirmedAlready"),
          );
        return;
      }
      case "invalid":
        // What can be chosen may have changed, so the fields say what is gone.
        await reload();
        if (!live.current) return;
    }
    stopped(
      failure.error === "invalid" && failure.field === "request"
        ? t("web.automationRules.failed")
        : failureText(failure as RulesRefused, site.time_zone),
      failure as RulesRefused,
    );
  };

  const reject = async () => {
    if (!can.reject || !drafted) return;
    setBusy(true);
    setDeciding("reject");
    setAlert(null);
    setRefused(null);
    const answer = await decide({ proof: drafted.proof, rule: null });
    if (!live.current) return;
    if ("view" in answer) {
      empty(t("web.ruleDraft.emptied"));
      return;
    }
    const { error } = answer.refused;
    const latest =
      error === "draft_decided" || error === "draft_expired"
        ? await reload()
        : null;
    if (!live.current) return;
    const then = afterReject(answer.refused, drafted, latest?.rules ?? null);
    if (then.kind === "refused") return;
    if (then.kind === "made")
      becomes(then.rule, t("web.ruleDraft.confirmedAlready"));
    else if (then.kind === "ended") empty(t("web.ruleDraft.ended"));
    else {
      setDrafted(then.drafted);
      stopped(then.why);
    }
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
    if (!live.current) return;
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
    if (!live.current) return;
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
    if (!live.current) return;
    if ("view" in answer) {
      notify(t("web.automationRules.onNow", { name: rule.name }), true);
      onDone();
      return;
    }
    // Nothing is unsaved here, so the page can go on from the rule as it is now.
    const latest =
      answer.refused.error === "no_connection" ? null : await reload();
    if (!live.current) return;
    const theirs = latest?.rules.find((r) => r.id === rule.id);
    if (theirs) adopt(theirs);
    if (answer.refused.error === "preview_needed") preview.again();
    refuse(answer.refused);
    if (primary.current?.disabled !== false) pageHeading()?.focus();
  };

  const showTheirs = async () => {
    setBusy(true);
    const latest = await reload();
    if (!live.current) return;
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
    // Enter in a field never confirms a draft: that takes its own button.
    if (action.kind === "save" && !drafted && !drafting) void save();
  };

  const addCondition = () => {
    const key = crypto.randomUUID();
    focusNext.current = `${id}-${key}`;
    set({
      conditions: [...draft.conditions, { key, kind: "", value: "", name: "" }],
    });
  };
  const authorGone =
    rule?.state.kind === "paused_by_hum" && rule.state.reason === "author_gone";
  const waits = "waits" in action && action.waits;
  const note = alert
    ? null
    : !online
      ? t("web.automationRules.offlineHelp")
      : drafted?.dead || drafted?.rejectPending
        ? t("web.ruleDraft.cantConfirm")
        : unfit.length
          ? t("web.automationRules.misfitFoot")
          : rule?.state.kind === "restored" && !admin
            ? t("web.automationRules.adminOnly")
            : waits
              ? t("web.automationRules.waits")
              : beside
                ? beside.kind === "failed"
                  ? t("web.ruleDraft.preview.tryAgain")
                  : beside.kind === "answer"
                    ? null
                    : (missing[0] ?? t("web.automationRules.waits"))
                : action.kind === "resume" && authorGone
                  ? t("web.automationRules.becomeAuthor")
                  : null;
  const footId = alert || note ? `${id}-foot` : undefined;
  const reasons = decisionDescriptions(id, can, deciding, footId);
  // On short screens the foot itself scrolls with the fields.
  useLayoutEffect(() => {
    const field = document.activeElement;
    if (
      field &&
      (foot.current?.contains(field) ||
        (!pointer.current && form.current?.contains(field)))
    )
      revealControl(field);
  }, [alert, note]);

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
              onFocusCapture={(event) => {
                if (!pointer.current && event.target.matches(":focus-visible"))
                  revealControl(event.target);
              }}
              noValidate
              onSubmit={submitInPlace(submit)}
            >
              {describes ? (
                <RuleDescribe
                  words={words}
                  field={box}
                  drafting={drafting}
                  waits={
                    drafted &&
                    (drafted.dead || drafted.rejectPending
                      ? t("web.ruleDraft.rejectFirst")
                      : t("web.ruleDraft.decideFirst"))
                  }
                  can={can.draft}
                  said={said}
                  open={notes.request}
                  left={notes.left}
                  onWords={setWords}
                  onDraft={() => {
                    if (!can.draft) return;
                    if (replacesTyped(draft)) setReplacing(true);
                    else void draftIt();
                  }}
                />
              ) : null}
              <section className="form-panel automation-name-panel">
                <Row
                  id={`${id}-name`}
                  label={t("web.automationRules.name")}
                  mark={marks.name ? <DraftedMark /> : null}
                  error={problems.name}
                  help={problems.name ? null : notes.name}
                >
                  {(control) => (
                    <input
                      {...control}
                      className={`hum-input${marks.name ? " is-ai" : ""}`}
                      value={draft.name}
                      disabled={locked}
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
                  mark={marks.event ? <DraftedMark /> : null}
                  error={problems.event}
                  help={problems.event ? null : notes.event}
                >
                  {(control) => (
                    <Select
                      {...control}
                      className={marks.event ? "is-ai" : undefined}
                      value={draft.event}
                      disabled={locked}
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
                aria-describedby={describedBy(
                  notes.conditions.length > 0 && `${id}-if-open`,
                  `${id}-or`,
                )}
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
                    drafted={marks.conditions.includes(row.key)}
                    note={problems[row.key] ? undefined : notes.rows[row.key]}
                    disabled={locked}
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
                <Hint id={`${id}-if-open`} texts={notes.conditions} />
                <button
                  id={`${id}-add-condition`}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={locked}
                  onClick={addCondition}
                >
                  <Icon id="plus" size={16} />
                  {t("web.automationRules.addCondition")}
                </button>
                <p id={`${id}-or`} className="at-help">
                  {t("web.automationRules.or")}
                </p>
              </fieldset>

              <fieldset
                className="form-panel"
                aria-labelledby={`${id}-then`}
                aria-describedby={
                  !problems.actions && notes.actions.length > 0
                    ? `${id}-then-open`
                    : undefined
                }
              >
                <h2 id={`${id}-then`}>{t("web.automationRules.then")}</h2>
                {draft.notify ? (
                  <TellPeople
                    id={`${id}-tell`}
                    notify={draft.notify}
                    choices={choices}
                    problem={problems.actions}
                    drafted={marks}
                    notes={notes}
                    disabled={locked}
                    onChange={(notify) => set({ notify })}
                    onRemove={() => {
                      focusNext.current = `${id}-add-action`;
                      set({ notify: null });
                    }}
                  />
                ) : (
                  <>
                    <button
                      id={`${id}-add-action`}
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-describedby={
                        problems.actions ? `${id}-no-action` : undefined
                      }
                      disabled={locked}
                      onClick={() => {
                        focusNext.current = `${id}-tell`;
                        set({ notify: { people: [], roles: [], crews: [] } });
                      }}
                    >
                      <Icon id="plus" size={16} />
                      {t("web.automationRules.addAction")}
                    </button>
                    {problems.actions ? (
                      <p
                        id={`${id}-no-action`}
                        className="hum-field-error"
                        role="alert"
                      >
                        {problems.actions}
                      </p>
                    ) : null}
                  </>
                )}
                {problems.actions ? null : (
                  <Hint id={`${id}-then-open`} texts={notes.actions} />
                )}
              </fieldset>
            </form>
            <RulePreviewPanel
              preview={preview}
              draft={draft}
              drafted={beside}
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
        <div ref={foot} className="settings-foot-row automation-foot">
          {alert || note ? (
            <div
              id={footId}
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
            {drafted ? (
              <>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  id={`${id}-reject`}
                  aria-busy={deciding === "reject" || undefined}
                  // It waits without losing focus, beside its reason.
                  aria-disabled={!can.reject || undefined}
                  aria-describedby={reasons.reject}
                  onClick={() => void reject()}
                >
                  {deciding === "reject"
                    ? t("web.ruleDraft.rejecting")
                    : t("web.ruleDraft.reject")}
                </button>
                <button
                  ref={primary}
                  type="button"
                  className="hum-btn hum-btn--primary"
                  id={`${id}-confirm`}
                  aria-busy={deciding === "confirm" || undefined}
                  aria-disabled={!can.confirm || undefined}
                  aria-describedby={reasons.confirm}
                  onClick={() => void confirm()}
                >
                  {deciding === "confirm"
                    ? t("web.ruleDraft.confirming")
                    : t("web.ruleDraft.confirm")}
                </button>
              </>
            ) : (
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
            )}
            {drafted ||
            action.kind === "none" ||
            action.kind === "admin-only" ? null : (
              <button
                ref={primary}
                type={action.kind === "save" ? "submit" : "button"}
                form={action.kind === "save" ? `${id}-form` : undefined}
                className="hum-btn hum-btn--primary"
                aria-busy={busy || undefined}
                aria-disabled={busy || undefined}
                disabled={
                  !online ||
                  drafting ||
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
      {replacing ? (
        <ReplaceDialog
          onKeep={() => setReplacing(false)}
          onReplace={() => void draftIt()}
        />
      ) : null}
    </>
  );
}
