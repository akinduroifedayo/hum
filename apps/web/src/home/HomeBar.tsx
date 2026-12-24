import { t } from "@hum/i18n/web";
import {
  type Backlog,
  backlogAssetText,
  backlogPriorityText,
  type HomeDefault,
  type HomeDefaultCard,
  type HomeFilterChanges,
  type HomeFilters,
  type HomeShortcut,
  type HomeShortcutId,
  MAX_SAVED_VIEW_NAME,
  openHomeLayout,
} from "@hum/session";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Select } from "@/select.tsx";
import { createHomeDefaultsApi } from "../home-defaults-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import {
  HomeCard,
  type HomeContext,
  Quiet,
  WidgetFailed,
} from "./HomeParts.tsx";
import { DefaultBoard } from "./HomePins.tsx";
import type { HomeLayouts, HomeShown } from "./useHome.ts";

const layoutOption = (shown: HomeShown): string => {
  if (shown.kind === "default") return `default:${shown.id}`;
  return shown.kind === "own" ? `own:${shown.view.layout_id ?? ""}` : "";
};

const refusalText = (code: string): string =>
  code === "home_layout_name_taken"
    ? t("web.home.layouts.taken")
    : code === "home_layout_name_changed"
      ? t("web.home.layouts.changed")
      : t("web.home.layouts.failed");

/** Switches layouts, and names, removes or prefers one. */
export function LayoutMenu({
  layouts,
  online,
  onSay,
  onPublish,
}: {
  layouts: HomeLayouts;
  online: boolean;
  onSay: (words: string) => void;
  /** Opens the site's published layouts. Left out for anyone but an Admin. */
  onPublish?: (() => void) | undefined;
}) {
  const { opened, shown } = layouts;
  const [naming, setNaming] = useState<"new" | "rename" | null>(null);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!opened || !shown) return null;
  const { start, names } = opened;
  const layoutId = shown.kind === "own" ? shown.view.layout_id : null;
  const own = names.layouts.find(({ id }) => id === layoutId) ?? null;
  const first =
    shown.kind === "default"
      ? start.start.kind === "default" && start.start.default.id === shown.id
      : shown.kind === "own" &&
        names.starting === layoutId &&
        (start.start.kind === "own" || start.start.kind === "role");
  const current =
    shown.kind === "default"
      ? start.defaults.find(({ id }) => id === shown.id)?.name
      : own?.name;

  const run = async (work: () => Promise<string | null>, done: string) => {
    setBusy(true);
    const refused = await work();
    setBusy(false);
    setProblem(refused);
    if (refused !== null) return;
    setNaming(null);
    setRemoving(false);
    onSay(done);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wanted = name.trim();
    if (!wanted) return;
    void run(
      async () => {
        const refused = await layouts.nameLayout(
          wanted,
          naming === "rename" && own ? own : undefined,
        );
        return refused && refusalText(refused);
      },
      t("web.home.layouts.saved", { name: wanted }),
    );
  };
  const failed = () => t("web.home.layouts.failed");

  return (
    <details className="home-layouts">
      <summary>
        {current ?? t("web.home.layouts.own")}
        <Icon id="chevron-down" size={14} />
      </summary>
      <div className="home-layouts-panel">
        <label className="home-field">
          <span className="hum-label">{t("web.home.layouts.show")}</span>
          <Select
            className="hum-input"
            value={layoutOption(shown)}
            onChange={(event) => {
              const [kind, id = ""] = event.target.value.split(":");
              setNaming(null);
              setRemoving(false);
              setProblem(null);
              layouts.show(
                kind === "default"
                  ? { kind: "default", id }
                  : { kind: "own", view: openHomeLayout(id || null) },
              );
            }}
          >
            {shown.kind === "choose" ? (
              <option value="">{t("web.home.layouts.choose")}</option>
            ) : null}
            <option value="own:">{t("web.home.layouts.own")}</option>
            {names.layouts.map((each) => (
              <option key={each.id} value={`own:${each.id}`}>
                {each.name}
              </option>
            ))}
            {start.defaults.map((each) => (
              <option key={each.id} value={`default:${each.id}`}>
                {t("web.home.layouts.published", { name: each.name })}
              </option>
            ))}
          </Select>
        </label>
        {naming ? (
          <form className="home-actions" onSubmit={submit}>
            <label className="home-field">
              <span className="hum-label">{t("web.home.layouts.name")}</span>
              <input
                // biome-ignore lint/a11y/noAutofocus: the person just asked to type a name.
                autoFocus
                className="hum-input"
                value={name}
                maxLength={MAX_SAVED_VIEW_NAME}
                required
                readOnly={busy}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <button
              type="submit"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy || !name.trim()}
              aria-busy={busy || undefined}
            >
              {t("web.home.layouts.save")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                setNaming(null);
                setProblem(null);
              }}
            >
              {t("web.home.layouts.cancel")}
            </button>
          </form>
        ) : removing && own ? (
          <div className="home-actions">
            <p>{t("web.home.layouts.removeAsk", { name: own.name })}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy}
              onClick={() =>
                void run(
                  async () =>
                    (await layouts.removeLayout(own.id)) ? null : failed(),
                  t("web.home.layouts.removed", { name: own.name }),
                )
              }
            >
              {t("web.home.layouts.remove")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setRemoving(false)}
            >
              {t("web.home.layouts.keep")}
            </button>
          </div>
        ) : (
          <div className="home-actions">
            {first ? (
              <p className="home-sub">{t("web.home.layouts.first")}</p>
            ) : shown.kind === "choose" ? null : (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy}
                onClick={() =>
                  void run(
                    async () => ((await layouts.openFirst()) ? null : failed()),
                    t("web.home.layouts.first"),
                  )
                }
              >
                {t("web.home.layouts.openFirst")}
              </button>
            )}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy}
              onClick={() => {
                setName("");
                setNaming("new");
              }}
            >
              {t("web.home.layouts.new")}
            </button>
            {own ? (
              <>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!online || busy}
                  onClick={() => {
                    setName(own.name);
                    setNaming("rename");
                  }}
                >
                  {t("web.home.layouts.rename")}
                </button>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!online || busy}
                  onClick={() => setRemoving(true)}
                >
                  {t("web.home.layouts.remove")}
                </button>
              </>
            ) : null}
            {onPublish ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy}
                onClick={onPublish}
              >
                {t("web.home.publish.open")}
              </button>
            ) : null}
          </div>
        )}
        {problem ? (
          <p className="home-problem" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </details>
  );
}

/** A published layout, read with this person's access each time it opens. */
export function PublishedHome({
  id,
  backlog,
  context,
}: {
  id: string;
  backlog: Backlog | null;
  context: HomeContext;
}) {
  const [layout, setLayout] = useState<HomeDefault | "loading" | "failed">(
    "loading",
  );
  const { siteId } = context;
  const read = useCallback(() => {
    setLayout("loading");
    void createHomeDefaultsApi()
      .preview(siteId, id)
      .then((res) => setLayout(res.ok ? res.value : "failed"));
  }, [siteId, id]);
  useEffect(read, [read]);
  if (layout === "loading")
    return <SkeletonLines label={t("web.home.layouts.loading")} />;
  if (layout === "failed")
    return <WidgetFailed online={context.online} busy={false} onRetry={read} />;
  return (
    <DefaultBoard
      key={layout.revision}
      widgets={layout.widgets}
      backlog={backlog}
      context={context}
    />
  );
}

/** Shown only when several published layouts fit this person equally well. */
export function ChooseHome({
  options,
  layouts,
  backlog,
  context,
}: {
  options: readonly HomeDefaultCard[];
  layouts: HomeLayouts;
  backlog: Backlog | null;
  context: HomeContext;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <div className="home-grid">
      <HomeCard title={t("web.home.choose.title")} span="full">
        <ul className="home-rows">
          {options.map((card) => (
            <li key={card.id} className="home-choice">
              <div>
                <strong>{card.name}</strong>
                <p className="home-sub">{card.summary}</p>
              </div>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-expanded={preview === card.id}
                aria-label={t("web.home.choose.previewName", {
                  name: card.name,
                })}
                onClick={() => setPreview(preview === card.id ? null : card.id)}
              >
                {t("web.home.choose.preview")}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-label={t("web.home.choose.useName", { name: card.name })}
                disabled={!context.online}
                onClick={() =>
                  void layouts.pickDefault(card).then((ok) => setFailed(!ok))
                }
              >
                {t("web.home.choose.use")}
              </button>
            </li>
          ))}
        </ul>
        {failed ? (
          <p className="home-problem" role="alert">
            {t("web.home.layouts.failed")}
          </p>
        ) : null}
        {preview ? (
          <div inert>
            <PublishedHome
              key={preview}
              id={preview}
              backlog={backlog}
              context={context}
            />
          </div>
        ) : null}
      </HomeCard>
    </div>
  );
}

const shortcutText = (id: HomeShortcutId): string =>
  ({
    new_work_order: t("web.home.shortcut.new_work_order"),
    assign_work: t("web.home.shortcut.assign_work"),
    report_problem: t("web.home.shortcut.report_problem"),
    flag_equipment: t("web.home.shortcut.flag_equipment"),
    request_triage: t("web.home.shortcut.request_triage"),
    work_order_review: t("web.home.shortcut.work_order_review"),
    conflict_review: t("web.home.shortcut.conflict_review"),
    purchase_approvals: t("web.home.shortcut.purchase_approvals"),
    people: t("web.home.shortcut.people"),
    site_settings: t("web.home.shortcut.site_settings"),
    inbox: t("web.home.shortcut.inbox"),
    my_requests: t("web.home.shortcut.my_requests"),
  })[id];

export function Shortcuts({
  list,
  onOpen,
}: {
  list: readonly HomeShortcut[];
  onOpen: (id: HomeShortcutId) => void;
}) {
  if (list.length === 0) return null;
  return (
    <nav className="home-shortcuts" aria-label={t("web.home.shortcuts")}>
      {list.map(({ id, unread }) => (
        <button
          key={id}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onOpen(id)}
        >
          {shortcutText(id)}
          {unread ? (
            <span className="home-count">
              {unread.more
                ? t("web.home.unreadMore", { count: unread.count })
                : t("web.home.unread", { count: unread.count })}
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}

interface Option {
  id: string;
  name: string;
}

const distinct = (options: readonly Option[]): Option[] =>
  [...new Map(options.map((each) => [each.id, each])).values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

/** What Home's opted-in widgets are narrowed by. The choices are the ones open work has. */
export function HomeFilterBar({
  filters,
  failed,
  backlog,
  online,
  onChange,
}: {
  filters: HomeFilters;
  failed: boolean;
  backlog: Backlog | null;
  online: boolean;
  onChange: (changes: HomeFilterChanges) => void;
}) {
  const orders = backlog?.orders ?? [];
  const fields = [
    {
      field: "priority" as const,
      label: t("web.home.filters.priority"),
      options: ([1, 2, 3, 4] as const).map((priority) => ({
        id: String(priority),
        name: backlogPriorityText(priority),
      })),
    },
    {
      field: "asset" as const,
      label: t("web.home.filters.asset"),
      options: distinct(
        orders.flatMap(({ asset }) =>
          asset ? [{ id: asset.id, name: backlogAssetText(asset) }] : [],
        ),
      ),
    },
    {
      field: "location" as const,
      label: t("web.home.filters.location"),
      options: distinct(orders.flatMap(({ locations }) => locations)),
    },
    {
      field: "assignee" as const,
      label: t("web.home.filters.assignee"),
      options: distinct(orders.flatMap(({ assigned }) => assigned)),
    },
  ];
  const used = Object.keys(filters).length;
  return (
    <details className="home-filters">
      <summary>
        <Icon id="filter" size={14} />
        {used > 0
          ? t("web.home.filters.used", { count: used })
          : t("web.home.filters.title")}
      </summary>
      <div className="home-actions">
        {fields.map(({ field, label, options }) => {
          const value = filters[field] ?? "";
          const known = options.some(({ id }) => id === value);
          return (
            <label key={field} className="home-field">
              <span className="hum-label">{label}</span>
              <Select
                className="hum-input"
                value={value}
                disabled={!online}
                onChange={(event) =>
                  onChange({ [field]: event.target.value || null })
                }
              >
                <option value="">{t("web.home.filters.any")}</option>
                {value && !known ? (
                  <option value={value}>
                    {t("web.home.filters.unlisted")}
                  </option>
                ) : null}
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </Select>
            </label>
          );
        })}
        {used > 0 ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            onClick={() =>
              onChange(
                Object.fromEntries(
                  Object.keys(filters).map((field) => [field, null]),
                ),
              )
            }
          >
            {t("web.home.filters.clear")}
          </button>
        ) : null}
      </div>
      <p className="home-sub">{t("web.home.filters.hint")}</p>
      {failed ? (
        <p className="home-problem" role="alert">
          {t("web.home.filters.failed")}
        </p>
      ) : null}
    </details>
  );
}

export function NoHome() {
  return <Quiet>{t("web.home.nothing")}</Quiet>;
}
