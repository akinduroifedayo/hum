import { t } from "@hum/i18n/web";
import {
  type HomeAudience,
  type HomeDefault,
  MAX_SAVED_VIEW_NAME,
  type SiteCrew,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { createHomeDefaultsApi } from "../home-defaults-api.ts";
import { inOrder, SelectField, TextField } from "../reports/builder/fields.tsx";
import { OverPanel } from "../reports/builder/ReportInspector.tsx";
import { commitTyping } from "../reports/builder/report-leave.ts";
import {
  audienceKey,
  audienceOptions,
  audienceText,
} from "../reports/library/report-library-model.ts";
import { createScheduleApi } from "../schedule-api.ts";
import {
  createDefaultAuthor,
  type DefaultAuthor,
  type DefaultAuthorState,
  type DefaultDraft,
  type DefaultSource,
  draftWidgets,
  homeAudienceOf,
  isStuck,
  MAX_DEFAULT_SUMMARY,
  reportAudienceOf,
  tiedDefaults,
} from "./home-default-author.ts";
import { useController, useStore } from "./useHome.ts";

type Crews = readonly SiteCrew[] | null;

const whoText = (audience: HomeAudience, crews: Crews): string =>
  audience.level === "team" && !crews
    ? t("web.home.publish.crew")
    : audienceText(
        reportAudienceOf(audience),
        audience.level === "team"
          ? crews?.find(({ id }) => id === audience.crew_id)?.name
          : null,
      );

function Tie({
  defaults,
  audience,
  id,
}: {
  defaults: readonly HomeDefault[];
  audience: HomeAudience;
  id: string;
}) {
  const tied = tiedDefaults(defaults, audience, id);
  if (tied.length === 0) return null;
  return (
    <p className="hum-field-help">
      {t("web.home.publish.tied", {
        names: tied.map(({ name }) => name).join(", "),
      })}
    </p>
  );
}

function DraftFields({
  draft,
  author,
  now,
  source,
  crews,
}: {
  draft: DefaultDraft;
  author: DefaultAuthor;
  now: DefaultAuthorState;
  source: DefaultSource | null;
  crews: Crews;
}) {
  const { busy, problem } = now;
  const { audience, kept, replace } = draft;
  const fixed = draft.revision > 0;
  const fromLayout = !kept || replace;
  const widgets = draftWidgets(draft, source?.widgets ?? []);
  const options = audienceOptions(crews ?? []);
  const errorFor = (field: "name" | "summary" | "audience") =>
    problem === field ? t(`web.home.publish.problem.${field}`) : null;
  return (
    <>
      <TextField
        label={t("web.home.layouts.name")}
        value={draft.name}
        maxLength={MAX_SAVED_VIEW_NAME}
        disabled={busy}
        error={errorFor("name")}
        onCommit={(name) => author.edit({ name })}
      />
      <TextField
        label={t("web.home.publish.summary")}
        value={draft.summary}
        maxLength={MAX_DEFAULT_SUMMARY}
        rows={2}
        disabled={busy}
        help={t("web.home.publish.summaryHelp")}
        error={errorFor("summary")}
        onCommit={(summary) => author.edit({ summary })}
      />
      {fixed && audience ? (
        <div className="hum-field">
          <span className="hum-label">{t("web.home.publish.audience")}</span>
          <span>{whoText(audience, crews)}</span>
          <p className="hum-field-help">{t("web.home.publish.audienceKept")}</p>
        </div>
      ) : (
        <SelectField
          label={t("web.home.publish.audience")}
          value={audience ? audienceKey(reportAudienceOf(audience)) : ""}
          choices={[
            { value: "", label: t("web.report-library.share.chooseGroup") },
            ...options.map(({ key, label }) => ({ value: key, label })),
          ]}
          disabled={busy}
          help={crews ? undefined : t("web.home.publish.noCrews")}
          error={errorFor("audience")}
          onChange={(key) => {
            const picked = options.find((option) => option.key === key);
            author.edit({
              audience: picked ? homeAudienceOf(picked.audience) : null,
            });
          }}
        />
      )}
      {audience ? (
        <Tie defaults={now.defaults ?? []} audience={audience} id={draft.id} />
      ) : null}
      {kept ? (
        <Checkbox
          isSelected={replace}
          isDisabled={busy || !source}
          onChange={(next) => author.edit({ replace: next })}
        >
          {t("web.home.publish.replace")}
        </Checkbox>
      ) : null}
      <div className="hum-field">
        <span className="hum-label">
          {t("web.home.publish.widgets", { count: widgets.length })}
        </span>
        <ul className="home-defaults">
          {inOrder(widgets).map(({ item, key }) => (
            <li key={key}>{item.name}</li>
          ))}
        </ul>
        {fromLayout && source && source.left > 0 ? (
          <p className="hum-field-help">
            {t("web.home.publish.left", { count: source.left })}
          </p>
        ) : null}
        {fromLayout && source && source.unread > 0 ? (
          <p className="hum-field-help">{t("web.home.publish.unread")}</p>
        ) : null}
      </div>
      <p className="hum-field-help">
        {t("web.report-library.share.records")} {t("web.home.publish.told")}
      </p>
    </>
  );
}

/** The panel over a session its caller holds. */
export function HomeDefaultsEditor({
  author,
  now,
  source,
  crews,
  online,
  onChanged,
  onClose,
}: {
  author: DefaultAuthor;
  now: DefaultAuthorState;
  /** The layout on show; null while none of the person's own is. */
  source: DefaultSource | null;
  /** Null until the site's crews are read. */
  crews: Crews;
  online: boolean;
  /** After a layout was published, or with the id of one withdrawn. */
  onChanged: (withdrawn: string | null) => void;
  onClose: () => void;
}) {
  const { defaults, draft, busy, problem, closed } = now;
  const [asked, setAsked] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const leaveButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const withdrawing = defaults?.some(({ id }) => id === asked) ? asked : null;
  const place = draft?.id ?? withdrawing;
  const wasAt = useRef(place);
  useEffect(() => {
    if (wasAt.current === place) return;
    wasAt.current = place;
    (keepButton.current ?? leaveButton.current)?.focus();
  }, [place]);

  const leave = () => {
    if (busy && place) return;
    if (draft) author.leave();
    else if (withdrawing) setAsked(null);
    else onClose();
  };
  const publish = async () => {
    commitTyping();
    const published = await author.publish(source?.widgets ?? []);
    if (!published) {
      const { problem: why } = author.current();
      if (why === "landed") onChanged(null);
      if (why === "gone" && draft) onChanged(draft.id);
      return;
    }
    setSaid(t("web.home.publish.done", { name: published.name }));
    onChanged(null);
  };
  const withdraw = async (gone: HomeDefault) => {
    const done = await author.withdraw(gone);
    setAsked(null);
    if (!done) return;
    setSaid(t("web.home.publish.withdrawn", { name: gone.name }));
    onChanged(gone.id);
  };

  const fromLayout = !draft?.kept || draft.replace;
  const publishable =
    !fromLayout ||
    (source !== null && source.widgets.length > 0 && source.unread === 0);
  const inField =
    problem === "name" || problem === "summary" || problem === "audience";
  return (
    <OverPanel
      title={
        !draft
          ? t("web.home.publish.open")
          : draft.kept
            ? t("web.home.publish.edit")
            : t("web.home.publish.new")
      }
      onCancel={leave}
    >
      <div className="rb-inspector-fields">
        <p className="sr-only" role="status">
          {said}
        </p>
        {closed ? (
          <p className="rb-notice is-problem" role="alert">
            {t("web.home.publish.closed")}
          </p>
        ) : null}
        {problem && !inField ? (
          <div className="rb-notice is-problem" role="alert">
            <p>{t(`web.home.publish.problem.${problem}`)}</p>
            {problem === "load" ? (
              <button
                type="button"
                className="rb-text-btn"
                disabled={!online}
                onClick={() => void author.load()}
              >
                {t("web.report-builder.tryAgain")}
              </button>
            ) : null}
          </div>
        ) : null}
        {draft ? (
          <DraftFields
            key={draft.id}
            draft={draft}
            author={author}
            now={now}
            source={source}
            crews={crews}
          />
        ) : closed ? null : (
          <>
            <p className="hum-field-help">{t("web.home.publish.order")}</p>
            {!defaults ? (
              busy ? (
                <p role="status">{t("web.home.publish.loading")}</p>
              ) : null
            ) : defaults.length === 0 ? (
              <p className="rb-note">{t("web.home.publish.none")}</p>
            ) : (
              <ul className="home-defaults home-rows">
                {defaults.map((each) => (
                  <li key={each.id} className="home-choice">
                    <div>
                      <strong>{each.name}</strong>
                      <p className="home-sub">
                        {whoText(each.audience, crews)}
                      </p>
                      <p className="home-sub">{each.summary}</p>
                      <Tie
                        defaults={defaults}
                        audience={each.audience}
                        id={each.id}
                      />
                    </div>
                    {withdrawing === each.id ? (
                      <div className="rb-notice">
                        <p>
                          {t("web.home.publish.withdrawAsk", {
                            name: each.name,
                          })}
                        </p>
                        <button
                          ref={keepButton}
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          disabled={busy}
                          onClick={() => setAsked(null)}
                        >
                          {t("web.home.layouts.keep")}
                        </button>
                        <button
                          type="button"
                          className="hum-btn is-destructive"
                          disabled={!online || busy}
                          onClick={() => void withdraw(each)}
                        >
                          {t("web.home.publish.withdraw")}
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          aria-label={t("web.home.publish.changeName", {
                            name: each.name,
                          })}
                          disabled={!online || busy}
                          onClick={() => author.open(each)}
                        >
                          {t("web.home.publish.change")}
                        </button>
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          aria-label={t("web.home.publish.withdrawName", {
                            name: each.name,
                          })}
                          disabled={!online || busy}
                          onClick={() => setAsked(each.id)}
                        >
                          {t("web.home.publish.withdraw")}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!source ? (
              <p className="hum-field-help">{t("web.home.publish.openOwn")}</p>
            ) : source.unread > 0 ? (
              <p className="hum-field-help">{t("web.home.publish.unread")}</p>
            ) : source.widgets.length === 0 ? (
              <p className="hum-field-help">{t("web.home.publish.empty")}</p>
            ) : null}
          </>
        )}
      </div>
      <footer className="rb-inspector-foot">
        <button
          ref={leaveButton}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy && place !== null}
          onClick={leave}
        >
          {draft ? t("web.home.publish.back") : t("web.home.publish.close")}
        </button>
        {draft ? (
          <button
            type="button"
            className="hum-btn"
            disabled={!online || busy || !publishable || isStuck(problem)}
            aria-busy={busy || undefined}
            onClick={() => void publish()}
          >
            {busy
              ? t("web.home.publish.publishing")
              : t("web.home.publish.publish")}
          </button>
        ) : closed ? null : (
          <button
            type="button"
            className="hum-btn"
            disabled={!online || busy || !defaults || !publishable}
            onClick={() => author.open(undefined, source?.name)}
          >
            {t("web.home.publish.new")}
          </button>
        )}
      </footer>
    </OverPanel>
  );
}

/** Publishes and withdraws the site's Home layouts, for its Admins. */
export function HomeDefaultsPanel({
  siteId,
  source,
  online,
  onChanged,
  onClose,
}: {
  siteId: string;
  source: DefaultSource | null;
  online: boolean;
  onChanged: (withdrawn: string | null) => void;
  onClose: () => void;
}) {
  const author = useController(() => {
    const made = createDefaultAuthor({
      site: siteId,
      api: createHomeDefaultsApi(),
    });
    void made.load();
    return made;
  });
  const now = useStore(author, () => author?.current() ?? null);
  const [crews, setCrews] = useState<Crews>(null);
  useEffect(() => {
    let live = true;
    void createScheduleApi()
      .setup(siteId)
      .then((res) => {
        if (live && res.ok) setCrews(res.value.crews);
      });
    return () => {
      live = false;
    };
  }, [siteId]);
  return author && now ? (
    <HomeDefaultsEditor
      author={author}
      now={now}
      source={source}
      crews={crews}
      online={online}
      onChanged={onChanged}
      onClose={onClose}
    />
  ) : null;
}
