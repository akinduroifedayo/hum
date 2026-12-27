import { t } from "@hum/i18n/web";
import {
  containsRecordText,
  followSiteChannel,
  type MyNotificationSettings,
  type MySettingsInput,
  myNotificationDraft,
  notificationDraftChanged,
  notificationEventLabel,
  notificationQuietLine,
  notificationSettingChannels,
  notificationSettingsPath,
  parseMyNotificationSettings,
  parseNotificationSettingsError,
  parseQuietHours,
  parseSiteNotificationView,
  type SiteNotificationDefaultsView,
  notificationSettingsCopy as words,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { TimeField } from "@/time-field.tsx";
import { AiSwitch } from "../ai/AiSettingsPage.tsx";
import { createCaller, humFetch } from "../api-call.ts";
import { SettingsFoot } from "../settings/SettingsFoot.tsx";
import { Icon } from "../shell/Icon.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import {
  LoadFailed,
  OfflineNote,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { PushModeSection } from "./PushModeSection.tsx";

const call = createCaller(humFetch, parseNotificationSettingsError);
const refreshMs = 30_000;
type Editor =
  | { mode: "mine"; view: MyNotificationSettings; draft: MySettingsInput }
  | {
      mode: "site";
      view: SiteNotificationDefaultsView;
      draft: SiteNotificationDefaultsView["events"];
    };
type Problem = "load" | "save" | "changed" | "badTimeZone" | "noAccess";

export function NotificationSettingsPage({
  mode,
  siteId,
  siteName,
  timeZone,
  online,
  onBack,
  onOpenDeliveryLog,
  onNotice,
  onSessionChanged,
  onDirty,
}: {
  mode: Editor["mode"];
  siteId: string;
  siteName: string;
  timeZone: string;
  online: boolean;
  onBack: () => void;
  onOpenDeliveryLog?: (mailEnabled: boolean) => void;
  onNotice?: (text: string) => void;
  onSessionChanged: () => void;
  /** Edits since the last load or save; the Shell asks before leaving (#669). */
  onDirty: (dirty: boolean) => void;
}) {
  const path =
    mode === "mine"
      ? notificationSettingsPath(siteId)
      : `/api/sites/${encodeURIComponent(siteId)}/notification-defaults`;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const dirty =
    editor?.mode === "mine"
      ? notificationDraftChanged(editor.view, editor.draft)
      : !!editor?.draft.some(
          ({ push, email }, index) =>
            push !== editor.view.events[index]?.push ||
            email !== editor.view.events[index]?.email,
        );
  const [reload, setReload] = useState(0);
  const activeSave = useRef<AbortController | null>(null);
  const error = useRef<HTMLParagraphElement>(null);
  const quietFrom = useRef<HTMLInputElement>(null);
  const quietTo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (problem) error.current?.scrollIntoView({ block: "nearest" });
  }, [problem]);
  const heading = useRef<HTMLHeadingElement>(null);
  const sessionChanged = useRef(onSessionChanged);
  sessionChanged.current = onSessionChanged;

  useEffect(() => {
    heading.current?.focus();
    return () => activeSave.current?.abort();
  }, []);

  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const loaded = editor !== null;
  useEffect(() => {
    if (!online || loaded) return;
    const request = new AbortController();
    const init = { method: "GET", signal: request.signal } as const;
    setProblem(null);
    setEditor(null);
    void (async () => {
      const result =
        mode === "mine"
          ? await call(path, init, parseMyNotificationSettings)
          : await call(path, init, parseSiteNotificationView);
      if (request.signal.aborted) return;
      if (!result.ok) {
        const code = result.error.error;
        if (code === "signed_out" || code === "session_ended")
          sessionChanged.current();
        setProblem(
          code === "no_inbox" || code === "not_found" || code === "role_refused"
            ? "noAccess"
            : "load",
        );
        return;
      }
      if (result.value.site_id !== siteId) {
        setProblem("load");
        return;
      }
      const view = result.value;
      setEditor(
        "quiet" in view
          ? { mode: "mine", view, draft: myNotificationDraft(view) }
          : { mode: "site", view, draft: view.events },
      );
    })();
    return () => request.abort();
  }, [mode, online, loaded, path, siteId, reload]);
  useEffect(() => {
    if (
      mode !== "mine" ||
      !online ||
      !loaded ||
      saving ||
      problem === "changed"
    )
      return;
    const request = new AbortController();
    let pending = false;
    const timer = window.setInterval(async () => {
      if (pending || activeSave.current) return;
      pending = true;
      const result = await call(
        path,
        { method: "GET", signal: request.signal },
        parseMyNotificationSettings,
      );
      pending = false;
      if (
        !request.signal.aborted &&
        result.ok &&
        result.value.site_id === siteId
      ) {
        const { now, push_mode } = result.value;
        setEditor((current) =>
          current?.mode === "mine"
            ? { ...current, view: { ...current.view, now, push_mode } }
            : current,
        );
      }
    }, refreshMs);
    return () => {
      window.clearInterval(timer);
      request.abort();
    };
  }, [mode, online, loaded, saving, path, siteId, problem]);

  const edit = (next: Editor) => {
    setEditor(next);
    setProblem(null);
  };
  const reloadAll = () => {
    setEditor(null);
    setReload((value) => value + 1);
  };
  const dropDraft = () => {
    if (!editor) return;
    setEditor(
      editor.mode === "mine"
        ? { ...editor, draft: myNotificationDraft(editor.view) }
        : { ...editor, draft: editor.view.events },
    );
  };
  const discard = () => {
    if (problem === "changed" && online) return reloadAll();
    dropDraft();
    if (problem !== "changed") setProblem(null);
  };
  const disabled = saving || problem === "changed" || problem === "noAccess";
  const quiet = editor?.mode === "mine" ? editor.draft.quiet : null;
  const invalidHours = quiet !== null && parseQuietHours(quiet) === null;
  const wrongHours = {
    from: invalidHours && !quiet.from,
    to: invalidHours && (!quiet.to || quiet.to === quiet.from),
  };

  const save = async () => {
    if (!editor || !dirty || !online || disabled || activeSave.current) return;
    if (invalidHours) {
      (wrongHours.from ? quietFrom : quietTo).current?.focus();
      return;
    }
    const request = new AbortController();
    activeSave.current = request;
    setProblem(null);
    setSaving(true);
    const result =
      editor.mode === "mine"
        ? await call(
            path,
            {
              method: "PUT",
              signal: request.signal,
              body: editor.draft,
            },
            parseMyNotificationSettings,
          )
        : await call(
            path,
            {
              method: "PUT",
              signal: request.signal,
              body: {
                version: editor.view.version,
                defaults: Object.fromEntries(
                  editor.draft.map(({ kind, push, email }) => [
                    kind,
                    { push, email },
                  ]),
                ),
              },
            },
            parseSiteNotificationView,
          );
    if (request.signal.aborted) return;
    activeSave.current = null;
    setSaving(false);
    if (!result.ok) {
      const code = result.error.error;
      if (code === "signed_out" || code === "session_ended")
        sessionChanged.current();
      switch (code) {
        case "notification_settings_changed":
        case "no_mail":
          setProblem("changed");
          break;
        case "bad_time_zone":
          setProblem("badTimeZone");
          break;
        case "role_refused":
        case "no_inbox":
        case "not_found":
          setProblem("noAccess");
          sessionChanged.current();
          break;
        default:
          setProblem("save");
      }
      return;
    }
    const view = result.value;
    if (view.site_id !== siteId) {
      setProblem("save");
      return;
    }
    setEditor(
      "quiet" in view
        ? { mode: "mine", view, draft: myNotificationDraft(view) }
        : { mode: "site", view, draft: view.events },
    );
    onNotice?.(words.saved);
  };

  const events =
    editor?.mode === "mine"
      ? editor.view.events.map(({ kind, site_push, site_email }) => {
          const choice = editor.draft.choices[kind];
          return {
            kind,
            custom: choice,
            site: { push: site_push, email: site_email },
            push: choice?.push ?? site_push,
            email: choice?.email ?? site_email,
          };
        })
      : (editor?.draft ?? []);
  const matches = events.filter(({ kind }) =>
    containsRecordText(notificationEventLabel(kind), query),
  );
  const pushMode = editor?.mode === "mine" ? editor.view.push_mode : null;
  const channels = notificationSettingChannels(
    editor?.view.mail ?? false,
    pushMode,
  );
  const switchRow = (
    label: string,
    checked: boolean,
    onChange: (on: boolean) => void,
  ) => (
    <div className="ai-row ai-switch-row">
      <span className="ai-row-text ai-row-label">{label}</span>
      <div className="ai-lane">
        <AiSwitch
          label={label}
          checked={checked}
          disabled={disabled}
          onChange={onChange}
        />
      </div>
    </div>
  );
  return (
    <main className="notif-page notif-settings-page">
      {mode === "site" ? (
        <header className="sheet-head notif-settings-head">
          <ol className="sheet-crumbs is-chevron at-crumbs">
            <li>
              <button type="button" className="at-crumb" onClick={onBack}>
                {copy.manage}
              </button>
            </li>
            <li aria-current="page">{words.title}</li>
          </ol>
          <SectionMenu scope=".notif-page" headings=".notif-settings h2" />
        </header>
      ) : null}
      <div className="notif-settings-scroll">
        <div
          className={
            mode === "site"
              ? "notif-settings notif-settings-body"
              : "notif-page-column notif-settings notif-settings-personal"
          }
        >
          {mode === "mine" ? (
            <button
              type="button"
              className="notif-text-btn notif-back"
              onClick={onBack}
            >
              <Icon id="chevron-right" size={iconSize.compact} />
              {words.back}
            </button>
          ) : null}
          <h1
            ref={heading}
            tabIndex={-1}
            className={mode === "site" ? "hum-type-title-page" : undefined}
          >
            {words.title}
          </h1>
          {!online ? <OfflineNote body={words.offline} /> : null}
          {problem === "noAccess" ? (
            <p role="alert" ref={error}>
              {words.noAccess}
            </p>
          ) : null}
          <div className="settings-page is-wide notif-settings-columns">
            {mode === "site" ? (
              <div className="notif-settings-side">
                <PushModeSection
                  online={online}
                  onNotice={onNotice}
                  onSessionChanged={onSessionChanged}
                />
                {onOpenDeliveryLog ? (
                  <section className="form-panel notif-delivery-log">
                    <div className="ai-row">
                      <h2 className="ai-row-text ai-row-label">
                        {t("web.deliveryLog.title")}
                      </h2>
                      <div className="ai-lane">
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          onClick={() =>
                            onOpenDeliveryLog(editor?.view.mail ?? false)
                          }
                        >
                          {t("web.deliveryLog.openLog")}
                        </button>
                      </div>
                    </div>
                  </section>
                ) : null}
              </div>
            ) : null}
            {editor || (online && problem !== "noAccess") ? (
              <section className="form-panel notif-settings-channels">
                {mode === "site" ? (
                  <>
                    <div className="form-panel-head">
                      <h2>{words.siteDefaults}</h2>
                      <p>{siteName}</p>
                    </div>
                    <p className="ai-row-detail">{words.defaultsHelp}</p>
                  </>
                ) : null}
                {editor ? (
                  <>
                    {pushMode === "off" ? (
                      <p role="status" className="ai-row-detail">
                        {words.pushOff}
                      </p>
                    ) : null}
                    <div className="notif-settings-search">
                      <RecordSearch
                        label={words.find}
                        query={query}
                        onChange={setQuery}
                      />
                      <span role="status">
                        {matches.length
                          ? `${matches.length} / ${events.length}`
                          : words.empty}
                      </span>
                    </div>
                    <table className="notif-settings-matrix">
                      <thead>
                        <tr>
                          <th scope="col">{words.event}</th>
                          <th scope="col">{words.inbox}</th>
                          {channels.map((channel) => (
                            <th
                              scope="col"
                              key={channel}
                              className={`is-${channel}`}
                            >
                              {words[channel]}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {matches.map((event) => {
                          const label = notificationEventLabel(event.kind);
                          return (
                            <tr key={event.kind}>
                              <th scope="row">
                                <span>{label}</span>
                                {editor.mode === "mine" &&
                                  "custom" in event &&
                                  channels.map((channel) => {
                                    if (event.custom?.[channel] === undefined)
                                      return null;
                                    const follow = words.follow(
                                      words[channel],
                                      event.site[channel],
                                    );
                                    return (
                                      <button
                                        key={channel}
                                        type="button"
                                        className="notif-text-btn notif-follow"
                                        disabled={disabled}
                                        aria-label={words.channelFor(
                                          follow,
                                          label,
                                        )}
                                        onClick={() => {
                                          edit({
                                            ...editor,
                                            draft: {
                                              ...editor.draft,
                                              choices: followSiteChannel(
                                                editor.draft.choices,
                                                event.kind,
                                                channel,
                                              ),
                                            },
                                          });
                                          document
                                            .getElementById(
                                              `delivery-${event.kind}-${channel}`,
                                            )
                                            ?.focus();
                                        }}
                                      >
                                        {follow}
                                      </button>
                                    );
                                  })}
                              </th>
                              <td>
                                <Icon id="lock" size={iconSize.small} />
                                <span className="sr-only">
                                  {words.inboxLocked}
                                </span>
                              </td>
                              {channels.map((channel) => {
                                const note =
                                  channel === "push"
                                    ? words.pushNote(event.kind)
                                    : null;
                                const noteId = `delivery-${event.kind}-${channel}-note`;
                                return (
                                  <td key={channel} className={`is-${channel}`}>
                                    <div className="notif-switch">
                                      <AiSwitch
                                        describedBy={note ? noteId : undefined}
                                        id={`delivery-${event.kind}-${channel}`}
                                        label={words.channelFor(
                                          words[channel],
                                          label,
                                        )}
                                        checked={event[channel]}
                                        disabled={disabled}
                                        onChange={(on) => {
                                          if (editor.mode === "mine") {
                                            const choices =
                                              editor.draft.choices;
                                            edit({
                                              ...editor,
                                              draft: {
                                                ...editor.draft,
                                                choices: {
                                                  ...choices,
                                                  [event.kind]: {
                                                    ...choices[event.kind],
                                                    [channel]: on,
                                                  },
                                                },
                                              },
                                            });
                                          } else {
                                            edit({
                                              ...editor,
                                              draft: editor.draft.map((row) =>
                                                row.kind === event.kind
                                                  ? { ...row, [channel]: on }
                                                  : row,
                                              ),
                                            });
                                          }
                                        }}
                                      />
                                      {note ? (
                                        <span
                                          id={noteId}
                                          className="notif-note"
                                        >
                                          {note}
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {!editor.view.mail ? (
                      <p className="ai-row-detail">{words.noMail}</p>
                    ) : null}
                    {editor.mode === "mine" &&
                    Object.keys(editor.draft.choices).length > 0 &&
                    !query ? (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        disabled={disabled}
                        onClick={() =>
                          edit({
                            ...editor,
                            draft: { ...editor.draft, choices: {} },
                          })
                        }
                      >
                        {words.reset}
                      </button>
                    ) : null}
                  </>
                ) : problem === "load" ? (
                  <LoadFailed
                    title={words.loadFailed}
                    body={statesCopy.serverBody}
                    onRetry={reloadAll}
                  />
                ) : (
                  <SkeletonLines label={words.loadingLabel} />
                )}
              </section>
            ) : null}
            {editor?.mode === "mine" ? (
              <section className="form-panel notif-settings-hours">
                <h2>{words.quietHours}</h2>
                <div className="ai-row">
                  <div className="ai-row-text">
                    <h3 className="ai-row-label">{words.offShift}</h3>
                    {editor.view.crews.length === 0 ? (
                      <p className="ai-row-detail">{words.noCrew}</p>
                    ) : (
                      <ul className="ai-row-detail">
                        {editor.view.crews.map(({ id, name, shift }) => (
                          <li key={id}>
                            {shift
                              ? words.shift(
                                  name,
                                  shift.name,
                                  shift.start_time,
                                  shift.end_time,
                                )
                              : words.noShift(name)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                {switchRow(words.ownQuiet, quiet !== null, (on) =>
                  edit({
                    ...editor,
                    draft: {
                      ...editor.draft,
                      quiet: on
                        ? {
                            from: "22:00",
                            to: "06:00",
                            time_zone:
                              Intl.DateTimeFormat().resolvedOptions().timeZone,
                          }
                        : null,
                    },
                  }),
                )}
                {quiet ? (
                  <div className="ai-row is-dependent">
                    <div className="ai-row-text">
                      <div className="notif-settings-range">
                        {(["from", "to"] as const).map((field) => (
                          <label key={field} className="hum-field">
                            <span className="hum-label">{words[field]}</span>
                            <TimeField
                              ref={field === "from" ? quietFrom : quietTo}
                              value={quiet[field]}
                              disabled={disabled}
                              aria-invalid={wrongHours[field] || undefined}
                              aria-describedby={
                                wrongHours[field]
                                  ? "notif-quiet-wrong"
                                  : undefined
                              }
                              isNextDay={
                                field === "to" &&
                                !invalidHours &&
                                quiet.to < quiet.from
                              }
                              onChange={(e) =>
                                edit({
                                  ...editor,
                                  draft: {
                                    ...editor.draft,
                                    quiet: {
                                      ...quiet,
                                      [field]: e.currentTarget.value,
                                    },
                                  },
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                      {invalidHours ? (
                        <p
                          id="notif-quiet-wrong"
                          className="hum-field-error"
                          role="alert"
                        >
                          {words.invalidHours}
                        </p>
                      ) : null}
                      <p className="ai-row-detail">
                        {words.timeZone(quiet.time_zone)}
                      </p>
                    </div>
                  </div>
                ) : null}
                {switchRow(words.urgent, editor.draft.any_hour_urgent, (on) =>
                  edit({
                    ...editor,
                    draft: { ...editor.draft, any_hour_urgent: on },
                  }),
                )}
                <p role="status" className="ai-row-detail">
                  {notificationQuietLine(editor.view, timeZone)}
                </p>
              </section>
            ) : null}
          </div>
        </div>
      </div>
      <SettingsFoot
        words={words}
        wide
        dirty={dirty && problem !== "noAccess"}
        saving={saving}
        blocked={online ? undefined : statesCopy.noConnection}
        stale={problem === "changed" ? words.changed : undefined}
        wrong={invalidHours ? words.invalidHours : undefined}
        failed={
          problem === "save"
            ? words.saveFailed
            : problem === "badTimeZone"
              ? words.badTimeZone
              : undefined
        }
        onSave={() => void save()}
        onDiscard={discard}
      >
        {online && problem === "changed" ? (
          <TryAgain onClick={reloadAll} label={words.reload} />
        ) : null}
      </SettingsFoot>
    </main>
  );
}
