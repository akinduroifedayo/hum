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
  type Site,
  type UnavailableRule,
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
import type { Failure, Result } from "../api-call.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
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
import { ReplaceDialog, RuleDescribe } from "./RuleDescribe.tsx";
import {
  CallWebhook,
  ChooseChecks,
  ConditionRow,
  DraftedMark,
  describedBy,
  FillBlanks,
  Hint,
  RaiseWork,
  SuggestPurchase,
  TellPeople,
  UseChecklist,
  Warning,
} from "./RuleFields.tsx";
import { RulePreviewPanel, useRulePreview } from "./RulePreview.tsx";

function revealControl(field: Element) {
  // React Aria focuses a clipped input inside the visible checkbox.
  const control = field.matches("input[type=checkbox]")
    ? (field.closest("label") ?? field)
    : field;
  control.scrollIntoView({ block: "nearest" });
}

/** One rule on its page: built and changed there, or read there by someone who has lost the role. */
export function RuleEditor({
  mayBuild,
  rule,
  rules,
  describing = false,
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
  /** Opened from `Describe a rule`, so a new one can be drafted from words. */
  describing?: boolean;
  title: string;
  choices: AutomationRuleChoices;
  site: Pick<Site, "id" | "name" | "time_zone">;
  admin: boolean;
  online: boolean;
  api: AutomationRulesApi;
  ask: <E extends AutomationRulesError | RuleDraftError>(
    call: Promise<Result<AutomationRulesView, E>>,
    siteWide?: boolean,
  ) => Promise<{ view: AutomationRulesView } | { refused: Failure<E> }>;
  reload: () => Promise<AutomationRulesView | null>;
  notify: (message: string, done?: boolean) => void;
  onRule: (rule: AutomationRule) => void;
  onDirty: (dirty: boolean) => void;
  /** Told of a preview or a draft Hum refused; `ask` tells of the rest itself. */
  onRefusal: (refusal: DraftRefused) => void;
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
  const missing = drafted ? draftMissing(drafted, draft, choices) : [];
  const preview = useRulePreview({
    api,
    site: site.id,
    ask:
      mayBuild && asked ? { ...asked, ...(place ? { id: place } : {}) } : null,
    waiting: typing || !online,
    drafted: drafted !== null,
    held: missing.length > 0,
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

  /** What was typed or drafted here, and would be lost. */
  const written =
    edited || (describes && (words.trim() !== "" || drafted !== null));
  const unsaved = written || above !== null;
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
      onRefusal(error);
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
      setAbove(null);
      // The page has everyone who is told in one action, so Hum's preview of more isn't of this rule.
      preview.seed(
        previewAsk(next.filled),
        open || reply.draft.actions.length > 1 ? null : reply.preview,
      );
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
  /** The page turns to plain words, and the draft is still there if the role comes back. */
  const undecided = () => {
    setBusy(false);
    setDeciding(null);
  };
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
    if (Object.keys(ruleProblems(draft, choices)).length > 0) {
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
    if (lostRuleAccess(failure)) {
      undecided();
      return;
    }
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
    if (then.kind === "refused") {
      undecided();
      return;
    }
    if (then.kind === "made")
      becomes(then.rule, t("web.ruleDraft.confirmedAlready"));
    else if (then.kind === "ended") empty(t("web.ruleDraft.ended"));
    else {
      setDrafted(then.drafted);
      stopped(then.why);
    }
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
    if (!live.current) return;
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
    if (!live.current) return;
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
    disabled: locked,
    onRemove: () => {
      focusNext.current = `${id}-add-action`;
      set({ [row]: null });
    },
  });
  const offered = actionsOffered(draft);
  const addWebhook = () => {
    const key = crypto.randomUUID();
    focusNext.current = `${id}-${key}`;
    set({ webhooks: [...draft.webhooks, { key, id: "", name: "" }] });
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
        : misfit
          ? misfit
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
                {describes && words.trim() ? (
                  <div>
                    <dt>{t("web.ruleDraft.describe")}</dt>
                    <dd>{words}</dd>
                  </div>
                ) : null}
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
            {written ? (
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
                    drafted={marks}
                    notes={notes}
                    onChange={(notify) => set({ notify })}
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
                    disabled={locked}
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
                {overlaps.map(({ key, above: higher, text }) => (
                  <div key={key} className="automation-overlap">
                    <Warning text={text} />
                    {/* Confirming a draft puts its rule last. It can move once it is saved. */}
                    {drafted ? null : (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        disabled={locked}
                        onClick={() => {
                          focusNext.current = `${id}-then`;
                          setAbove(higher);
                        }}
                      >
                        {t("web.automationRules.moveUp")}
                      </button>
                    )}
                  </div>
                ))}
                <MenuTrigger>
                  <button
                    id={`${id}-add-action`}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    aria-describedby={
                      problems.actions ? `${id}-no-action` : undefined
                    }
                    disabled={locked}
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
                    <MenuItem onAction={addWebhook}>
                      {t("web.automationRules.webhook")}
                    </MenuItem>
                  </Menu>
                </MenuTrigger>
                {problems.actions ? (
                  <p
                    id={`${id}-no-action`}
                    className="hum-field-error"
                    role="alert"
                  >
                    {problems.actions}
                  </p>
                ) : null}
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
      {replacing ? (
        <ReplaceDialog
          onKeep={() => setReplacing(false)}
          onReplace={() => void draftIt()}
        />
      ) : null}
    </>
  );
}
