import {
  LABEL_PATH_PREFIX,
  type LabelRecord,
  type LabelRef,
  type LabelScanOutcome,
  labelKey,
  labelRecordsUnder,
  mayHere,
  type Session,
  type Units,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AssetsApi } from "../assets-api.ts";
import type { LabelsApi } from "../labels-api.ts";
import { labelsCopy as words } from "../labels-copy.ts";
import { webLabelOutcome } from "../labels-model.ts";
import type { Assets } from "../locations/useAssets.ts";
import type { Locations } from "../locations/useLocations.ts";
import type { LocationsApi } from "../locations-api.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";
import { CodeDialog } from "./CodeDialog.tsx";
import type { LabelSelection } from "./LabelChoice.tsx";
import { PrintLabels } from "./PrintLabels.tsx";

export interface ShellLabels {
  api: LabelsApi;
  units: Units;
}

type Outcome = Exclude<
  LabelScanOutcome,
  { outcome: "open" } | { outcome: "not_hum" }
>;

function OutcomeDialog({
  outcome,
  siteName,
  onSwitch,
  onClose,
}: {
  outcome: Outcome;
  siteName: (id: string) => string;
  onSwitch: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModalDialog(ref);
  const [title, body] =
    outcome.outcome === "switch"
      ? [words.scan.otherSite(siteName(outcome.site_id)), outcome.record.name]
      : outcome.outcome === "no_access"
        ? [words.scan.noAccess, words.scan.noAccessBody]
        : outcome.outcome === "unknown"
          ? [words.scan.unknown, words.scan.unknownBody]
          : [words.scan.offline, null];
  return (
    <dialog
      ref={ref}
      className="lbl-code"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId} className="hum-type-title-section">
        {title}
      </h2>
      {body ? <p className="lbl-muted">{body}</p> : null}
      <div className="lbl-code-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onClose}
        >
          {words.close}
        </button>
        {outcome.outcome === "switch" ? (
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            onClick={onSwitch}
          >
            {words.scan.switchOpen(siteName(outcome.site_id))}
          </button>
        ) : null}
      </div>
    </dialog>
  );
}

export function useLabels({
  labels,
  session,
  siteId,
  online,
  locations,
  assets,
  locationsApi,
  assetsApi,
  notify,
  onSignedOut,
  onSwitchSite,
  onOpenPart,
}: {
  labels: ShellLabels | undefined;
  session: Session;
  siteId: string;
  online: boolean;
  locations: Locations;
  assets: Assets;
  locationsApi: LocationsApi;
  assetsApi: AssetsApi;
  notify: (text: string, done?: boolean) => void;
  onSignedOut: () => void;
  onSwitchSite: (siteId: string) => void;
  onOpenPart?: (partId: string) => void;
}): {
  print?: (initial: readonly LabelRecord[], mode?: "single" | "batch") => void;
  selection?: LabelSelection;
  editCode?: (record: LabelRecord & { code: string }) => void;
  layer: ReactNode;
} {
  const [printing, setPrinting] = useState<{
    initial: readonly LabelRecord[];
    mode: "single" | "batch";
  } | null>(null);
  const [checked, setChecked] = useState<{
    siteId: string;
    records: ReadonlySet<string>;
  }>(() => ({ siteId, records: new Set() }));
  const [coding, setCoding] = useState<(LabelRecord & { code: string }) | null>(
    null,
  );
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pendingOpen, setPendingOpen] = useState<
    (LabelRef & { site_id: string; code: string | null }) | null
  >(null);
  const records = useMemo(
    () => labelRecordsUnder(assets.tree, null),
    [assets.tree],
  );
  const load = locations.state.load;

  // `/q/<token>` opened in the browser: look it up once, signed in.
  const [token] = useState(() =>
    window.location.pathname.startsWith(LABEL_PATH_PREFIX)
      ? window.location.pathname.slice(LABEL_PATH_PREFIX.length)
      : null,
  );
  const api = labels?.api;
  const handleLookup = useEffectEvent(
    (result: Awaited<ReturnType<LabelsApi["lookup"]>>) => {
      if (!result.ok) {
        if (
          result.error.error === "signed_out" ||
          result.error.error === "session_ended"
        )
          onSignedOut();
        else setOutcome({ outcome: "offline_miss" });
        return;
      }
      const decided = webLabelOutcome(result.value, session, siteId);
      if (decided.outcome === "open")
        setPendingOpen({ ...decided.record, site_id: siteId });
      else if (decided.outcome !== "not_hum") setOutcome(decided);
    },
  );
  useEffect(() => {
    if (!token || !api) return;
    let current = true;
    window.history.replaceState(null, "", "/");
    void api.lookup(token).then((result) => {
      if (current) handleLookup(result);
    });
    return () => {
      current = false;
    };
  }, [token, api]);

  // Open the record once its site's lists have it.
  useEffect(() => {
    if (
      !pendingOpen ||
      pendingOpen.site_id !== siteId ||
      load.kind !== "loaded"
    )
      return;
    if (pendingOpen.kind === "part") {
      if (!onOpenPart) return;
      onOpenPart(pendingOpen.id);
    } else if (pendingOpen.kind === "asset") {
      const row = assets.tree.get(pendingOpen.id);
      if (!row) return;
      assets.openAsset(row);
    } else {
      if (!load.rows.some((r) => r.id === pendingOpen.id)) return;
      assets.openLocation(pendingOpen.id);
    }
    if (pendingOpen.code) notify(words.scan.opened(pendingOpen.code));
    setPendingOpen(null);
  }, [pendingOpen, siteId, load, assets, notify, onOpenPart]);

  const mayPrint = labels !== undefined && mayHere(session, "printQrLabels");
  const mayEdit = mayHere(session, "editAssetsAndLocations");
  const print = useCallback(
    (initial: readonly LabelRecord[], mode: "single" | "batch" = "batch") =>
      setPrinting({ initial, mode }),
    [],
  );
  const selection: LabelSelection = {
    active: checked.siteId === siteId && checked.records.size > 0,
    has: (record) =>
      checked.siteId === siteId && checked.records.has(labelKey(record)),
    toggle: (record) =>
      setChecked((was) => {
        const key = labelKey(record);
        const next = new Set(was.siteId === siteId ? was.records : []);
        if (!next.delete(key)) next.add(key);
        return { siteId, records: next };
      }),
    setMany: (refs, on) =>
      setChecked((was) => {
        const next = new Set(was.siteId === siteId ? was.records : []);
        for (const ref of refs) {
          if (on) next.add(labelKey(ref));
          else next.delete(labelKey(ref));
        }
        return { siteId, records: next };
      }),
  };
  const selected = mayPrint ? records.filter(selection.has) : [];
  const selectedLocations = selected.filter(
    (record) => record.kind === "location",
  ).length;
  const editCode = useCallback(
    (r: LabelRecord & { code: string }) => setCoding(r),
    [],
  );

  const layer = (
    <>
      {selected.length > 0 ? (
        <div className="lbl-selection-bar">
          <span className="lbl-selection-count" aria-hidden="true">
            {selected.length}
          </span>
          <span role="status">
            {words.selected({
              records: selected.length,
              locations: selectedLocations,
              assets: selected.length - selectedLocations,
            })}
          </span>
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            onClick={() => print(selected)}
          >
            <Icon id="printer" size={15} />
            {words.printMany}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={words.clear}
            onClick={() => setChecked({ siteId, records: new Set() })}
          >
            <Icon id="close" size={16} />
          </button>
        </div>
      ) : null}
      {printing && mayPrint && labels ? (
        <PrintLabels
          siteId={siteId}
          units={labels.units}
          records={records}
          initial={printing.initial}
          mode={printing.mode}
          under={(r) => labelRecordsUnder(assets.tree, r.id)}
          api={labels.api}
          online={online}
          notify={notify}
          onSignedOut={onSignedOut}
          onClose={() => setPrinting(null)}
        />
      ) : null}
      {coding ? (
        <CodeDialog
          record={coding}
          online={online}
          save={(code) =>
            coding.kind === "asset"
              ? assetsApi.edit(coding.id, { code })
              : locationsApi.edit(coding.id, { code })
          }
          onSaved={(code) => {
            setCoding(null);
            notify(words.codeSaved(code), true);
            locations.dispatch({ type: "reload" });
            assets.reload();
            assets.reloadDetail();
          }}
          onClose={() => setCoding(null)}
        />
      ) : null}
      {outcome ? (
        <OutcomeDialog
          outcome={outcome}
          siteName={(id) => session.sites.find((s) => s.id === id)?.name ?? ""}
          onSwitch={() => {
            if (outcome.outcome === "switch") {
              setPendingOpen({ ...outcome.record, site_id: outcome.site_id });
              onSwitchSite(outcome.site_id);
            }
            setOutcome(null);
          }}
          onClose={() => setOutcome(null)}
        />
      ) : null}
    </>
  );

  return {
    print: mayPrint ? print : undefined,
    selection: mayPrint ? selection : undefined,
    editCode: mayEdit && online ? editCode : undefined,
    layer,
  };
}
