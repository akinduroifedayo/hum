import { t } from "@hum/i18n/web";
import type {
  AutomationRule,
  AutomationRuleChoices,
  AutomationRuleRun,
  AutomationRulesError,
  AutomationRulesView,
  RuleDraftError,
  Site,
  UnavailableRule,
} from "@hum/session";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MenuItem } from "@/menu.tsx";
import { AiSwitch } from "../ai/AiSettingsPage.tsx";
import type { Failure, Result } from "../api-call.ts";
import { RowMore } from "../asset-types/RowMore.tsx";
import { Modal, Primary, Secondary } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import {
  type AutomationRulesApi,
  createAutomationRulesApi,
  type DraftRefused,
  type RulesRefused,
} from "../automation-rules-api.ts";
import {
  afterRemoved,
  controlOf,
  draftOfRule,
  failureText,
  latestView,
  listedRules,
  movedTo,
  type OverlapNote,
  overlapNotes,
  quietText,
  refWarnings,
  restoredText,
  ruleSentence,
  stateText,
} from "../automation-rules-model.ts";
import { pageHeading, restoreFocus } from "../focus-return.ts";
import { leaveIntro } from "../leave-guard.ts";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { useMedia } from "../use-media.ts";
import { RuleDid } from "./RuleDid.tsx";
import { RuleEditor } from "./RuleEditor.tsx";
import { Warning } from "./RuleFields.tsx";
import { useRuleAccess } from "./rule-access.ts";

const humApi = createAutomationRulesApi();

/** Settings › Automation rules (#1494): a site's rules, and the page that builds one. */
export function AutomationRulesPage({
  site,
  access,
  online,
  compact,
  tray,
  api = humApi,
  initialRule = null,
  notify,
  onOpenRecord,
  onDirty,
  onRefused,
}: {
  site: Pick<Site, "id" | "name" | "time_zone">;
  access: { builds: boolean; admin: boolean };
  online: boolean;
  compact: boolean;
  tray: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "notify" | "onClose"
  >;
  api?: AutomationRulesApi;
  /** The rule a link elsewhere opens, once the list is read. */
  initialRule?: string | null;
  notify: (message: string, done?: boolean) => void;
  /** Opens what a run of `rule` was on, or raised. */
  onOpenRecord: (run: AutomationRuleRun, rule: string) => void;
  onDirty: (dirty: boolean) => void;
  onRefused: () => void;
}) {
  const id = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<AutomationRulesView | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [editing, setEditing] = useState<{
    rule: AutomationRule | null;
    /** Opened from `Describe a rule`. */
    describing?: boolean;
  } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /** The dialog a row's More opened. */
  const [dialog, setDialog] = useState<
    | {
        kind: "remove";
        rule: AutomationRule | UnavailableRule;
      }
    | { kind: "did"; rule: AutomationRule }
    | null
  >(null);
  const moved = useRef<{ id: string; way: "up" | "down" } | null>(null);
  /** Where focus goes from a pause link or once a dialog has closed: a rule's More, or `Add rule`. */
  const landing = useRef<{ more: string | null } | null>(null);
  const linked = useRef(initialRule);
  /** The rule whose page just closed; null when it was a new one. */
  const closed = useRef<{ id: string | null; describing: boolean } | null>(
    null,
  );
  const live = useRef(true);
  /** Counts calls, so a slower, older answer never replaces a newer list. */
  const asked = useRef(0);
  const small = useMedia("(max-width: 767px)");
  const { mayBuild, refusal, listed } = useRuleAccess(access.builds, onRefused);

  /** Hears each refusal. `siteWide`: of a call where not_found means the site. */
  const lost = useCallback(
    (error: DraftRefused, siteWide = true) => {
      if (!live.current) return;
      const siteGone =
        siteWide &&
        (error.error === "not_found" ||
          (error.error === "server_error" && error.status === 403));
      if (!siteGone) {
        refusal(error);
        return;
      }
      // Without the site, neither the page nor its words stay.
      ++asked.current;
      setView(null);
      setEditing(null);
      setLeaving(false);
      setDirty(false);
      refusal({ error: "role_refused" });
    },
    [refusal],
  );

  const ask = useCallback(
    async <E extends AutomationRulesError | RuleDraftError>(
      call: Promise<Result<AutomationRulesView, E>>,
      siteWide = false,
    ): Promise<{ view: AutomationRulesView } | { refused: Failure<E> }> => {
      const mine = ++asked.current;
      const answer = await call;
      if (!live.current) return { refused: { error: "no_connection" } };
      if (!answer.ok) {
        // A missing individual rule doesn't mean the site was lost.
        lost(answer.error, siteWide);
        return { refused: answer.error };
      }
      if (mine === asked.current) {
        setView((was) => latestView(was, answer.value));
        setFailed(false);
      }
      return { view: answer.value };
    },
    [lost],
  );

  const reload = useCallback(async () => {
    const answer = await ask(api.list(site.id), true);
    if (!("view" in answer)) return null;
    listed(answer.view);
    return answer.view;
  }, [ask, api, site.id, listed]);
  const load = useCallback(async () => {
    setFailed(false);
    const read = await reload();
    if (!live.current) return;
    if (!read) {
      setFailed(true);
      return;
    }
    const wanted = linked.current;
    if (!wanted) return;
    linked.current = null;
    const rule = read.rules.find(({ id }) => id === wanted);
    if (rule) setEditing({ rule });
    else if (read.unavailable?.some((r) => r.id === wanted))
      landing.current = { more: wanted };
    else setProblem(t("web.automationRules.ruleGone"));
  }, [reload]);

  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (access.builds) void load();
  }, [access.builds, load]);

  const unsaved = dirty && editing !== null;
  useEffect(() => {
    onDirty(unsaved);
    if (!unsaved) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => {
      window.removeEventListener("beforeunload", stay);
      onDirty(false);
    };
  }, [unsaved, onDirty]);

  const explain = async (refusal: RulesRefused) => {
    const { error } = refusal;
    // The list on screen is out of date, so what it says now comes with why.
    if (error !== "no_connection" && error !== "server_error") await reload();
    setProblem(failureText(refusal, site.time_zone));
  };

  /** The list after the change, or null when Hum refused it. */
  const send = async (
    rule: string,
    call: () => Promise<Result<AutomationRulesView, AutomationRulesError>>,
  ): Promise<AutomationRulesView | null> => {
    if (sending) return null;
    setSending(rule);
    setProblem(null);
    setSaid("");
    const answer = await ask(call());
    if (!live.current) return null;
    if ("refused" in answer) await explain(answer.refused);
    setSending(null);
    return "view" in answer ? answer.view : null;
  };

  const rules = listedRules(view);
  const locked = !online || sending !== null;

  const move = async (rule: AutomationRule, to: number, way: "up" | "down") => {
    const done = await send(rule.id, () =>
      api.reorder(site.id, movedTo(rules, rule.id, to)),
    );
    moved.current = { id: rule.id, way };
    if (done)
      setSaid(
        t("web.automationRules.moved", {
          name: rule.name,
          number: to + 1,
          count: rules.length,
        }),
      );
  };
  useLayoutEffect(() => {
    if (sending || !moved.current) return;
    const { id: rule, way } = moved.current;
    moved.current = null;
    for (const button of [way, way === "up" ? "down" : "up"]) {
      const found = document.getElementById(`${id}-${rule}-${button}`);
      if (found instanceof HTMLButtonElement && !found.disabled) {
        found.focus();
        return;
      }
    }
  });

  const setRunning = async (rule: AutomationRule, on: boolean) => {
    const done = await send(rule.id, () =>
      on ? api.switchOn(site.id, rule, null) : api.pause(site.id, rule),
    );
    if (done)
      notify(
        on
          ? t("web.automationRules.onNow", { name: rule.name })
          : t("web.automationRules.paused", { name: rule.name }),
        true,
      );
  };

  const closeDialog = (more: string | null) => {
    landing.current = { more };
    setDialog(null);
  };
  const remove = async (rule: AutomationRule | UnavailableRule) => {
    const left = await send(rule.id, () => api.remove(site.id, rule));
    if (!live.current) return;
    closeDialog(
      left ? afterRemoved(rules, listedRules(left), rule.id) : rule.id,
    );
    if (left)
      notify(t("web.automationRules.removed", { name: rule.name }), true);
  };
  useLayoutEffect(() => {
    if (dialog || !landing.current) return;
    const { more } = landing.current;
    landing.current = null;
    const target =
      (more &&
        document.querySelector<HTMLElement>(`[data-rule-more="${more}"]`)) ||
      document.getElementById(`${id}-add`) ||
      pageHeading();
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  }, [dialog, id, view]);

  const open = (rule: AutomationRule | null, describing = false) => {
    setProblem(null);
    setSaid("");
    setEditing({ rule, describing });
  };
  const close = (rule: string | null) => {
    closed.current = { id: rule, describing: !!editing?.describing };
    setLeaving(false);
    setDirty(false);
    setEditing(null);
    // A save whose answer was lost may still have been made.
    void reload();
  };
  const leave = () => {
    if (unsaved) setLeaving(true);
    else close(editing?.rule?.id ?? null);
  };
  useLayoutEffect(() => {
    if (editing || !closed.current) return;
    const { id: rule, describing } = closed.current;
    closed.current = null;
    (
      document.getElementById(
        rule
          ? `${id}-${rule}-name`
          : `${id}-${describing ? "describe" : "add"}`,
      ) ??
      document.getElementById(`${id}-add`) ??
      pageHeading()
    )?.focus();
  }, [editing, id]);

  // What had focus may have gone with the role: a field, a button or a dialog.
  const built = useRef(mayBuild);
  useEffect(() => {
    const lost = built.current && !mayBuild;
    built.current = mayBuild;
    if (!lost) return;
    setDialog(null);
    restoreFocus(null, document, () => pageHeading());
  }, [mayBuild]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const title = t("web.automationRules.title");
  const choices = view?.choices;
  const restored = restoredText(rules);
  const overlaps = choices ? overlapNotes(rules, choices) : null;
  const editor = editing && choices ? editing : null;
  const editorTitle =
    editor?.rule?.name ??
    (editor?.describing
      ? t("web.ruleDraft.describe")
      : t("web.automationRules.newTitle"));
  const starts = (label: string) => (
    <>
      {view?.can_describe ? (
        <button
          id={`${id}-describe`}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={locked || !choices}
          onClick={() => open(null, true)}
        >
          <Icon id="sparkles" size={14} />
          {t("web.ruleDraft.describe")}
          <span className="sr-only">{t("web.ruleDraft.withAi")}</span>
        </button>
      ) : null}
      <button
        id={`${id}-add`}
        type="button"
        className="hum-btn hum-btn--primary"
        disabled={locked || !choices}
        onClick={() => open(null)}
      >
        <Icon id="plus" size={16} />
        {label}
      </button>
    </>
  );

  return (
    <>
      {compact ? (
        <div
          className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
          aria-hidden="true"
          onClick={closeDrawer}
        />
      ) : null}
      {!compact || drawerOpen ? (
        <aside
          id={`${id}-drawer`}
          className={`shell-tray settings-tray${compact ? " is-drawer is-open" : ""}`}
          aria-label={sitesCopy.settings}
          onKeyDown={(event) => {
            if (compact && event.key === "Escape") closeDrawer();
          }}
        >
          <SettingsTray
            {...tray}
            notify={notify}
            current="automation-rules"
            onClose={compact ? closeDrawer : undefined}
          />
        </aside>
      ) : null}

      <main
        className="shell-sheet sites-sheet"
        aria-label={editor ? editorTitle : title}
      >
        <header className="sheet-head">
          {compact ? (
            <button
              ref={trigger}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={sitesCopy.openSettingsTray}
              aria-expanded={drawerOpen}
              aria-controls={drawerOpen ? `${id}-drawer` : undefined}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon id="sidebar" size={16} />
            </button>
          ) : null}
          <nav className="at-crumbs-nav" aria-label={copy.breadcrumb}>
            <ol
              className={`sheet-crumbs is-chevron${editor ? " at-crumbs automation-crumbs" : ""}`}
            >
              <li>
                <span className="at-crumb">{site.name}</span>
              </li>
              {editor ? (
                <>
                  <li>
                    <button type="button" className="at-crumb" onClick={leave}>
                      {title}
                    </button>
                  </li>
                  <li aria-current="page">
                    <span className="at-crumb" title={editorTitle}>
                      {editorTitle}
                    </span>
                  </li>
                </>
              ) : (
                <li aria-current="page">{title}</li>
              )}
            </ol>
          </nav>
        </header>

        {editor && choices ? (
          <RuleEditor
            mayBuild={mayBuild}
            rule={editor.rule}
            rules={rules}
            describing={!!editor.describing}
            title={editorTitle}
            choices={choices}
            site={site}
            admin={access.admin}
            online={online}
            api={api}
            ask={ask}
            reload={reload}
            notify={notify}
            onRule={(rule) => setEditing({ ...editor, rule })}
            onDirty={setDirty}
            onRefusal={lost}
            onLeave={leave}
            onDone={() => close(editor.rule?.id ?? null)}
          />
        ) : (
          <div className="sites-body">
            <div className="sites-title">
              <h1 className="hum-type-title-page">{title}</h1>
              <p className="hum-type-body">
                {t("web.automationRules.introGaps", { site: site.name })}
              </p>
            </div>
            <div className="settings-page">
              {!mayBuild && view ? (
                <SheetNote
                  tone="neutral"
                  icon="lock"
                  title={t("web.automationRules.noAccess")}
                  body={t("web.automationRules.noAccessHelp", {
                    site: site.name,
                  })}
                />
              ) : !online && view ? (
                <SheetNote
                  tone="neutral"
                  icon="wifi-off"
                  title={t("web.automationRules.offline")}
                  body={t("web.automationRules.offlineHelp")}
                />
              ) : null}
              {problem && mayBuild ? (
                <SheetNote tone="redline" icon="alert" body={problem} />
              ) : null}
              {mayBuild && restored ? (
                <SheetNote tone="neutral" icon="alert" body={restored} />
              ) : null}
              <p className="sr-only" role="status">
                {said}
              </p>

              <section className="form-panel">
                {!mayBuild && !view ? (
                  <EmptyView
                    className="automation-none"
                    art={{ icon: "lock" }}
                    title={t("web.automationRules.noAccess")}
                    body={t("web.automationRules.noAccessHelp", {
                      site: site.name,
                    })}
                  />
                ) : failed && !view ? (
                  <LoadFailed
                    title={t("web.automationRules.loadFailed")}
                    body={
                      online
                        ? statesCopy.serverBody
                        : t("web.automationRules.loadOffline")
                    }
                    offline={!online}
                    onRetry={() => void load()}
                  />
                ) : !view ? (
                  <>
                    <h2>{t("web.automationRules.list")}</h2>
                    <SkeletonLines
                      rows={6}
                      label={t("web.automationRules.loading")}
                    />
                  </>
                ) : rules.length === 0 ? (
                  <EmptyView
                    className="automation-none"
                    art={{ icon: "source-automation" }}
                    title={t("web.automationRules.none")}
                    body={t("web.automationRules.noneExample")}
                    actions={
                      mayBuild
                        ? starts(t("web.automationRules.addFirst"))
                        : null
                    }
                  />
                ) : (
                  <>
                    <div className="form-panel-head automation-head">
                      <div>
                        <h2>{t("web.automationRules.list")}</h2>
                        <p>{t("web.automationRules.listOrder")}</p>
                      </div>
                      {mayBuild ? (
                        <span className="automation-starts">
                          {starts(t("web.automationRules.add"))}
                        </span>
                      ) : null}
                    </div>
                    <ol className="reason-list">
                      {rules.map((rule, index) =>
                        "position" in rule ? (
                          <li key={rule.id} className="automation-rule">
                            <span className="automation-number">
                              {index + 1}
                            </span>
                            <div className="automation-text">
                              <p className="automation-name">{rule.name}</p>
                              <Warning
                                text={t("web.automationRules.unreadable")}
                              />
                            </div>
                            {mayBuild ? (
                              <div className="automation-actions">
                                <RowMore
                                  label={t("web.automationRules.more", {
                                    name: rule.name,
                                  })}
                                  data-rule-more={rule.id}
                                >
                                  <MenuItem
                                    isDestructive
                                    isDisabled={locked}
                                    onAction={() =>
                                      setDialog({ kind: "remove", rule })
                                    }
                                  >
                                    {t("web.automationRules.remove")}
                                  </MenuItem>
                                </RowMore>
                              </div>
                            ) : null}
                          </li>
                        ) : (
                          <RuleRow
                            key={rule.id}
                            id={`${id}-${rule.id}`}
                            rule={rule}
                            choices={choices}
                            overlaps={overlaps?.get(rule.id) ?? []}
                            index={index}
                            count={rules.length}
                            timeZone={site.time_zone}
                            access={{ ...access, builds: mayBuild }}
                            small={small}
                            locked={locked}
                            busy={sending === rule.id}
                            onMove={(way) =>
                              void move(
                                rule,
                                way === "up" ? index - 1 : index + 1,
                                way,
                              )
                            }
                            onRunning={(on) => void setRunning(rule, on)}
                            onOpen={() => open(rule)}
                            onDid={() => setDialog({ kind: "did", rule })}
                            onRemove={() => setDialog({ kind: "remove", rule })}
                          />
                        ),
                      )}
                    </ol>
                  </>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
      {leaving && unsaved ? (
        <LeaveDialog
          intro={leaveIntro("automation-rules", site.name)}
          onStay={() => setLeaving(false)}
          onLeave={() => close(editing?.rule?.id ?? null)}
        />
      ) : null}
      {mayBuild && dialog?.kind === "did" ? (
        <RuleDid
          rule={dialog.rule}
          site={site}
          online={online}
          api={api}
          onOpen={(run) => onOpenRecord(run, dialog.rule.id)}
          onRefused={(answer) => {
            lost(answer, false);
            closeDialog(dialog.rule.id);
            void explain(answer);
          }}
          onClose={() => closeDialog(dialog.rule.id)}
        />
      ) : null}
      {mayBuild && dialog?.kind === "remove" ? (
        <Modal
          width={480}
          className="at-confirm-sheet"
          title={t("web.automationRules.removeTitle", {
            name: dialog.rule.name,
          })}
          intro={t("web.automationRules.removeHelp")}
          busy={sending === dialog.rule.id}
          onClose={() => closeDialog(dialog.rule.id)}
          onSubmit={() => void remove(dialog.rule)}
          body={null}
          note={null}
          actions={
            <>
              <Secondary
                busy={sending === dialog.rule.id}
                label={t("web.automationRules.keep")}
                onClick={() => closeDialog(dialog.rule.id)}
              />
              <Primary
                busy={sending === dialog.rule.id}
                online={online}
                destructive
                label={t("web.automationRules.removeRule")}
                busyLabel={t("web.automationRules.removing")}
              />
            </>
          }
        />
      ) : null}
    </>
  );
}

function RuleRow({
  id,
  rule,
  choices,
  overlaps,
  index,
  count,
  timeZone,
  access,
  small,
  locked,
  busy,
  onMove,
  onRunning,
  onOpen,
  onDid,
  onRemove,
}: {
  id: string;
  rule: AutomationRule;
  /** To tell what a rule names that can't be chosen any more. */
  choices: AutomationRuleChoices | undefined;
  overlaps: readonly OverlapNote[];
  index: number;
  count: number;
  timeZone: string;
  access: { builds: boolean; admin: boolean };
  /** Moving is in More where the row has no room for its buttons. */
  small: boolean;
  locked: boolean;
  busy: boolean;
  onMove: (way: "up" | "down") => void;
  onRunning: (on: boolean) => void;
  onOpen: () => void;
  onDid: () => void;
  onRemove: () => void;
}) {
  const { name } = rule;
  const now = new Date();
  const state = stateText(rule, timeZone, now);
  const control = controlOf(rule, access.admin);
  const first = index === 0;
  const last = index === count - 1;
  return (
    <li className="automation-rule">
      <span className="automation-number">{index + 1}</span>
      <div className="automation-text">
        <p className="automation-name">
          {access.builds ? (
            <button
              id={`${id}-name`}
              type="button"
              aria-label={t("web.automationRules.open", { name })}
              onClick={onOpen}
            >
              {name}
            </button>
          ) : (
            name
          )}{" "}
          {state ? (
            <span className={state.reason ? "is-amber" : undefined}>
              {state.text}
            </span>
          ) : null}
        </p>
        {state?.reason ? <Warning text={state.reason} /> : null}
        <p>{ruleSentence(draftOfRule(rule))}</p>
        <p className="automation-quiet">{quietText(rule, timeZone, now)}</p>
        {overlaps.map(({ key, text }) => (
          <Warning key={key} text={text} />
        ))}
        {refWarnings(rule, choices).map((text) => (
          <Warning key={text} text={text} />
        ))}
      </div>
      {access.builds ? (
        <div className="automation-actions">
          {small ? null : (
            <>
              <button
                id={`${id}-up`}
                type="button"
                className="hum-btn hum-btn--secondary reason-move"
                aria-label={t("web.automationRules.up", { name })}
                disabled={locked || first}
                onClick={() => onMove("up")}
              >
                <Icon id="arrow-up" size={14} />
              </button>
              <button
                id={`${id}-down`}
                type="button"
                className="hum-btn hum-btn--secondary reason-move"
                aria-label={t("web.automationRules.down", { name })}
                disabled={locked || last}
                onClick={() => onMove("down")}
              >
                <Icon id="arrow-down" size={14} />
              </button>
            </>
          )}
          <RowMore
            label={t("web.automationRules.more", { name })}
            data-rule-more={rule.id}
          >
            <MenuItem onAction={onOpen}>
              {t("web.automationRules.edit")}
            </MenuItem>
            <MenuItem onAction={onDid}>{t("web.automationRules.did")}</MenuItem>
            {small ? (
              <MenuItem
                isDisabled={locked || first}
                onAction={() => onMove("up")}
              >
                {t("web.automationRules.moveUp")}
              </MenuItem>
            ) : null}
            {small ? (
              <MenuItem
                isDisabled={locked || last}
                onAction={() => onMove("down")}
              >
                {t("web.automationRules.moveDown")}
              </MenuItem>
            ) : null}
            <MenuItem isDestructive isDisabled={locked} onAction={onRemove}>
              {t("web.automationRules.remove")}
            </MenuItem>
          </RowMore>
          {control === "pause" || control === "resume" ? (
            <AiSwitch
              label={
                control === "pause"
                  ? t("web.automationRules.switchedOn", { name })
                  : t("web.automationRules.switchedOff", { name })
              }
              checked={control === "pause"}
              // Being sent, it keeps its focus; a second press does nothing.
              disabled={locked && !busy}
              busy={busy}
              onChange={onRunning}
            />
          ) : control === "admin-only" ? (
            <p className="automation-quiet">
              {t("web.automationRules.adminOnly")}
            </p>
          ) : (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              aria-label={
                control === "review-on"
                  ? t("web.automationRules.reviewOnFor", { name })
                  : t("web.automationRules.reviewResumeFor", { name })
              }
              disabled={locked}
              onClick={onOpen}
            >
              {control === "review-on"
                ? t("web.automationRules.reviewOn")
                : t("web.automationRules.reviewResume")}
            </button>
          )}
        </div>
      ) : null}
    </li>
  );
}
