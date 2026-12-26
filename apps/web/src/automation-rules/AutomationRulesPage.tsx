import { t } from "@hum/i18n/web";
import type {
  AutomationRule,
  AutomationRuleChoices,
  AutomationRulesError,
  AutomationRulesView,
  Site,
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
import type { Result } from "../api-call.ts";
import { RowMore } from "../asset-types/RowMore.tsx";
import { SheetNote } from "../auth/Field.tsx";
import {
  type AutomationRulesApi,
  createAutomationRulesApi,
  type RulesRefused,
} from "../automation-rules-api.ts";
import {
  controlOf,
  draftOfRule,
  failureText,
  goneTexts,
  latestView,
  movedTo,
  type OverlapNote,
  overlapNotes,
  ruleSentence,
  stateText,
} from "../automation-rules-model.ts";
import { pageHeading } from "../focus-return.ts";
import { leaveIntro } from "../leave-guard.ts";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { useMedia } from "../use-media.ts";
import { RuleEditor } from "./RuleEditor.tsx";
import { Warning } from "./RuleFields.tsx";

const humApi = createAutomationRulesApi();

/** Settings › Automation rules (#1494): a site's rules, and the page that builds one. */
export function AutomationRulesPage({
  site,
  access,
  online,
  compact,
  tray,
  api = humApi,
  notify,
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
  notify: (message: string, done?: boolean) => void;
  onDirty: (dirty: boolean) => void;
  onRefused: () => void;
}) {
  const id = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<AutomationRulesView | null>(null);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [editing, setEditing] = useState<{
    rule: AutomationRule | null;
  } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const moved = useRef<{ id: string; way: "up" | "down" } | null>(null);
  /** The rule whose page just closed; null when it was a new one. */
  const closed = useRef<{ id: string | null } | null>(null);
  const live = useRef(true);
  /** Counts calls, so a slower, older answer never replaces a newer list. */
  const asked = useRef(0);
  const small = useMedia("(max-width: 767px)");
  const mayBuild = access.builds && !refused;

  const ask = useCallback(
    async (
      call: Promise<Result<AutomationRulesView, AutomationRulesError>>,
    ): Promise<{ view: AutomationRulesView } | { refused: RulesRefused }> => {
      const mine = ++asked.current;
      const answer = await call;
      if (!live.current) return { refused: { error: "no_connection" } };
      if (!answer.ok) {
        const { error } = answer;
        if (error.error === "role_refused") setRefused(true);
        if (
          error.error === "role_refused" ||
          (error.error === "server_error" && error.status === 401)
        )
          onRefused();
        return { refused: error };
      }
      if (mine === asked.current) {
        setView((was) => latestView(was, answer.value));
        setFailed(false);
      }
      return { view: answer.value };
    },
    [onRefused],
  );

  const reload = useCallback(async () => {
    const answer = await ask(api.list(site.id));
    return "view" in answer ? answer.view : null;
  }, [ask, api, site.id]);
  const load = useCallback(async () => {
    setFailed(false);
    if (!(await reload()) && live.current) setFailed(true);
  }, [reload]);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (access.builds) void load();
  }, [access.builds, load]);

  const unsaved = dirty && editing !== null && mayBuild;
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

  const send = async (
    rule: string,
    call: () => Promise<Result<AutomationRulesView, AutomationRulesError>>,
  ): Promise<boolean> => {
    if (sending) return false;
    setSending(rule);
    setProblem(null);
    setSaid("");
    const answer = await ask(call());
    if (!live.current) return false;
    if ("refused" in answer) {
      const { error } = answer.refused;
      // The list on screen is out of date, so what it says now comes with why.
      if (error !== "no_connection" && error !== "server_error") await reload();
      setProblem(failureText(answer.refused, site.time_zone));
    }
    setSending(null);
    return "view" in answer;
  };

  const rules = view?.rules ?? [];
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

  const open = (rule: AutomationRule | null) => {
    setProblem(null);
    setSaid("");
    setEditing({ rule });
  };
  const close = (rule: string | null) => {
    closed.current = { id: rule };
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
    const { id: rule } = closed.current;
    closed.current = null;
    (
      document.getElementById(rule ? `${id}-${rule}-name` : `${id}-add`) ??
      pageHeading()
    )?.focus();
  }, [editing, id]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const title = t("web.automationRules.title");
  const choices = view?.choices;
  const overlaps = choices ? overlapNotes(rules, choices) : null;
  const editor = editing && mayBuild && choices ? editing : null;
  const editorTitle = editor?.rule?.name ?? t("web.automationRules.newTitle");
  const addButton = (label: string) => (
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
          <nav aria-label={copy.breadcrumb} className="at-crumbs-nav">
            <ol
              className={`sheet-crumbs is-chevron${editor ? " at-crumbs" : ""}`}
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
            rule={editor.rule}
            rules={rules}
            title={editorTitle}
            choices={choices}
            site={site}
            admin={access.admin}
            online={online}
            api={api}
            ask={ask}
            reload={reload}
            notify={notify}
            onRule={(rule) => setEditing({ rule })}
            onDirty={setDirty}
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
              {mayBuild &&
              rules.some((rule) => rule.state.kind === "restored") ? (
                <SheetNote
                  tone="neutral"
                  icon="alert"
                  body={t("web.automationRules.restored")}
                />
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
                        ? addButton(t("web.automationRules.addFirst"))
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
                      {mayBuild
                        ? addButton(t("web.automationRules.add"))
                        : null}
                    </div>
                    <ol className="reason-list">
                      {rules.map((rule, index) => (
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
                        />
                      ))}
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
}) {
  const { name } = rule;
  const state = stateText(rule, timeZone, new Date());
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
        <p className="automation-quiet">
          {t("web.automationRules.author", { name: rule.author.name })}
        </p>
        {overlaps.map(({ key, text }) => (
          <Warning key={key} text={text} />
        ))}
        {goneTexts(rule, choices).map((text) => (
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
          <RowMore label={t("web.automationRules.more", { name })}>
            <MenuItem onAction={onOpen}>
              {t("web.automationRules.edit")}
            </MenuItem>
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
