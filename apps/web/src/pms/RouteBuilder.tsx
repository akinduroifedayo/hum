import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  PM_DEFAULT_SHARE,
  pmAfterSave,
  type RouteDetail,
  type RouteLocation,
  routePreview,
  siteToday,
} from "@hum/session";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { isRouteDetail } from "../pms-api.ts";
import { type PmFailure, pmFailure } from "../pms-model.ts";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { routeProblemText } from "../routes-copy.ts";
import {
  addRouteAssets,
  checkRouteDraft,
  isMoreField,
  moveRouteStop,
  newRouteDraft,
  type RouteDraft,
  type RouteDraftStop,
  type RouteField,
  type RouteProblem,
  routeDraftOf,
  routeLocations,
  routeMoreIsSet,
  routePreviewProblem,
  routeRefusal,
  routeSaveBody,
  stopAfterRemoval,
} from "../routes-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { Crumbs, type PageProps, useHeading } from "./PmScreens.tsx";
import { useWidth } from "./pm-drafts/use-width.ts";
import { RouteCheckpointEditor } from "./RouteCheckpointEditor.tsx";
import {
  AddAssetsDialog,
  ChangeLocationDialog,
  RemoveStopDialog,
} from "./RouteDialogs.tsx";
import { RouteFields, routeFieldId } from "./RouteFields.tsx";
import { CurrentRoute } from "./RoutePage.tsx";
import { ADD_ASSET_ID, RouteWalk, walkRowId } from "./RouteWalk.tsx";
import { useRouteMeters } from "./useRouteMeters.ts";
import { useStillOpen } from "./useStillOpen.ts";

const focusSoon = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus());

type Asking =
  | { kind: "add" }
  | { kind: "remove"; stop: RouteDraftStop }
  | { kind: "location"; to: string }
  | { kind: "leave"; to: () => void };

/** New and edit are one page: the schedule, then the walk (#522). */
export function RouteBuilder({
  pms,
  siteName,
  timeZone,
  notify,
  onDirty,
  base: opened,
}: PageProps & { base: RouteDetail | null }) {
  const heading = useHeading<HTMLHeadingElement>();
  const stillOpen = useStillOpen();
  const wide = useWidth() === "wide";
  const today = siteToday(new Date(), timeZone);
  /** The route the draft is saved over: the one opened, or the current one after a refused save. */
  const [base, setBase] = useState(opened);
  const [start] = useState(() =>
    opened ? routeDraftOf(opened.pm) : newRouteDraft(today),
  );
  const [draft, setDraft] = useState(start);
  const [selected, setSelected] = useState(start.stops[0]?.asset_id ?? null);
  const [unfolded, setUnfolded] = useState(false);
  const [more, setMore] = useState(() => routeMoreIsSet(start));
  const [touched, setTouched] = useState<ReadonlySet<RouteField>>(new Set());
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<PmFailure | null>(null);
  const [refused, setRefused] = useState<RouteProblem | null>(null);
  const [rebased, setRebased] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);

  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const { lookups } = pms;
  const { stops } = draft;
  const locations = withOwn(
    lookups ? routeLocations(lookups.locations) : [],
    base?.pm.location ?? null,
  );
  const location = locations.find((l) => l.id === draft.location_id) ?? null;
  const siteShare =
    pms.siteShare ??
    (base && base.pm.tolerance_share === null
      ? (base.pm.effective_tolerance_share ?? null)
      : null);
  const at = { today, siteShare: siteShare ?? PM_DEFAULT_SHARE };
  const check = checkRouteDraft(draft, at);
  const problems =
    refused && !check.problems.some((p) => p.field === refused.field)
      ? [...check.problems, refused]
      : check.problems;
  const shownProblems = tried ? problems : [];
  const walkProblem = shownProblems.find((p) => p.field === "checkpoints");
  const stopProblem =
    walkProblem?.index === undefined ? undefined : stops[walkProblem.index];
  const selectedAt = stops.findIndex((stop) => stop.asset_id === selected);
  const stop = stops[selectedAt];
  const meters = useRouteMeters({
    siteId: pms.siteId,
    assetIds: stop ? [stop.asset_id] : [],
    online: pms.online,
    onSignedOut: pms.onSignedOut,
  });
  const preview = routePreview(draft, {
    ...at,
    current: base?.pm,
    open: base?.open ?? null,
    lastDue: base?.outcomes[0]?.due_on ?? null,
  });

  const previewProblem = routePreviewProblem(draft, check.schedule.problems);

  const errorOf = (field: RouteField): string | null => {
    const problem = problems.find((p) => p.field === field);
    if (!problem) return null;
    // The lead limit shows as soon as it is broken; the rest after a try or a visit.
    return tried || touched.has(field) || problem.problem === "lead_not_shorter"
      ? routeProblemText(problem, stops)
      : null;
  };
  const change = (next: Partial<RouteDraft>) => {
    setDraft((was) => ({ ...was, ...next }));
    const field: string | undefined = refused?.field;
    if (
      field &&
      (field in next ||
        (field === "checkpoints" && next.stops) ||
        (field === "tolerance_share" && next.tolerance_percent !== undefined))
    )
      setRefused(null);
  };
  const changeStop = (asset: string, part: Partial<RouteDraftStop>) =>
    change({
      stops: stops.map((s) => (s.asset_id === asset ? { ...s, ...part } : s)),
    });
  const openProblem = (problem: RouteProblem) => {
    if (problem.field !== "checkpoints") {
      if (isMoreField(problem.field)) setMore(true);
      return focusSoon(routeFieldId(problem.field));
    }
    const at = problem.index === undefined ? null : stops[problem.index];
    if (!at) return focusSoon(ADD_ASSET_ID);
    setSelected(at.asset_id);
    focusSoon(walkRowId(at.asset_id));
  };
  /** The save stopped: the summary lists why and takes the focus. */
  const stopAt = (found: readonly RouteProblem[]) => {
    if (found.some((p) => isMoreField(p.field))) setMore(true);
    requestAnimationFrame(() => summary.current?.focus());
  };

  async function save(event: FormEvent) {
    // A dialog's own form inside the builder bubbles its submit here.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (busy || !pms.online) return;
    setTried(true);
    if (check.problems.length > 0) return stopAt(check.problems);
    setBusy(true);
    setFailure(null);
    setRefused(null);
    const result = await pms.api.saveRoute(
      pms.siteId,
      base?.pm.id ?? null,
      routeSaveBody(draft, {
        editTolerance: pms.may.editTolerance,
        current: base?.pm,
      }),
    );
    setBusy(false);
    if (result.ok) {
      const saved = result.value;
      pms.list.reload();
      if (base) pms.detail.put(saved);
      // "Route saved" names no route, so it would speak for the one open now.
      if (!base)
        notify(t("web.pms.created", { code: saved.pm.code ?? saved.pm.title }));
      if (!stillOpen()) return;
      if (base) notify(t("web.routes.saved"));
      onDirty(false);
      const outcome = pmAfterSave(saved, { apply: pms.may.apply });
      pms.setAfterSave(
        outcome.kind === "none" ? null : { pmId: saved.pm.id, outcome },
      );
      pms.openPm(saved.pm.id);
      return;
    }
    const why = pmFailure(result.error);
    if (why === "signed_out") return pms.onSignedOut();
    if (!stillOpen()) return;
    const problem = routeRefusal(result.error);
    if (problem) {
      setRefused(problem);
      return stopAt([problem]);
    }
    setFailure(why);
  }

  async function openCurrent() {
    if (!base || busy) return;
    setBusy(true);
    const result = await pms.api.detail(pms.siteId, base.pm.id);
    setBusy(false);
    if (result.ok && !stillOpen()) return;
    if (result.ok && isRouteDetail(result.value)) {
      setBase(result.value);
      pms.detail.put(result.value);
      setFailure(null);
      setRebased(true);
      return;
    }
    const why = result.ok ? "failed" : pmFailure(result.error);
    if (why === "signed_out") pms.onSignedOut();
    else setFailure(why);
  }

  const leave = (to: () => void) =>
    dirty ? setAsking({ kind: "leave", to }) : to();
  const pickLocation = (to: string) => {
    if (to === draft.location_id) return;
    if (stops.length > 0) setAsking({ kind: "location", to });
    else change({ location_id: to });
  };
  const addAssets = (assets: AssetRow[]) => {
    const first = assets[0];
    setAsking(null);
    if (!first) return;
    change({ stops: addRouteAssets(stops, assets) });
    setUnfolded(true);
    setSelected(first.id);
    focusSoon(walkRowId(first.id));
  };
  const removeStop = (gone: RouteDraftStop) => {
    const next = stopAfterRemoval(stops, stops.indexOf(gone));
    setAsking(null);
    change({ stops: stops.filter((s) => s !== gone) });
    setSelected(next);
    focusSoon(next ? walkRowId(next) : ADD_ASSET_ID);
  };
  const title = opened ? opened.pm.title : t("web.routes.newRoute");

  const editor = stop ? (
    <RouteCheckpointEditor
      key={stop.asset_id}
      pms={pms}
      siteName={siteName}
      timeZone={timeZone}
      stop={stop}
      number={selectedAt + 1}
      total={stops.length}
      inPlace={!wide}
      meters={meters.byAsset.get(stop.asset_id)}
      onRetryMeters={() => void meters.reload(stop.asset_id)}
      problem={stopProblem === stop ? (walkProblem ?? null) : null}
      notify={notify}
      onChange={(part) => changeStop(stop.asset_id, part)}
      onRemove={() =>
        stop.checklist.length + stop.readings.length > 0
          ? setAsking({ kind: "remove", stop })
          : removeStop(stop)
      }
    />
  ) : null;

  return (
    <section className="shell-sheet pm-sheet route-builder">
      <Crumbs pms={pms} current={title} onList={() => leave(pms.openList)} />
      <form className="pm-body" noValidate onSubmit={(e) => void save(e)}>
        <header className="route-builder-head">
          <div>
            <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
              {title}
            </h1>
            <p className="route-line">{t("web.routes.builderLine")}</p>
          </div>
          <div className="route-actions">
            {!pms.online || failure === "offline" ? (
              <p className="route-offline" role="status">
                <Icon id="wifi-off" size={16} />
                {`${t("web.routes.offlineTitle")} · ${t("web.routes.offlineSave")}`}
              </p>
            ) : null}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => leave(pms.closeSetup)}
            >
              {t("web.pms.cancel")}
            </button>
            {pms.may.build ? (
              <button
                type="submit"
                className="hum-btn hum-btn--primary"
                aria-busy={busy || undefined}
                disabled={busy || !pms.online || failure === "access"}
              >
                {busy ? t("web.routes.saving") : t("web.routes.saveRoute")}
              </button>
            ) : null}
          </div>
        </header>
        <BuilderNote
          failure={failure}
          rebased={rebased ? (base?.version?.number ?? null) : null}
          busy={busy || !pms.online}
          onOpenCurrent={() => void openCurrent()}
        />
        {shownProblems.length > 0 ? (
          <div
            ref={summary}
            className="pm-form-note is-alert route-fixes"
            role="alert"
            tabIndex={-1}
          >
            <Icon id="alert" size={16} />
            <div>
              <p className="pm-form-note-title">
                {t("web.routes.fixTitle", { count: shownProblems.length })}
              </p>
              <ul>
                {shownProblems.map((problem) => (
                  <li key={problem.field}>
                    <button
                      type="button"
                      className="audit-link"
                      onClick={() => openProblem(problem)}
                    >
                      {routeProblemText(problem, stops)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
        <RouteFields
          draft={draft}
          set={(key, value) => change({ [key]: value })}
          touch={(field) =>
            setTouched((was) =>
              was.has(field) ? was : new Set(was).add(field),
            )
          }
          errorOf={errorOf}
          disabled={busy || !pms.may.build}
          locations={locations}
          onLocation={pickLocation}
          pms={pms}
          preview={preview}
          previewProblem={previewProblem}
          more={{ open: more, onToggle: () => setMore(!more) }}
          ownShare={base?.pm.tolerance_share ?? null}
          siteShare={siteShare}
        />
        <div className="route-builder-columns">
          <RouteWalk
            stops={stops}
            selected={selected}
            wide={wide}
            location={location}
            errorAt={
              walkProblem && stopProblem
                ? {
                    asset: stopProblem.asset_id,
                    text: routeProblemText(walkProblem, stops),
                  }
                : null
            }
            error={
              walkProblem && !stopProblem
                ? routeProblemText(walkProblem, stops)
                : null
            }
            disabled={busy || !pms.may.build}
            unfolded={unfolded}
            onUnfold={() => setUnfolded(true)}
            onSelect={setSelected}
            onMove={(from, to) =>
              change({ stops: moveRouteStop(stops, from, to) })
            }
            onAdd={() => setAsking({ kind: "add" })}
          >
            {editor}
          </RouteWalk>
          {wide ? editor : null}
        </div>
        {rebased && base ? (
          <CurrentRoute
            detail={base}
            today={today}
            timeZone={timeZone}
            pms={pms}
          />
        ) : null}
      </form>
      {asking?.kind === "add" && location ? (
        <AddAssetsDialog
          location={location}
          stops={stops}
          lookups={lookups}
          onRetry={pms.reloadLookups}
          onClose={() => setAsking(null)}
          onAdd={addAssets}
        />
      ) : null}
      {asking?.kind === "remove" ? (
        <RemoveStopDialog
          stop={asking.stop}
          onKeep={() => setAsking(null)}
          onRemove={() => removeStop(asking.stop)}
        />
      ) : null}
      {asking?.kind === "location" ? (
        <ChangeLocationDialog
          from={location}
          count={stops.length}
          onKeep={() => setAsking(null)}
          onChange={() => {
            change({ location_id: asking.to, stops: [] });
            setSelected(null);
            setAsking(null);
          }}
        />
      ) : null}
      {asking?.kind === "leave" ? (
        <LeaveDialog
          intro={t("web.routes.leaveIntro")}
          onStay={() => setAsking(null)}
          onLeave={() => {
            setAsking(null);
            onDirty(false);
            asking.to();
          }}
        />
      ) : null}
    </section>
  );
}

/** The route's own location stays a choice while the site's are still loading. */
function withOwn(
  locations: RouteLocation[],
  own: RouteLocation | null,
): RouteLocation[] {
  return !own || locations.some((l) => l.id === own.id)
    ? locations
    : [own, ...locations];
}

function BuilderNote({
  failure,
  rebased,
  busy,
  onOpenCurrent,
}: {
  failure: PmFailure | null;
  /** The current route's version, once a refused save has read it. */
  rebased: number | null;
  busy: boolean;
  onOpenCurrent: () => void;
}) {
  if (failure === null || failure === "offline")
    return rebased === null ? null : (
      <div className="pm-form-note" role="status">
        <Icon id="info" size={16} />
        <p>{t("web.routes.currentShown", { number: rebased })}</p>
      </div>
    );
  const [title, body] =
    failure === "changed"
      ? [t("web.routes.changedTitle"), t("web.routes.changedBody")]
      : failure === "access"
        ? [t("web.pms.accessTitle"), t("web.pms.accessBody")]
        : failure === "asset_retired"
          ? [t("web.routes.saveFailed"), t("web.routes.ended")]
          : [t("web.routes.saveFailed"), t("web.pms.saveFailedBody")];
  return (
    <div className="pm-form-note is-alert" role="alert">
      <Icon id={failure === "access" ? "lock" : "alert"} size={16} />
      <div>
        <p className="pm-form-note-title">{title}</p>
        <p>{body}</p>
      </div>
      {failure === "changed" ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onOpenCurrent}
        >
          {t("web.routes.openCurrent")}
        </button>
      ) : null}
    </div>
  );
}
