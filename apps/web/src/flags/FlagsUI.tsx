import { t } from "@hum/i18n/web";
import {
  type AssetFlagsView,
  type AssetRow,
  type AssetState,
  type AssetType,
  assetStateLabels,
  attachChoices,
  creatableAssetStates,
  type Flag,
  type FlagStatus,
  flagAddTypes,
  flagNameProblem,
  flagNoteProblem,
  flagReasonProblem,
  isAssetState,
  MAX_FLAG_PHOTO_LENGTH,
  mayChangeFlag,
  mayHandleFlag,
  type NameplateKey,
  nameplateFields,
  OPENING_FLAG_FILTER,
  suggestedParent,
} from "@hum/session";
import {
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Checkbox } from "@/checkbox.tsx";
import { DateField } from "@/date-field.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { assetsCopy } from "../assets-copy.ts";
import {
  anyPicture,
  assetDraftValue,
  assetWrite,
  openAssetDraft,
  photoSrc,
} from "../assets-model.ts";
import { flagPhotoUrl, type RaiseFlag } from "../flags-api.ts";
import { flagErrorText, flagsCopy as words } from "../flags-copy.ts";
import {
  type FlagStart,
  flagsEmptyOf,
  parentFits,
  photoFromDataUrl,
  photoScale,
  selectedFlag,
  shownFlags,
} from "../flags-model.ts";
import { AssetPicture } from "../locations/AssetPicture.tsx";
import { NameplatePanel } from "../locations/NameplatePanel.tsx";
import { nameplateCopy as plateWords } from "../nameplate-copy.ts";
import {
  boxesOf,
  fieldMarkOf,
  fieldState,
  marksOf,
  type NameplateForm,
  nameplateInputOf,
  nameplateReducer,
  panelViewOf,
  readValueText,
} from "../nameplate-model.ts";
import { Choice } from "../shell/Choice.tsx";
import { FieldValue } from "../shell/FieldValue.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, QuietLine } from "../shell/States.tsx";
import { UnitInput } from "../shell/UnitInput.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import type { IconId } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import type { Flags } from "./useFlags.ts";

/** A place a flag can sit in: a location with its path. */
export interface FlagPlace {
  id: string;
  name: string;
  path: string;
  code: string | null;
  parent_id: string | null;
}

/** What the flag views read from the open site. */
export interface FlagSite {
  siteName: string;
  personId: string;
  timeZone: string;
  online: boolean;
  places: readonly FlagPlace[];
  assets: readonly AssetRow[];
  /** The organisation's asset types, or null while they load. */
  catalog: readonly AssetType[] | null;
  notify: (text: string, done?: boolean) => void;
  /** Opens an asset's page (an added flag's `Added as` link). */
  onOpenAsset: (id: string) => void;
}

const STATUS_ICON: Record<FlagStatus, IconId> = {
  waiting: "clock",
  added: "check",
  dismissed: "ban",
};

function when(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

function placeOf(site: FlagSite, id: string | null): FlagPlace | undefined {
  return site.places.find((p) => p.id === id);
}

function assetOf(site: FlagSite, id: string | null): AssetRow | undefined {
  return site.assets.find((a) => a.id === id);
}

export function FlagStatusPill({ status }: { status: FlagStatus }) {
  return (
    <Badge icon={STATUS_ICON[status]} className="pill-start">
      {words.status[status]}
    </Badge>
  );
}

/** The tray's entries above the tree: Flags to handle with its count, and Your flags. */
export function FlagsEntry({
  flags,
  open,
  onOpen,
}: {
  flags: Flags;
  open: "handle" | "yours" | null;
  onOpen: (list: "handle" | "yours") => void;
}) {
  const { load } = flags.state;
  if (load.kind === "failed") return null;
  const view = load.kind === "loaded" ? load.view : null;
  if (view && !view.may_handle && !view.may_flag) return null;
  return (
    <nav className="flg-entries" aria-label={words.toHandle}>
      {view === null || view.may_handle ? (
        <button
          type="button"
          className={`flg-entry${open === "handle" ? " is-selected" : ""}`}
          aria-current={open === "handle" ? "page" : undefined}
          onClick={() => onOpen("handle")}
        >
          <Icon id="flag" size={14} />
          <span>{words.toHandle}</span>
          {view ? (
            <span className="flg-count">{view.waiting_count}</span>
          ) : (
            <span className="flg-count is-skeleton" aria-hidden="true" />
          )}
        </button>
      ) : null}
      {view?.may_flag ? (
        <button
          type="button"
          className={`flg-entry${open === "yours" ? " is-selected" : ""}`}
          aria-current={open === "yours" ? "page" : undefined}
          onClick={() => onOpen("yours")}
        >
          <Icon id="person" size={14} />
          <span>{words.yours}</span>
        </button>
      ) : null}
    </nav>
  );
}

/** The work sheet while a flag list is open. */
export function FlagsSheet({
  flags,
  site,
  onClose,
  rail,
}: {
  flags: Flags;
  site: FlagSite;
  onClose: () => void;
  /** The open flag's rail, under the list on a compact screen; null beside it. */
  rail?: ReactNode;
}) {
  const { state, dispatch } = flags;
  const sheetRef = useRef<HTMLElement>(null);
  const inline = rail !== undefined && rail !== null;
  // On a compact screen the detail sits under the list: bring it into view.
  useEffect(() => {
    if (!inline || state.selected === null) return;
    sheetRef.current?.querySelector(".flg-rail")?.scrollIntoView({
      block: "start",
    });
  }, [inline, state.selected]);
  const view = state.load.kind === "loaded" ? state.load.view : null;
  const shown = shownFlags(state, site.personId);
  const select = (flag: Flag) => dispatch({ type: "select", id: flag.id });
  const title = state.list === "handle" ? words.toHandle : words.yours;
  const row = (flag: Flag) => {
    const own = state.list === "yours";
    const linked = own ? assetOf(site, flag.asset_id) : null;
    return (
      <tr
        key={flag.id}
        className={state.selected === flag.id ? "is-selected" : undefined}
      >
        <td>
          <button
            type="button"
            className="flg-row-name"
            onClick={() => select(flag)}
          >
            {flag.name}
          </button>
          {linked ? (
            <button
              type="button"
              className="flg-link flg-row-outcome"
              onClick={() => site.onOpenAsset(linked.id)}
            >
              {words.addedAs(linked.code, linked.name)}
            </button>
          ) : own && flag.status === "dismissed" ? (
            <p className="flg-muted flg-row-outcome">{dismissedReason(flag)}</p>
          ) : null}
        </td>
        <td>{placeOf(site, flag.location_id)?.name ?? ""}</td>
        {state.list === "handle" ? <td>{flag.raised_by_name}</td> : null}
        <td>{when(flag.raised_at, site.timeZone)}</td>
        <td>
          {state.list === "handle" ? (
            flag.photo_id ? (
              <img
                className="flg-thumb"
                src={flagPhotoUrl(flag.photo_id)}
                alt={words.photoAlt(flag.name)}
              />
            ) : null
          ) : (
            <FlagStatusPill status={flag.status} />
          )}
        </td>
      </tr>
    );
  };
  const table = (rows: Flag[]) => (
    <table className="flg-table">
      <thead>
        <tr>
          <th scope="col">{words.columns.name}</th>
          <th scope="col">{words.columns.location}</th>
          {state.list === "handle" ? (
            <th scope="col">{words.columns.by}</th>
          ) : null}
          <th scope="col">{words.columns.when}</th>
          <th scope="col">
            {state.list === "handle"
              ? words.columns.photo
              : words.columns.status}
          </th>
        </tr>
      </thead>
      <tbody>{rows.map(row)}</tbody>
    </table>
  );

  return (
    <main ref={sheetRef} className="shell-sheet flg-sheet">
      <header className="sheet-head">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onClose}
        >
          <Icon id="tree" size={14} />
          <span>{site.siteName}</span>
        </button>
        <h2 className="hum-type-title-section flg-title">
          {title}
          {state.list === "handle" && view ? (
            <span className="flg-count">{view.waiting_count}</span>
          ) : null}
        </h2>
      </header>
      <div className="flg-body">
        {state.list === "handle" ? (
          <div className="flg-chips">
            <button
              type="button"
              className="hum-btn hum-btn--secondary flg-chip"
              aria-pressed={state.filter.status === "waiting"}
              onClick={() =>
                dispatch({
                  type: "filter",
                  filter: {
                    status:
                      state.filter.status === "waiting" ? "all" : "waiting",
                  },
                })
              }
            >
              <Icon id="filter" size={12} />
              {words.statusChip(state.filter.status)}
            </button>
            <Select
              className="flg-chip-location"
              aria-label={words.columns.location}
              value={state.filter.location ?? ""}
              onChange={(e) =>
                dispatch({
                  type: "filter",
                  filter: { location: e.target.value || null },
                })
              }
            >
              <option value="">{words.locationChip(null)}</option>
              {site.places.map((p) => (
                <option key={p.id} value={p.id}>
                  {words.locationChip(p.name)}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {state.load.kind === "loading" ? (
          <div className="flg-skeleton" aria-busy="true" />
        ) : state.load.kind === "failed" ? (
          <LoadFailed
            title={words.loadFailedTitle}
            body={site.online ? statesCopy.serverBody : words.loadOfflineBody}
            offline={!site.online}
            onRetry={() => void flags.reload()}
          />
        ) : "flat" in shown ? (
          shown.flat.length === 0 ? (
            flagsEmptyOf(state.filter) === "allDone" ? (
              <>
                <QuietLine text={words.emptyTitle} />
                {/* The way onwards (#822) is this table's own row, the whole
                    row one target, never a link or a button look. */}
                <table className="flg-table flg-next" role="presentation">
                  <tbody>
                    <tr>
                      <td>
                        <button
                          type="button"
                          className="flg-row-name"
                          onClick={() =>
                            dispatch({
                              type: "filter",
                              filter: { status: "all" },
                            })
                          }
                        >
                          <span className="hum-type-row-title">
                            {words.showHandled}
                          </span>
                          <Icon id="chevron-right" size={14} />
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </>
            ) : (
              // Filtered to nothing (#822): the chips stay as set; the hint
              // repeats their words and Clear filters puts back the opening ones.
              <EmptyView
                className="flg-quiet"
                title={words.noFilterMatches}
                body={words.filterHint(
                  state.filter.status,
                  placeOf(site, state.filter.location)?.name ?? null,
                )}
                actions={
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() =>
                      dispatch({ type: "filter", filter: OPENING_FLAG_FILTER })
                    }
                  >
                    {words.clearFilters}
                  </button>
                }
              />
            )
          ) : (
            table(shown.flat)
          )
        ) : shown.waiting.length + shown.handled.length === 0 ? (
          <EmptyView
            className="flg-quiet"
            title={words.emptyYours}
            body={words.emptyYoursBody}
          />
        ) : (
          <>
            <h3 className="flg-group">
              {words.waitingGroup(shown.waiting.length)}
            </h3>
            {shown.waiting.length > 0 ? table(shown.waiting) : null}
            <h3 className="flg-group">
              {words.handledGroup(shown.handled.length)}
            </h3>
            {shown.handled.length > 0 ? table(shown.handled) : null}
          </>
        )}
      </div>
      {rail}
    </main>
  );
}

function dismissedReason(flag: Flag): string {
  return flag.withdrawn
    ? words.withdrawnBy(flag.handled_by_name ?? "")
    : `“${flag.reason ?? ""}”`;
}

/** The right rail: the open flag, and what this person may do with it. */
export function FlagRail({ flags, site }: { flags: Flags; site: FlagSite }) {
  const { state, dispatch } = flags;
  const flag = selectedFlag(state);
  const view = state.load.kind === "loaded" ? state.load.view : null;
  if (!flag || !view)
    return (
      <aside className="shell-rail flg-rail" aria-label={words.toHandle} />
    );
  const place = placeOf(site, flag.location_id);
  const near = assetOf(site, flag.near_asset_id);
  const linked = assetOf(site, flag.asset_id);
  const mine = flag.raised_by === site.personId;
  const own = state.list === "yours" && mine;
  const raisedAt = when(flag.raised_at, site.timeZone);
  const photo = flag.photo_id ? (
    <img
      className="flg-photo"
      src={flagPhotoUrl(flag.photo_id)}
      alt={words.photoAlt(flag.name)}
    />
  ) : null;
  const submittedFacts = (
    <>
      <dt>{words.location}</dt>
      <dd>
        {place?.name ?? ""}
        {place?.path ? (
          <span className="flg-muted"> · {place.path}</span>
        ) : null}
      </dd>
      {near ? (
        <>
          <dt>{words.nearAsset}</dt>
          <dd>{[near.code, near.name].filter(Boolean).join(" ")}</dd>
        </>
      ) : null}
    </>
  );
  // What the person said comes before the photo, the place and who said it.
  const note = flag.note ? (
    <dl className="flg-note">
      <dt className="flg-visually-hidden">{words.noteDetail}</dt>
      <dd>{flag.note}</dd>
    </dl>
  ) : null;
  const open = (dialog: Parameters<typeof dispatch>[0]) => dispatch(dialog);
  const refusal = state.refusal?.flag_id === flag.id ? state.refusal : null;

  return (
    <aside className="shell-rail flg-rail" aria-label={flag.name}>
      <div className="flg-rail-body">
        {refusal ? (
          <section className="flg-refused" role="alert">
            <p className="flg-refused-title">
              <span className="flg-review">{words.needsReview}</span>
              {words.refusedTitle}
            </p>
            <p>
              {words.refusedBody(
                flag.handled_by_name ?? "",
                flag.status === "added"
                  ? words.refusedWhat.added
                  : words.refusedWhat.dismissed,
                flag.handled_at ? when(flag.handled_at, site.timeZone) : "",
              )}
            </p>
            {refusal.asset ? (
              <div className="flg-refused-asset">
                <p>
                  {words.refusedAsset(
                    [refusal.asset.code, refusal.asset.name]
                      .filter(Boolean)
                      .join(" "),
                  )}
                </p>
                <p>{words.refusedAssetStays}</p>
              </div>
            ) : null}
            <div className="flg-actions">
              {refusal.asset &&
              flag.status === "dismissed" &&
              !flag.withdrawn ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--primary"
                  onClick={async () => {
                    const asset = refusal.asset;
                    if (!asset) return;
                    const result = await flags.command(flag, {
                      kind: "attach",
                      asset_id: asset.id,
                      from: "dismissed",
                    });
                    if ("left" in result) return;
                    if (result.ok) {
                      dispatch({ type: "refusal_done" });
                      site.notify(words.attached, true);
                    } else site.notify(flagErrorText(result.error));
                  }}
                >
                  {words.attachThis(refusal.asset.code)}
                </button>
              ) : null}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => dispatch({ type: "refusal_done" })}
              >
                {words.leaveIt}
              </button>
            </div>
          </section>
        ) : null}
        <header className="flg-rail-head">
          <h2 className="hum-type-title-section flg-rail-title">{flag.name}</h2>
          <FlagStatusPill status={flag.status} />
          {own ? (
            <p className="flg-muted">{words.youFlagged(raisedAt)}</p>
          ) : null}
        </header>
        {own ? null : (
          <>
            {note}
            {photo}
            <dl className="flg-facts">
              {submittedFacts}
              <dt>{words.columns.by}</dt>
              <dd>{mine ? words.you : flag.raised_by_name}</dd>
              <dt>{words.columns.when}</dt>
              <dd>{raisedAt}</dd>
            </dl>
          </>
        )}
        {flag.status === "added" && flag.asset_id ? (
          linked ? (
            <button
              type="button"
              className="flg-link"
              onClick={() => site.onOpenAsset(linked.id)}
            >
              <Icon id="link" size={14} />
              {words.addedAs(linked.code, linked.name)}
            </button>
          ) : (
            <p className="flg-link">
              <Icon id="link" size={14} />
              {words.addedAs(null, "")}
            </p>
          )
        ) : null}
        {flag.status === "dismissed" ? (
          <section className="flg-why">
            <h3>{words.whyDismissed}</h3>
            <p>{dismissedReason(flag)}</p>
            <p className="flg-muted">
              {words.handledLine(
                flag.handled_by_name ?? "",
                flag.handled_role,
                flag.handled_at ? when(flag.handled_at, site.timeZone) : "",
              )}
            </p>
            <p className="flg-muted">{words.kept}</p>
          </section>
        ) : null}
        {own ? (
          <section className="flg-submitted">
            <h3>{words.whatYouSent}</h3>
            {note}
            {photo}
            <dl className="flg-facts">{submittedFacts}</dl>
          </section>
        ) : null}
        {view.may_handle && mayHandleFlag(flag) ? (
          <div className="flg-actions is-stacked">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!site.online}
              onClick={() =>
                open({ type: "dialog", dialog: { kind: "add", flag } })
              }
            >
              {words.addFromFlag}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!site.online}
              onClick={() =>
                open({ type: "dialog", dialog: { kind: "attach", flag } })
              }
            >
              {words.attach}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!site.online}
              onClick={() =>
                open({ type: "dialog", dialog: { kind: "dismiss", flag } })
              }
            >
              {words.dismissWithReason}
            </button>
          </div>
        ) : null}
        {mayChangeFlag(flag, site.personId) ? (
          <div className="flg-edit-options">
            <button
              type="button"
              className="flg-link"
              disabled={!site.online}
              onClick={() =>
                open({ type: "dialog", dialog: { kind: "edit", flag } })
              }
            >
              <Icon id="pencil" size={14} />
              {words.editFlag}
            </button>
            <button
              type="button"
              className="flg-link"
              disabled={!site.online}
              onClick={() =>
                open({ type: "dialog", dialog: { kind: "withdraw", flag } })
              }
            >
              <Icon id="history" size={14} />
              {words.withdrawFlag}
            </button>
            <p className="flg-muted">{words.changeHint}</p>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

/** Every flag dialog, over whatever the shell shows. */
export function FlagDialogs({ flags, site }: { flags: Flags; site: FlagSite }) {
  const { dialog } = flags.state;
  const close = () =>
    flags.dispatch({ type: "dialog", dialog: { kind: "none" } });
  switch (dialog.kind) {
    case "none":
      return null;
    case "raise":
      return (
        <FlagForm
          flags={flags}
          site={site}
          start={dialog.start}
          onClose={close}
        />
      );
    case "edit":
      return (
        <FlagForm
          flags={flags}
          site={site}
          editing={dialog.flag}
          onClose={close}
        />
      );
    case "withdraw":
      return (
        <WithdrawDialog
          flags={flags}
          site={site}
          flag={dialog.flag}
          onClose={close}
        />
      );
    case "dismiss":
      return (
        <DismissDialog
          flags={flags}
          site={site}
          flag={dialog.flag}
          onClose={close}
        />
      );
    case "attach":
      return (
        <AttachDialog
          flags={flags}
          site={site}
          flag={dialog.flag}
          onClose={close}
        />
      );
    case "add":
      return (
        <AddDialog
          flags={flags}
          site={site}
          flag={dialog.flag}
          onClose={close}
        />
      );
  }
}

interface DialogProps {
  flags: Flags;
  site: FlagSite;
  onClose: () => void;
}

/** Reads a picked photo, shrinks it to 1600 px and returns base64 JPEG. */
async function readPhoto(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = photoScale(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas
      .getContext("2d")
      ?.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6, 0.4]) {
      const jpeg = photoFromDataUrl(canvas.toDataURL("image/jpeg", quality));
      if (jpeg && jpeg.length <= MAX_FLAG_PHOTO_LENGTH) return jpeg;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function FlagForm({
  flags,
  site,
  start,
  editing,
  onClose,
}: DialogProps & { start?: FlagStart; editing?: Flag }) {
  const [flagId] = useState(() => crypto.randomUUID());
  const [retry, setRetry] = useState<RaiseFlag | null>(null);
  const [name, setName] = useState(editing?.name ?? start?.name ?? "");
  const [location, setLocation] = useState(
    editing?.location_id ?? start?.location_id ?? site.places[0]?.id ?? "",
  );
  const [near, setNear] = useState(
    editing?.near_asset_id ?? start?.near_asset_id ?? null,
  );
  const [note, setNote] = useState(editing?.note ?? "");
  // A new photo, or null to remove; undefined keeps the flag's own.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [photoProblem, setPhotoProblem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nameProblem = flagNameProblem(name);
  const check = useFieldCheck({
    name: nameProblem
      ? nameProblem === "blank"
        ? words.nameBlank
        : words.nameLong
      : undefined,
    note: flagNoteProblem(note) ? words.noteLong : undefined,
  });
  const hasPhoto =
    photo === undefined ? Boolean(editing?.photo_id) : photo !== null;
  const preview = photo
    ? `data:image/jpeg;base64,${photo}`
    : photo === undefined && editing?.photo_id
      ? flagPhotoUrl(editing.photo_id)
      : null;

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const jpeg = await readPhoto(file);
    setPhotoProblem(jpeg === null);
    if (jpeg) setPhoto(jpeg);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || (!retry && (check.askAll() || !location))) return;
    setBusy(true);
    setProblem(null);
    const raise = retry ?? {
      id: flagId,
      name,
      location_id: location,
      near_asset_id: near,
      note: note.trim() === "" ? null : note,
      photo: photo ?? null,
    };
    const result = editing
      ? await flags.command(
          editing,
          {
            kind: "edit",
            changes: {
              name,
              location_id: location,
              near_asset_id: near,
              note: note.trim() === "" ? null : note,
              ...(photo === null ? { photo_id: null } : {}),
            },
          },
          photo ?? undefined,
        )
      : await flags.raise(raise);
    setBusy(false);
    if ("left" in result) return;
    if (result.ok) {
      site.notify(editing ? words.edited : words.raised, true);
      onClose();
    } else {
      const mayHaveSaved =
        result.error.error === "no_connection" ||
        (result.error.error === "server_error" &&
          (result.error.status < 300 || result.error.status >= 500));
      // Replay the same request until Hum confirms whether it saved the flag.
      setRetry(!editing && (retry !== null || mayHaveSaved) ? raise : null);
      setProblem(flagErrorText(result.error));
    }
  };

  const nearChoices = site.assets.filter(
    (a) => a.location_id === location && a.state !== "retired",
  );
  return (
    <Modal
      width={560}
      title={editing ? words.editTitle : words.formTitle}
      intro={editing ? words.editIntro : words.formIntro(site.siteName)}
      busy={busy}
      onClose={onClose}
      onSubmit={onSubmit}
      body={
        <fieldset
          className="flg-form-fields at-dialog-stack"
          disabled={busy || retry !== null}
        >
          <Row
            label={words.name}
            help={words.nameHelp}
            error={check.problems.name}
          >
            {(control) => (
              <input
                {...control}
                className="hum-input"
                value={name}
                // biome-ignore lint/a11y/noAutofocus: the dialog opens to write the name.
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onBlur={(e) => check.leave("name", e, name)}
              />
            )}
          </Row>
          <Row label={words.location}>
            {(control) => (
              <Select
                {...control}
                className="hum-input"
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  setNear(null);
                }}
              >
                {site.places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {[p.code, p.name].filter(Boolean).join(" ")}
                    {p.path ? ` · ${p.path}` : ""}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          {near !== null || start?.near_asset_id || editing?.near_asset_id ? (
            <Row label={words.near}>
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={near ?? ""}
                  onChange={(e) => setNear(e.target.value || null)}
                >
                  <option value="">{words.nearNone}</option>
                  {nearChoices.map((a) => (
                    <option key={a.id} value={a.id}>
                      {[a.code, a.name].filter(Boolean).join(" ")}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
          ) : null}
          <div className="at-row-field">
            <span className="hum-label">{words.photo}</span>
            {preview ? (
              <div className="flg-photo-pick">
                <img className="flg-thumb is-large" src={preview} alt="" />
                <label className="hum-btn hum-btn--secondary">
                  {words.retake}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    onChange={pick}
                  />
                </label>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => setPhoto(null)}
                >
                  {words.removePhoto}
                </button>
              </div>
            ) : (
              <label className="hum-btn hum-btn--secondary flg-photo-take">
                <Icon id="plus" size={14} />
                {hasPhoto ? words.retake : words.takePhoto}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={pick}
                />
              </label>
            )}
            {photoProblem ? (
              <p className="hum-field-error" role="alert">
                {words.photoBad}
              </p>
            ) : null}
          </div>
          <Row label={words.note} error={check.problems.note}>
            {(control) => (
              <textarea
                {...control}
                className="hum-input at-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onBlur={(e) => check.leave("note", e, note)}
              />
            )}
          </Row>
        </fieldset>
      }
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !site.online}
            aria-busy={busy || undefined}
          >
            {busy
              ? words.saving
              : retry
                ? words.tryAgain
                : editing
                  ? words.saveChanges
                  : words.submit}
          </button>
        </>
      }
    />
  );
}

function WithdrawDialog({
  flags,
  site,
  flag,
  onClose,
}: DialogProps & { flag: Flag }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Modal
      width={480}
      className="at-confirm-sheet"
      title={words.withdrawTitle}
      intro={words.withdrawBody}
      busy={busy}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const result = await flags.command(flag, { kind: "withdraw" });
        setBusy(false);
        if ("left" in result) return;
        if (result.ok) {
          site.notify(words.withdrawn, true);
          onClose();
        } else setProblem(flagErrorText(result.error));
      }}
      body={null}
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !site.online}
            aria-busy={busy || undefined}
          >
            {words.withdraw}
          </button>
        </>
      }
    />
  );
}

function DismissDialog({
  flags,
  site,
  flag,
  onClose,
}: DialogProps & { flag: Flag }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reasonProblem = flagReasonProblem(reason);
  const check = useFieldCheck({
    reason: reasonProblem
      ? reasonProblem === "blank"
        ? words.reasonBlank(flag.raised_by_name)
        : words.reasonLong
      : undefined,
  });
  return (
    <Modal
      width={480}
      title={words.dismissTitle}
      intro={words.dismissBody(flag.raised_by_name)}
      busy={busy}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        if (check.askAll()) return;
        setBusy(true);
        const result = await flags.command(flag, { kind: "dismiss", reason });
        setBusy(false);
        if ("left" in result) return;
        if (result.ok) {
          site.notify(words.dismissed, true);
          onClose();
        } else if (result.error.error === "flag_handled") onClose();
        else setProblem(flagErrorText(result.error, flag.raised_by_name));
      }}
      body={
        <Row label={words.reason} error={check.problems.reason}>
          {(control) => (
            <textarea
              {...control}
              className="hum-input at-input"
              placeholder={words.reasonPlaceholder}
              value={reason}
              // biome-ignore lint/a11y/noAutofocus: the dialog opens to write the reason.
              autoFocus
              onChange={(e) => setReason(e.target.value)}
              onBlur={(e) => check.leave("reason", e, reason)}
            />
          )}
        </Row>
      }
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !site.online}
            aria-busy={busy || undefined}
          >
            {words.dismissFlag}
          </button>
        </>
      }
    />
  );
}

function AttachDialog({
  flags,
  site,
  flag,
  onClose,
}: DialogProps & { flag: Flag }) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const place = placeOf(site, flag.location_id);
  const { here, elsewhere } = attachChoices(
    site.assets,
    flag.location_id,
    query,
  );
  const picked = assetOf(site, chosen);
  const origins = new Map<string, Flag>();
  if (flags.state.load.kind === "loaded") {
    for (const origin of flags.state.load.view.flags) {
      if (origin.added_new && origin.asset_id)
        origins.set(origin.asset_id, origin);
    }
  }
  const types = new Map(site.catalog?.map((type) => [type.id, type]));
  const lane = anyPicture([...here, ...elsewhere], types);
  const showElsewhere = query.trim() !== "" && elsewhere.length > 0;
  const choice = (a: AssetRow, path?: string) => {
    const origin = origins.get(a.id);
    const type = types.get(a.asset_type_id ?? "");
    const detail = [
      a.code,
      type?.name,
      path,
      origin?.handled_at &&
        words.attachedAssetOrigin(
          origin.raised_by_name,
          when(origin.handled_at, site.timeZone),
        ),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <Choice
        key={a.id}
        value={a.id}
        name={a.name}
        help={detail}
        lead={
          <AssetPicture
            src={photoSrc(a)}
            name={a.name}
            type={type ?? null}
            slot="row"
            lane={lane}
            openable={false}
          />
        }
      />
    );
  };
  return (
    <Modal
      width={520}
      title={words.attachTitle}
      intro={words.attachNote}
      busy={busy}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!chosen) return;
        setBusy(true);
        const result = await flags.command(flag, {
          kind: "attach",
          asset_id: chosen,
          from: "waiting",
        });
        setBusy(false);
        if ("left" in result) return;
        if (result.ok) {
          site.notify(words.attached, true);
          onClose();
        } else if (result.error.error === "flag_handled") onClose();
        else setProblem(flagErrorText(result.error));
      }}
      body={
        <>
          <InputGroup>
            <InputGroupAddon>
              <Icon id="search" size={14} />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={words.attachSearch(site.siteName)}
              placeholder={words.attachSearch(site.siteName)}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </InputGroup>
          {here.length > 0 || showElsewhere ? (
            <RadioGroup
              aria-label={words.attachTitle}
              name="flag-attach"
              value={chosen}
              onChange={setChosen}
              optionsClassName="flg-attach-lists"
            >
              {here.length > 0 ? (
                <>
                  <h3 className="flg-group">
                    {words.attachHere(
                      place?.name ?? "",
                      flag.raised_by_name,
                      here.length,
                    )}
                  </h3>
                  <div className="hum-choices">
                    {here.map((a) => choice(a))}
                  </div>
                </>
              ) : null}
              {showElsewhere ? (
                <>
                  <h3 className="flg-group">
                    {words.attachElsewhere(site.siteName, elsewhere.length)}
                  </h3>
                  <div className="hum-choices">
                    {elsewhere.map((a) =>
                      choice(a, placeOf(site, a.location_id)?.name),
                    )}
                  </div>
                </>
              ) : null}
            </RadioGroup>
          ) : null}
          {here.length + elsewhere.length === 0 ? (
            <p className="flg-muted">{words.attachNone}</p>
          ) : null}
        </>
      }
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !chosen || !site.online}
            aria-busy={busy || undefined}
          >
            {words.attachTo(picked?.code ?? null)}
          </button>
        </>
      }
    />
  );
}

/** A chosen parent, with the words it showed when chosen. */
interface ParentChoice {
  id: string;
  label: string;
}

function assetLabel(asset: Pick<AssetRow, "code" | "name">): string {
  return [asset.code, asset.name].filter(Boolean).join(" ");
}

function parentChoice(
  assets: readonly AssetRow[],
  id: string | null,
): ParentChoice | null {
  const asset = assets.find((a) => a.id === id);
  return asset ? { id: asset.id, label: assetLabel(asset) } : null;
}

function AddDialog({
  flags,
  site,
  flag,
  onClose,
}: DialogProps & { flag: Flag }) {
  const [assetId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(flag.name);
  const [location, setLocation] = useState(flag.location_id);
  // Set once here and on a location the person picks, never by a refresh,
  // so a reconnect can't replace their choice.
  const [parent, setParent] = useState<ParentChoice | null>(() =>
    parentChoice(
      site.assets,
      suggestedParent(flag, flag.location_id, site.assets),
    ),
  );
  const [keepPhoto, setKeepPhoto] = useState(flag.photo_id !== null);
  const [plate, dispatchPlate] = useReducer(
    nameplateReducer,
    null,
    (): NameplateForm => ({
      draft: openAssetDraft({
        kind: "create",
        id: assetId,
        locationId: location,
        parent: null,
      }),
      panel: flag.photo_id
        ? {
            kind: "photo",
            read: { kind: "idle" },
            photo: {
              url: flagPhotoUrl(flag.photo_id),
              width: 0,
              height: 0,
              base64: "",
            },
          }
        : { kind: "empty", undecodable: false },
    }),
  );
  const typeId = plate.draft.typeId;
  const [reads, setReads] = useState(false);
  const [paired, setPaired] = useState<number | null>(null);
  const reading = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const controls = useRef(new Map<number, HTMLElement>());
  const photo = flag.photo_id;
  const availability = flags.nameplateAvailability;
  useEffect(() => {
    if (!photo || !site.online) return;
    let here = true;
    void availability().then((result) => {
      if (here) setReads(result.ok && result.value.reading);
    });
    return () => {
      here = false;
    };
  }, [availability, photo, site.online]);
  useEffect(() => () => reading.current?.abort(), []);
  const stopReading = () => {
    reading.current?.abort();
    reading.current = null;
    dispatchPlate({ kind: "stop" });
  };
  const read = async () => {
    if (!site.online || reading.current) return;
    const controller = new AbortController();
    reading.current = controller;
    const seq = ++sequence.current;
    dispatchPlate({ kind: "read_started", seq });
    const result = await flags.readNameplate(flag.id, controller.signal);
    if (controller.signal.aborted) return;
    reading.current = null;
    if (result.ok)
      dispatchPlate({
        kind: "read_answered",
        seq,
        reading: result.value,
        typeOf: (id) =>
          flagAddTypes(site.catalog ?? []).find((row) => row.id === id),
      });
    else {
      if (result.error.error === "ai_off") {
        setReads(false);
        dispatchPlate({ kind: "stop" });
      } else {
        dispatchPlate({ kind: "read_failed", seq, offline: !site.online });
      }
    }
  };
  const alsoOnPlate =
    plate.panel.kind === "photo" &&
    plate.panel.read.kind === "read" &&
    !plate.panel.read.cleared
      ? plate.panel.read.result.also_on_plate
      : [];
  const marked = marksOf(plate);
  const panel = panelViewOf(plate, { reads, online: site.online });
  const fieldCaption = (
    label: string,
    key: NameplateKey,
    fallback?: string,
  ) => {
    const marker = fieldMarkOf(plate, key);
    if (marker?.kind === "ai")
      return {
        label: `${label} · ${plateWords.aiChip(marker.n)}`,
        help: fallback,
      };
    if (marker?.kind === "not_read")
      return {
        label: `${label} · ${plateWords.notReadChip(marker.n)}`,
        help: plateWords.notReadHelp(label, marker.reason),
      };
    if (marker?.kind === "edited")
      return {
        label,
        help: plateWords.editedHelp(
          readValueText(
            key,
            marker.read,
            type,
            (id) => types.find((row) => row.id === id)?.name,
          ),
        ),
      };
    return { label, help: fallback };
  };
  const pairField = (key: NameplateKey, field: string) => {
    const mark = fieldMarkOf(plate, key);
    const n = mark?.n;
    return {
      className: `hum-input${mark?.kind === "ai" ? " is-ai" : mark?.kind === "not_read" ? " is-not-read" : ""}`,
      onMouseEnter: () => setPaired(n ?? null),
      onMouseLeave: () => setPaired(null),
      onFocus: () => setPaired(n ?? null),
      onBlur: (event: FocusEvent) => {
        setPaired(null);
        leave(field)(event);
      },
      ref: (element: HTMLElement | null) => {
        if (element && n !== undefined) controls.current.set(n, element);
      },
    };
  };
  const [state, setState] = useState<AssetState>("in_service");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const types = flagAddTypes(site.catalog ?? []);
  const type = types.find((row) => row.id === typeId);
  const parents = site.assets.filter(
    (a) => a.location_id === location && a.state !== "retired",
  );
  // The chosen parent was removed, moved or retired since it was chosen.
  const parentGone =
    parent !== null && !parentFits(parent.id, location, site.assets);
  const draft = {
    ...plate.draft,
    name,
    state,
    locationId: location,
    parentId: parent?.id ?? null,
  };
  const write = assetWrite(
    { kind: "create", id: assetId, locationId: location, parent: null },
    draft,
    type,
  );
  const check = useFieldCheck({
    ...(write.ok ? {} : write.problems),
    ...(flagNameProblem(name) ? { name: words.nameBlank } : {}),
    ...(parentGone ? { parent: assetsCopy.parentGone } : {}),
  });
  const leave = (field: string) => (event: FocusEvent) =>
    check.leave(field, event, assetDraftValue(draft, field));
  return (
    <Modal
      width={photo ? 1010 : 560}
      title={words.addTitle}
      intro={words.addSummary(
        flag.note,
        flag.raised_by_name,
        when(flag.raised_at, site.timeZone),
      )}
      busy={busy}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        check.askAll();
        if (
          !write.ok ||
          write.kind !== "create" ||
          flagNameProblem(name) ||
          parentGone ||
          busy ||
          panel.kind === "reading" ||
          !site.online
        )
          return;
        const proposal = nameplateInputOf(plate);
        setBusy(true);
        setProblem(null);
        const result = await flags.addFromFlag(
          flag,
          { ...write.body, ...(proposal ? { nameplate: proposal } : {}) },
          keepPhoto,
        );
        setBusy(false);
        if ("left" in result) return;
        if (result.ok) {
          site.notify(words.added, true);
          onClose();
        } else if ("asset" in result)
          setProblem(flagErrorText({ error: "server_error" }));
        else if (result.error.error === "flag_handled") onClose();
        else setProblem(flagErrorText(result.error));
      }}
      body={
        <div className={photo ? "flag-nameplate-layout" : undefined}>
          {photo ? (
            <NameplatePanel
              view={panel}
              boxes={boxesOf(plate)}
              active={paired}
              siteName={site.siteName}
              onActive={setPaired}
              onBox={(n) => controls.current.get(n)?.focus()}
              onRead={() => void read()}
              onStop={stopReading}
            />
          ) : null}
          <div className="flag-nameplate-fields">
            {marked.size ? (
              <p role="status" className="plate-muted">
                {plateWords.confirmNote(marked.size)}
              </p>
            ) : null}
            {panel.kind === "proposal" && !panel.cleared ? (
              <button
                type="button"
                className="plate-link"
                onClick={() => dispatchPlate({ kind: "clear" })}
              >
                {plateWords.clear}
              </button>
            ) : null}
            <Row label={words.name} error={check.problems.name}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input"
                  value={name}
                  onBlur={leave("name")}
                  // biome-ignore lint/a11y/noAutofocus: the handler tidies the flag's words first.
                  autoFocus
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Row>
            <FieldValue label={assetsCopy.code}>
              {assetsCopy.codeGiven}
            </FieldValue>
            <Row
              {...fieldCaption(
                assetsCopy.type,
                "asset_type",
                assetsCopy.typeHelp,
              )}
              error={check.problems.type}
            >
              {(control) => (
                <Select
                  {...control}
                  disabled={!site.catalog}
                  value={typeId}
                  {...pairField("asset_type", "type")}
                  onChange={(e) => {
                    const next = e.target.value;
                    dispatchPlate({
                      kind: "edit",
                      update: (draft) => ({
                        ...draft,
                        typeId: next,
                        fields: {},
                      }),
                    });
                  }}
                >
                  <option value="">{assetsCopy.noType}</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
            {nameplateFields.map((field) => {
              const key = field === "installed_on" ? null : field;
              const label = {
                make: t("web.flags.FlagsUI.AddDialog.body.label.make"),
                model: t("web.flags.FlagsUI.AddDialog.body.label.model"),
                serial_number: t(
                  "web.flags.FlagsUI.AddDialog.body.label.serial_number",
                ),
                installed_on: t(
                  "web.flags.FlagsUI.AddDialog.body.label.installed_on",
                ),
              }[field];
              const update = (next: string) =>
                dispatchPlate({
                  kind: "edit",
                  update: (draft) => ({
                    ...draft,
                    nameplate: { ...draft.nameplate, [field]: next },
                  }),
                });
              return (
                <Row
                  key={field}
                  {...(key ? fieldCaption(label, key) : { label })}
                  error={check.problems[field]}
                >
                  {(control) =>
                    key ? (
                      <input
                        {...control}
                        {...pairField(key, field)}
                        value={plate.draft.nameplate[field]}
                        onChange={(event) => update(event.target.value)}
                      />
                    ) : (
                      <DateField
                        {...control}
                        value={plate.draft.nameplate[field]}
                        onChange={(event) => update(event.target.value)}
                        onBlur={leave(field)}
                      />
                    )
                  }
                </Row>
              );
            })}
            {type?.fields.map((field) => {
              const key = `field:${field.id}` as const;
              const options =
                field.kind === "boolean"
                  ? [
                      {
                        id: "true",
                        label: t(
                          "web.flags.FlagsUI.AddDialog.body.options.label",
                        ),
                      },
                      {
                        id: "false",
                        label: t(
                          "web.flags.FlagsUI.AddDialog.body.options.label.2",
                        ),
                      },
                    ]
                  : field.options?.filter((choice) => !choice.removed);
              const value = plate.draft.fields[field.id] ?? "";
              const update = (next: string) =>
                dispatchPlate({
                  kind: "edit",
                  update: (draft) => ({
                    ...draft,
                    fields: { ...draft.fields, [field.id]: next },
                  }),
                });
              return (
                <Row
                  key={field.id}
                  {...fieldCaption(field.name, key)}
                  error={check.problems[field.id]}
                >
                  {(control) =>
                    options ? (
                      <Select
                        {...control}
                        {...pairField(key, field.id)}
                        value={value}
                        onChange={(event) => update(event.target.value)}
                      >
                        <option value="">{assetsCopy.noType}</option>
                        {options.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    ) : field.kind === "date" ? (
                      <DateField
                        {...control}
                        {...pairField(key, field.id)}
                        className={fieldState(
                          pairField(key, field.id).className,
                        )}
                        value={value}
                        onChange={(event) => update(event.target.value)}
                      />
                    ) : (
                      <UnitInput
                        {...control}
                        {...pairField(key, field.id)}
                        unit={field.unit}
                        inputMode={
                          field.kind === "number" ? "decimal" : undefined
                        }
                        value={value}
                        onChange={(event) => update(event.target.value)}
                      />
                    )
                  }
                </Row>
              );
            })}
            {alsoOnPlate.length ? (
              <div className="plate-card">
                <p className="plate-card-title">{plateWords.alsoTitle}</p>
                <p>{alsoOnPlate.join(" · ")}</p>
              </div>
            ) : null}
            <Row label={assetsCopy.state}>
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={state}
                  onChange={(e) => {
                    if (isAssetState(e.target.value)) setState(e.target.value);
                  }}
                >
                  {creatableAssetStates.map((s) => (
                    <option key={s} value={s}>
                      {assetStateLabels[s]}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
            <Row
              label={words.location}
              help={words.wherePut(flag.raised_by_name)}
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={location}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    setParent(
                      parentChoice(
                        site.assets,
                        suggestedParent(flag, e.target.value, site.assets),
                      ),
                    );
                  }}
                >
                  {site.places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {[p.code, p.name].filter(Boolean).join(" ")}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
            <Row
              label={words.parent}
              help={parent ? words.parentFromFlag : undefined}
              error={check.problems.parent}
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={parent?.id ?? ""}
                  onChange={(e) =>
                    setParent(parentChoice(parents, e.target.value || null))
                  }
                >
                  <option value="">{words.parentNone}</option>
                  {parent && parentGone ? (
                    <option value={parent.id}>{parent.label}</option>
                  ) : null}
                  {parents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {assetLabel(a)}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
            {flag.photo_id ? (
              <Checkbox isSelected={keepPhoto} onChange={setKeepPhoto}>
                {words.keepPhoto}
              </Checkbox>
            ) : null}
            <p className="flg-muted">{words.addNote}</p>
          </div>
        </div>
      }
      note={problem ?? words.addFooter(flag.raised_by_name)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !site.online || panel.kind === "reading"}
            aria-busy={busy || undefined}
          >
            {marked.size ? plateWords.confirm : words.addAsset}
          </button>
        </>
      }
    />
  );
}

const NO_ASSET_FLAGS: AssetFlagsView = { flags: [], kept_photos: [] };

/**
 * An asset's flags in its rail: the photo kept on it, for every reader, and
 * who flagged it, for its raiser and handlers (rule 9).
 */
export function AssetFlagsCard({
  load,
  timeZone,
  onOpenFlag,
}: {
  load: (onLoaded: (view: AssetFlagsView) => void) => () => void;
  timeZone: string;
  /** Opens a flag's detail; each listed flag is one this person may see. */
  onOpenFlag: (flag: Flag) => void;
}): ReactNode {
  const [view, setView] = useState<AssetFlagsView>(NO_ASSET_FLAGS);
  useEffect(() => load(setView), [load]);
  const { flags, kept_photos } = view;
  if (flags.length === 0 && kept_photos.length === 0) return null;
  return (
    <section className="lbl-card flg-asset-card" aria-label={words.assetFlags}>
      <header className="lbl-card-head">
        <h3>{words.assetFlags}</h3>
      </header>
      {kept_photos.map((kept) => (
        <img
          key={kept}
          className="flg-photo"
          src={flagPhotoUrl(kept)}
          alt={words.keptPhotoAlt}
        />
      ))}
      <ul className="flg-asset-list">
        {flags.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              className="flg-link"
              onClick={() => onOpenFlag(f)}
            >
              <Icon id="flag" size={12} />
              {words.assetFlagLine(f.raised_by_name, f.added_new)}
              {f.handled_at ? (
                <span className="flg-muted">
                  {" "}
                  · {when(f.handled_at, timeZone)}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
