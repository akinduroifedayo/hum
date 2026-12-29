import { t } from "@hum/i18n/web";
import {
  type ApprovalRule,
  type ApprovalRuleInput,
  type ApprovalRulesError,
  type ApprovalRulesView,
  parseApprovalRules,
  type Site,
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
import {
  createCaller,
  type Failure,
  humFetch,
  type Request,
} from "../api-call.ts";
import {
  decidesText,
  type Ending,
  failureText,
  followRuleMove,
  goneText,
  matchesText,
  movedTo,
  overlapAbove,
  parseApprovalRulesError,
  waitingUnder,
} from "../approval-rules-model.ts";
import { RowMore } from "../asset-types/RowMore.tsx";
import { Modal, Primary, Secondary } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { useMedia } from "../use-media.ts";
import { EndApprovals } from "./EndApprovals.tsx";
import { RuleSheet } from "./RuleSheet.tsx";

const call = createCaller(humFetch, parseApprovalRulesError);

type Refused = Failure<ApprovalRulesError>;

export function ApprovalRulesPage({
  site,
  online,
  compact,
  tray,
  notify,
  onRefused,
}: {
  site: Pick<Site, "id" | "name" | "time_zone">;
  online: boolean;
  compact: boolean;
  tray: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "notify" | "onClose"
  >;
  notify: (message: string, done?: boolean) => void;
  onRefused: () => void;
}) {
  const id = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<ApprovalRulesView | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [sheet, setSheet] = useState<{ rule: ApprovalRule | null } | null>(
    null,
  );
  const [removing, setRemoving] = useState<ApprovalRule | null>(null);
  const [ending, setEnding] = useState<Ending | null>(null);
  const moved = useRef<
    | { id: string; way: "up" | "down" }
    | { id: string; to: number; reveal: () => void }
    | null
  >(null);
  const live = useRef(true);
  /** Counts answers, so a slower, older one never replaces a newer list. */
  const asked = useRef(0);

  const ask = useCallback(
    async (
      path: string,
      init: Request,
    ): Promise<{ view: ApprovalRulesView } | { refused: Refused }> => {
      const mine = ++asked.current;
      const result = await call(
        `/api/sites/${encodeURIComponent(site.id)}/approval-rules${path}`,
        init,
        parseApprovalRules,
      );
      if (!live.current) return { refused: { error: "no_connection" } };
      if (!result.ok) {
        if (result.error.error === "role_refused") onRefused();
        return { refused: result.error };
      }
      if (mine === asked.current) setView(result.value);
      return { view: result.value };
    },
    [site.id, onRefused],
  );

  const load = useCallback(async () => {
    setFailed(false);
    const answer = await ask("", { method: "GET" });
    if (live.current && "refused" in answer) setFailed(true);
    return "view" in answer ? answer.view : null;
  }, [ask]);

  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);

  const send = async (what: string, path: string, init: Request) => {
    if (sending) return false;
    setSending(what);
    setProblem(null);
    const answer = await ask(path, init);
    if (!live.current) return false;
    if ("refused" in answer) {
      const { error } = answer.refused;
      if (error === "not_found" || error === "approval_order_changed")
        await ask("", { method: "GET" });
      setProblem(failureText(answer.refused, site.time_zone));
    }
    setSending(null);
    return "view" in answer;
  };

  const rules = view?.rules ?? [];
  const choices = view?.choices;
  const locked = !online || sending !== null;

  const move = async (
    rule: ApprovalRule,
    index: number,
    way: "up" | "down",
  ) => {
    const to = way === "up" ? index - 1 : index + 1;
    // MenuItem returns focus before invoking the action. This keyed button
    // can stay focused even as its row moves outside the settings pane.
    const more = document.activeElement;
    const area = more?.closest(".sites-body");
    const target =
      more instanceof HTMLButtonElement &&
      more.dataset.ruleMore === rule.id &&
      area
        ? { id: rule.id, to, reveal: followRuleMove(more, area) }
        : { id: rule.id, way };
    const done = await send(rule.id, "/order", {
      method: "PUT",
      body: movedTo(rules, rule.id, to),
    });
    if (done || "way" in target) moved.current = target;
    if (done)
      setSaid(
        t("web.approvalRules.moved", { name: rule.name, number: to + 1 }),
      );
  };
  useLayoutEffect(() => {
    if (sending || !moved.current) return;
    const target = moved.current;
    moved.current = null;
    if ("reveal" in target) {
      if (rules[target.to]?.id === target.id) target.reveal();
      return;
    }
    const { id: rule, way } = target;
    for (const button of [way, way === "up" ? "down" : "up"]) {
      const found = document.getElementById(`${id}-${rule}-${button}`);
      if (found instanceof HTMLButtonElement && !found.disabled) {
        found.focus();
        return;
      }
    }
  });

  const save = async (
    rule: ApprovalRule | null,
    input: ApprovalRuleInput,
    above: string | null,
    newId: string,
  ): Promise<Refused | null> => {
    const answer = await ask(
      rule ? `/${rule.id}` : "",
      rule
        ? { method: "PUT", body: { ...input, version: rule.version, above } }
        : { method: "POST", body: { ...input, id: newId, above } },
    );
    if ("refused" in answer) {
      const { error } = answer.refused;
      if (error === "invalid" || error === "approval_order_changed")
        await ask("", { method: "GET" });
      return answer.refused;
    }
    setSheet(null);
    setProblem(null);
    notify(t("web.approvalRules.saved", { name: input.name }), true);
    return null;
  };

  /**
   * Asks first when approvals would end. What waits is read again, because
   * the list may have been open for a while.
   */
  const end = async (next: Ending) => {
    if (sending) return;
    const rule = next.kind === "site" ? null : next.rule;
    setSending(rule?.id ?? "site");
    setProblem(null);
    const answer = await ask("", { method: "GET" });
    if (!live.current) return;
    setSending(null);
    if ("refused" in answer)
      setProblem(failureText(answer.refused, site.time_zone));
    else if (waitingUnder(answer.view, rule).length > 0) setEnding(next);
    else if (next.kind === "remove") setRemoving(next.rule);
    else await switchOff(next);
  };
  const switchOff = (next: Ending) =>
    next.kind === "site"
      ? send("site", "", { method: "PATCH", body: { on: false } })
      : send(next.rule.id, `/${next.rule.id}`, {
          method: "PATCH",
          body: { enabled: false },
        });

  const remove = async (rule: ApprovalRule) => {
    const done = await send(rule.id, `/${rule.id}`, { method: "DELETE" });
    if (!live.current) return;
    setRemoving(null);
    if (!done) return;
    notify(t("web.approvalRules.removed", { name: rule.name }), true);
    requestAnimationFrame(() => addButton.current?.focus());
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const title = t("web.approvalRules.title");
  const askLabel = t("web.approvalRules.ask", { site: site.name });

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
            current="approval-rules"
            onClose={compact ? closeDrawer : undefined}
          />
        </aside>
      ) : null}

      <main className="shell-sheet sites-sheet" aria-label={title}>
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
          <nav aria-label={copy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li>{site.name}</li>
              <li aria-current="page">{title}</li>
            </ol>
          </nav>
        </header>

        <div className="sites-body">
          <div className="sites-title">
            <h1 className="hum-type-title-page">{title}</h1>
            <p className="hum-type-body">{t("web.approvalRules.intro")}</p>
          </div>

          <div className="settings-page">
            {!online && view ? (
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={t("web.approvalRules.offline")}
                body={t("web.approvalRules.offlineHelp")}
              />
            ) : null}
            {problem ? (
              <SheetNote tone="redline" icon="alert" body={problem} />
            ) : null}
            <p className="sr-only" role="status">
              {said}
            </p>

            {!view ? (
              <section className="form-panel">
                {failed ? (
                  <LoadFailed
                    title={t("web.approvalRules.loadFailed")}
                    body={
                      online
                        ? statesCopy.serverBody
                        : t("web.approvalRules.loadOffline")
                    }
                    offline={!online}
                    onRetry={() => void load()}
                  />
                ) : (
                  <>
                    <h2>{t("web.approvalRules.list")}</h2>
                    <SkeletonLines
                      rows={6}
                      label={t("web.approvalRules.loading")}
                    />
                  </>
                )}
              </section>
            ) : (
              <>
                <section className="form-panel" aria-label={askLabel}>
                  <div className="ai-row ai-switch-row">
                    <div className="ai-row-text">
                      <span className="ai-row-label">{askLabel}</span>
                      <span className="ai-row-detail" id={`${id}-ask`}>
                        {view.on
                          ? t("web.approvalRules.askOn")
                          : t("web.approvalRules.askOff")}
                      </span>
                    </div>
                    <div className="ai-lane">
                      <AiSwitch
                        label={askLabel}
                        describedBy={`${id}-ask`}
                        checked={view.on}
                        disabled={locked}
                        busy={sending === "site"}
                        onChange={(on) =>
                          void (on
                            ? send("site", "", {
                                method: "PATCH",
                                body: { on },
                              })
                            : end({ kind: "site", site: site.name }))
                        }
                      />
                    </div>
                  </div>
                </section>

                <section className="form-panel">
                  {rules.length === 0 ? (
                    <EmptyView
                      className="approval-none"
                      art={{ icon: "approval" }}
                      title={t("web.approvalRules.none")}
                      body={t("web.approvalRules.noneHelp")}
                      actions={
                        <button
                          ref={addButton}
                          type="button"
                          className="hum-btn hum-btn--primary"
                          disabled={locked}
                          onClick={() => setSheet({ rule: null })}
                        >
                          <Icon id="plus" size={16} />
                          {t("web.approvalRules.addFirst")}
                        </button>
                      }
                    />
                  ) : (
                    <>
                      <div className="form-panel-head approval-head">
                        <div>
                          <h2>{t("web.approvalRules.list")}</h2>
                          <p className="ai-row-detail">
                            {t("web.approvalRules.listHelp")}
                          </p>
                        </div>
                        <button
                          ref={addButton}
                          type="button"
                          className="hum-btn hum-btn--primary"
                          disabled={locked}
                          onClick={() => setSheet({ rule: null })}
                        >
                          <Icon id="plus" size={16} />
                          {t("web.approvalRules.add")}
                        </button>
                      </div>
                      <ol className="reason-list">
                        {rules.map((rule, index) => (
                          <RuleRow
                            key={rule.id}
                            id={`${id}-${rule.id}`}
                            rule={rule}
                            index={index}
                            view={view}
                            locked={locked}
                            busy={sending === rule.id}
                            onMove={(way) => void move(rule, index, way)}
                            onEnabled={(enabled) =>
                              void (enabled
                                ? send(rule.id, `/${rule.id}`, {
                                    method: "PATCH",
                                    body: { enabled },
                                  })
                                : end({ kind: "off", rule }))
                            }
                            onEdit={() => setSheet({ rule })}
                            onRemove={() => void end({ kind: "remove", rule })}
                          />
                        ))}
                      </ol>
                    </>
                  )}
                </section>
                <p className="ai-row-detail">
                  {t("web.approvalRules.emergency")}
                </p>
              </>
            )}
          </div>
        </div>
      </main>

      {sheet && view && choices ? (
        <RuleSheet
          rule={sheet.rule}
          view={view}
          choices={choices}
          site={site}
          online={online}
          onSave={save}
          onReload={async () => {
            const answer = await ask("", { method: "GET" });
            return "view" in answer ? answer.view : null;
          }}
          onClose={() => {
            setSheet(null);
            // A save whose answer was lost may still have been made.
            void ask("", { method: "GET" });
          }}
        />
      ) : null}
      {ending && view ? (
        <EndApprovals
          ending={ending}
          waiting={waitingUnder(
            view,
            ending.kind === "site" ? null : ending.rule,
          )}
          currency={view.currency}
          busy={sending !== null}
          online={online}
          onClose={() => setEnding(null)}
          onEnd={() =>
            void (async () => {
              if (ending.kind === "remove") await remove(ending.rule);
              else await switchOff(ending);
              if (live.current) setEnding(null);
            })()
          }
        />
      ) : null}
      {removing ? (
        <Modal
          width={480}
          className="at-confirm-sheet"
          title={t("web.approvalRules.removeTitle", { name: removing.name })}
          intro={t("web.approvalRules.removeHelp")}
          busy={sending === removing.id}
          onClose={() => setRemoving(null)}
          onSubmit={() => void remove(removing)}
          body={null}
          note={null}
          actions={
            <>
              <Secondary
                busy={sending === removing.id}
                label={t("web.approvalRules.keep")}
                onClick={() => setRemoving(null)}
              />
              <Primary
                busy={sending === removing.id}
                online={online}
                destructive
                label={t("web.approvalRules.remove")}
                busyLabel={t("web.approvalRules.removing")}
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
  index,
  view,
  locked,
  busy,
  onMove,
  onEnabled,
  onEdit,
  onRemove,
}: {
  id: string;
  rule: ApprovalRule;
  index: number;
  view: ApprovalRulesView;
  locked: boolean;
  busy: boolean;
  onMove: (way: "up" | "down") => void;
  onEnabled: (enabled: boolean) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { name } = rule;
  const narrow = useMedia("(width < 768px)");
  const first = locked || index === 0;
  const last = locked || index === view.rules.length - 1;
  const waiting = waitingUnder(view, rule).length;
  const higher = overlapAbove(
    view.rules,
    rule,
    index,
    view.choices?.places ?? [],
  );
  const warnings = [
    goneText(rule),
    higher &&
      t("web.approvalRules.overlap", {
        number: view.rules.indexOf(higher) + 1,
      }),
  ].filter((text) => text !== null);
  return (
    <li className="approval-rule">
      <span className="approval-number">{index + 1}</span>
      <div className="approval-text">
        <p className="approval-name">
          {name}
          {waiting > 0 ? (
            <span className="is-waiting">
              {t("web.approvalRules.waiting", { count: waiting })}
            </span>
          ) : null}
          {rule.enabled ? null : <span>{t("web.approvalRules.off")}</span>}
        </p>
        <p>{matchesText(rule, view.currency)}</p>
        <p className="approval-quiet">{decidesText(rule)}</p>
        {warnings.map((text) => (
          <p key={text} className="approval-warning">
            <Icon id="alert" size={14} />
            {text}
          </p>
        ))}
      </div>
      <div className="approval-actions">
        {narrow ? null : (
          <>
            <button
              id={`${id}-up`}
              type="button"
              className="hum-btn hum-btn--secondary reason-move"
              aria-label={t("web.approvalRules.up", { name })}
              disabled={first}
              onClick={() => onMove("up")}
            >
              <Icon id="arrow-up" size={14} />
            </button>
            <button
              id={`${id}-down`}
              type="button"
              className="hum-btn hum-btn--secondary reason-move"
              aria-label={t("web.approvalRules.down", { name })}
              disabled={last}
              onClick={() => onMove("down")}
            >
              <Icon id="arrow-down" size={14} />
            </button>
          </>
        )}
        <RowMore
          data-rule-more={rule.id}
          label={t("web.approvalRules.more", { name })}
        >
          <MenuItem isDisabled={locked} onAction={onEdit}>
            {t("web.approvalRules.edit")}
          </MenuItem>
          {narrow && (
            <MenuItem isDisabled={first} onAction={() => onMove("up")}>
              {t("web.orderPage.moveUp")}
            </MenuItem>
          )}
          {narrow && (
            <MenuItem isDisabled={last} onAction={() => onMove("down")}>
              {t("web.orderPage.moveDown")}
            </MenuItem>
          )}
          <MenuItem isDisabled={locked} isDestructive onAction={onRemove}>
            {t("web.approvalRules.remove")}
          </MenuItem>
        </RowMore>
        <AiSwitch
          label={t("web.approvalRules.switch", { name })}
          checked={rule.enabled}
          disabled={locked}
          busy={busy}
          onChange={onEnabled}
        />
      </div>
    </li>
  );
}
