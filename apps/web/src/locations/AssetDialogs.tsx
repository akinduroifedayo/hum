import { t } from "@hum/i18n/web";
import {
  type AssetCommand,
  type AssetMoveTarget,
  type AssetRow,
  assetReasonProblem,
  assetStateLabels,
  criticalityLevel,
  type LiveAssetState,
  liveAssetStates,
  moveTargets,
  placeName,
  retirePlan,
  sameAnswers,
} from "@hum/session";
import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { keepArrowKeys, RadioChoice, RadioGroup } from "@/radio.tsx";
import { commandProblem } from "../asset-lifecycle-model.ts";
import {
  CriticalityInstrument,
  Modal,
  Row,
} from "../asset-types/TypeDialogs.tsx";
import { completeAnswers, type DraftAnswers } from "../asset-types-model.ts";
import { criticalityCopy, lifecycleCopy as words } from "../assets-copy.ts";
import { draftOrigin, scoreInfo } from "../criticality-model.ts";
import { labelsCopy as labelWords } from "../labels-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import { stateIcon } from "./AssetStatePill.tsx";
import type { Assets } from "./useAssets.ts";

export function AssetDialogs({
  assets,
  notify,
}: {
  assets: Assets;
  notify: (text: string, done?: boolean) => void;
}) {
  const { dialog } = assets;
  const asset = dialog ? assets.tree.get(dialog.id) : undefined;
  if (!dialog || !asset) return null;
  const key = `${dialog.kind}:${asset.id}`;
  const shared = { asset, assets, notify };
  switch (dialog.kind) {
    case "state":
      return <StateDialog key={key} {...shared} />;
    case "move":
      return <MoveAssetDialog key={key} {...shared} />;
    case "retire":
      return <RetireDialog key={key} {...shared} />;
    case "restore":
      return <RestoreDialog key={key} {...shared} />;
    case "score":
      return <ScoreDialog key={key} {...shared} />;
  }
}

interface DialogProps {
  asset: AssetRow;
  assets: Assets;
  notify: (text: string, done?: boolean) => void;
}

/** Sends the command once at a time; a refusal stays in the dialog as words. */
function useSend({ asset, assets, notify }: DialogProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const send = async (command: AssetCommand, done: string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const result = await assets.runCommand(asset.id, command);
    sending.current = false;
    setBusy(false);
    if (!result) return;
    if (result.ok) {
      assets.closeDialog();
      notify(done, true);
    } else setProblem(commandProblem(result.error, command.kind));
  };
  return { busy, problem, send };
}

function ReasonField({
  value,
  onChange,
  required,
  error,
  help,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  required: boolean;
  error: string | null;
  help?: string;
  disabled: boolean;
}) {
  return (
    <Row
      label={required ? words.reason : words.reasonOptional}
      help={help}
      error={error}
    >
      {(control) => (
        <textarea
          {...control}
          className="hum-input at-input asset-reason"
          value={value}
          required={required}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Row>
  );
}

function reasonError(text: string, required: boolean): string | null {
  const problem = assetReasonProblem(text, required);
  return problem === "blank"
    ? words.reasonBlank
    : problem === "too_long"
      ? words.reasonLong
      : null;
}

function StateDialog(props: DialogProps) {
  const { asset, assets } = props;
  const { busy, problem, send } = useSend(props);
  const [to, setTo] = useState<LiveAssetState | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const from = asset.state === "retired" ? null : asset.state;
  const legendId = useId();
  const error = tried ? reasonError(reason, false) : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!from || !to || to === from || reasonError(reason, false)) return;
    void send(
      { kind: "state", from, to, reason: reason.trim() || null },
      words.stateSaved(asset.name, assetStateLabels[to]),
    );
  };
  return (
    <Modal
      width={520}
      title={words.changeState}
      intro={asset.name}
      busy={busy}
      onClose={assets.closeDialog}
      onSubmit={onSubmit}
      body={
        <>
          <RadioGroup
            aria-labelledby={`${legendId}-state`}
            name="asset-state"
            value={to ?? from}
            onChange={(state) => setTo(state as LiveAssetState)}
            isDisabled={busy}
            optionsClassName=""
          >
            <fieldset
              className="asset-choices asset-state-choices"
              disabled={busy}
            >
              <legend id={`${legendId}-state`} className="sr-only">
                {words.changeState}
              </legend>
              {liveAssetStates.map((state) => (
                <RadioChoice
                  key={state}
                  className={`asset-choice${(to ?? from) === state ? " is-chosen" : ""}`}
                  value={state}
                >
                  <Icon id={stateIcon[state]} size={16} />
                  <span>
                    <span className="asset-choice-title">
                      {assetStateLabels[state]}
                      {state === from ? (
                        <span className="at-tag">{words.now}</span>
                      ) : null}
                    </span>
                    <span className="at-help">{words.stateHelp[state]}</span>
                  </span>
                  {(to ?? from) === state ? (
                    <Icon id="check" size={16} />
                  ) : null}
                </RadioChoice>
              ))}
              {assets.mayRetire ? (
                <button
                  type="button"
                  className="asset-choice is-retire"
                  onClick={() => assets.openDialog("retire")}
                  onKeyDown={keepArrowKeys}
                >
                  <Icon id={stateIcon.retired} size={16} />
                  <span>
                    <span className="asset-choice-title">
                      {words.retireRow}
                    </span>
                    <span className="at-help">{words.retireRowHelp}</span>
                  </span>
                  <Icon id="chevron-right" size={14} />
                </button>
              ) : (
                <p className="at-help">{words.retireOnlyManagers}</p>
              )}
            </fieldset>
          </RadioGroup>
          <ReasonField
            value={reason}
            onChange={setReason}
            required={false}
            error={error}
            help={words.reasonHelp}
            disabled={busy}
          />
        </>
      }
      note={problem ?? words.stateNote}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={assets.closeDialog}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !to || to === from}
          >
            {busy ? words.saving : words.saveState}
          </button>
        </>
      }
    />
  );
}

function MoveAssetDialog(props: DialogProps) {
  const { asset, assets } = props;
  const { busy, problem, send } = useSend(props);
  const [query, setQuery] = useState("");
  const findRef = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<AssetMoveTarget | null>(null);
  const legendId = useId();
  const targets = useMemo(
    () => moveTargets(assets.tree, asset, query),
    [assets.tree, asset, query],
  );
  const from = { location_id: asset.location_id, parent_id: asset.parent_id };
  const fromName = placeName(assets.tree, from);
  const directChildren = assets.tree.children(asset.id).length;
  const carried = assets.tree.countBelow(asset.id);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!choice || choice.here) return;
    void send(
      { kind: "move", from, to: choice.place },
      words.moved(asset.name, choice.name),
    );
  };
  return (
    <Modal
      width={520}
      title={words.moveTitle(asset.name)}
      intro={words.moveHistory(
        asset.name,
        fromName,
        choice?.name ?? t("web.locations.AssetDialogs.MoveAssetDialog.intro"),
      )}
      busy={busy}
      onClose={assets.closeDialog}
      onSubmit={onSubmit}
      body={
        <>
          <div className="tray-filter loc-move-find">
            <Icon id="search" size={14} />
            <input
              ref={findRef}
              type="search"
              className="hum-input"
              aria-label={words.findPlace}
              placeholder={words.findPlace}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <RadioGroup
            aria-labelledby={`${legendId}-to`}
            name="asset-move"
            value={choice?.id ?? null}
            onChange={(id) =>
              setChoice(targets.find((target) => target.id === id) ?? null)
            }
            isDisabled={busy}
            optionsClassName=""
          >
            <fieldset className="asset-move-list" disabled={busy}>
              <legend id={`${legendId}-to`} className="sr-only">
                {words.to}
              </legend>
              {targets.length === 0 ? (
                <div className="loc-move-none">
                  <p>{words.noPlaces}</p>
                  {query.trim() !== "" ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => {
                        setQuery("");
                        findRef.current?.focus();
                      }}
                      onKeyDown={keepArrowKeys}
                    >
                      {words.resetSearch}
                    </button>
                  ) : null}
                </div>
              ) : (
                targets.map((target) => (
                  <RadioChoice
                    key={target.id}
                    className={`asset-move-row${choice?.id === target.id ? " is-chosen" : ""}`}
                    style={{
                      paddingInlineStart: `min(${8 + target.depth * 16}px, 24%)`,
                    }}
                    value={target.id}
                    isDisabled={target.here}
                  >
                    <Icon
                      id={target.kind === "location" ? "pin" : "cube"}
                      size={14}
                    />
                    <span className="loc-code">{target.code}</span>
                    <span className="asset-move-name">{target.name}</span>
                    {target.here ? (
                      <span className="at-tag">{words.hereNow}</span>
                    ) : null}
                  </RadioChoice>
                ))
              )}
            </fieldset>
          </RadioGroup>
          {choice && !choice.here ? (
            <dl className="asset-move-preview">
              <div>
                <dt>{words.from}</dt>
                <dd>{fromName}</dd>
              </div>
              <div>
                <dt>{words.to}</dt>
                <dd>{choice.name}</dd>
              </div>
            </dl>
          ) : null}
        </>
      }
      note={
        problem ??
        (carried > 0 ? words.moveChildren(directChildren, carried) : null)
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={assets.closeDialog}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !choice || choice.here}
          >
            {busy ? words.saving : words.moveHere}
          </button>
        </>
      }
    />
  );
}

function RetireDialog(props: DialogProps) {
  const { asset, assets } = props;
  const { busy, problem, send } = useSend(props);
  const [children, setChildren] = useState<"move_up" | "retire">("move_up");
  const legendId = useId();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const plan = retirePlan(assets.tree.children, asset.id);
  const place = placeName(assets.tree, {
    location_id: asset.location_id,
    parent_id: asset.parent_id,
  });
  const error = tried ? reasonError(reason, true) : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (reasonError(reason, true)) return;
    void send(
      {
        kind: "retire",
        reason,
        children,
        child_ids: plan.children.map((a) => a.id),
      },
      words.retired(asset.name),
    );
  };
  return (
    <Modal
      width={520}
      title={words.retireTitle(asset.name)}
      intro={words.retireIntro(asset.name)}
      busy={busy}
      onClose={assets.closeDialog}
      onSubmit={onSubmit}
      body={
        <>
          {plan.children.length > 0 ? (
            <>
              <section className="asset-retire-children">
                <h3 className="hum-label">
                  {words.itsChildren(plan.children.length)}
                </h3>
                <ul>
                  {plan.children.map((child) => (
                    <li key={child.id}>
                      <span className="loc-code">{child.code}</span>{" "}
                      {child.name}
                    </li>
                  ))}
                </ul>
              </section>
              <RadioGroup
                aria-labelledby={`${legendId}-children`}
                name="retire-children"
                value={children}
                onChange={(next) => setChildren(next as "move_up" | "retire")}
                isDisabled={busy}
                optionsClassName=""
              >
                <fieldset
                  role="presentation"
                  className="asset-choices"
                  disabled={busy}
                >
                  <legend id={`${legendId}-children`} className="hum-label">
                    {words.childrenChoice}
                  </legend>
                  <RadioChoice
                    className={`asset-choice${children === "move_up" ? " is-chosen" : ""}`}
                    value="move_up"
                  >
                    <span>
                      <span className="asset-choice-title">
                        {words.moveUp(place)}
                        <span className="at-tag">{words.defaultTag}</span>
                      </span>
                      <span className="at-help">{words.moveUpHelp(place)}</span>
                    </span>
                  </RadioChoice>
                  <RadioChoice
                    className={`asset-choice${children === "retire" ? " is-chosen" : ""}`}
                    value="retire"
                  >
                    <span>
                      <span className="asset-choice-title">
                        {words.retireToo}
                      </span>
                      <span className="at-help">
                        {words.retireTooHelp(
                          asset.name,
                          plan.children.length,
                          plan.inUseBelow,
                        )}
                      </span>
                    </span>
                  </RadioChoice>
                </fieldset>
              </RadioGroup>
            </>
          ) : null}
          <ReasonField
            value={reason}
            onChange={setReason}
            required
            error={error}
            disabled={busy}
          />
          <p className="at-help">{words.lateEntries}</p>
        </>
      }
      note={problem}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={assets.closeDialog}
          >
            {words.keepInUse}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy}
          >
            {busy ? words.saving : words.retireAsset}
          </button>
        </>
      }
    />
  );
}

function RestoreDialog(props: DialogProps) {
  const { asset, assets } = props;
  const { busy, problem, send } = useSend(props);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const parent = asset.parent_id ? assets.tree.get(asset.parent_id) : undefined;
  const parentRetired = parent?.state === "retired";
  const error = tried ? reasonError(reason, true) : null;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (parentRetired || reasonError(reason, true)) return;
    void send({ kind: "restore", reason }, words.restored(asset.name));
  };
  return (
    <Modal
      width={480}
      title={words.restoreTitle(asset.name)}
      intro={words.restoreIntro(asset.name)}
      busy={busy}
      onClose={assets.closeDialog}
      onSubmit={onSubmit}
      body={
        <>
          {parent && parentRetired ? (
            <div className="at-impact is-amber" role="alert">
              <Icon id="info" size={16} />
              <div>
                <p>{words.restoreParentFirst(parent.name)}</p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => assets.openAsset(parent)}
                >
                  {words.openParent(parent.name)}
                </button>
              </div>
            </div>
          ) : null}
          <Row label={words.restoreTo} help={words.restoreToHelp}>
            {(control) => (
              <div className="at-locked">
                <input
                  {...control}
                  className="hum-input"
                  value={assetStateLabels.in_storage}
                  readOnly
                />
              </div>
            )}
          </Row>
          <ReasonField
            value={reason}
            onChange={setReason}
            required
            error={error}
            disabled={busy || parentRetired}
          />
        </>
      }
      note={problem ?? words.restoreNote}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={assets.closeDialog}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || parentRetired}
          >
            {busy ? words.saving : words.restoreAsset}
          </button>
        </>
      }
    />
  );
}

function ScoreDialog(props: DialogProps) {
  const { asset, assets } = props;
  const shown = assets.activeDetail;
  const detail = shown?.ok && shown.value.id === asset.id ? shown.value : null;
  const { busy, problem, send } = useSend(props);
  const [original] = useState(() => detail);
  const [answers, setAnswers] = useState<DraftAnswers>(() => ({
    ...(original?.criticality ?? {}),
  }));
  const [tried, setTried] = useState(false);
  if (!detail || !original) return null;
  const stale = !sameAnswers(detail.criticality, original.criticality);
  const complete = completeAnswers(answers);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!complete || stale) return;
    void send(
      { kind: "score", from: original.criticality, to: complete },
      criticalityCopy.saved(asset.name, criticalityLevel(complete) ?? ""),
    );
  };
  const info = scoreInfo(asset.name, original, assets.timeZone);
  return (
    <Modal
      width={560}
      title={criticalityCopy.scoreTitle(asset.name)}
      intro={criticalityCopy.intro}
      busy={busy}
      onClose={assets.closeDialog}
      onSubmit={onSubmit}
      body={
        <div className="asset-score-questions">
          <CriticalityInstrument
            answers={answers}
            onAnswer={(q, n) => setAnswers((a) => ({ ...a, [q]: n }))}
            busy={busy}
            tried={tried}
            levelTitle={criticalityCopy.levelTitle}
            info={
              info ? (
                <p className="asset-score-info">
                  <Icon id="info" size={14} />
                  {info}
                </p>
              ) : null
            }
            origin={(q) => draftOrigin(original, answers, q, assets.personName)}
          />
        </div>
      }
      note={
        stale ? criticalityCopy.scoredFirst : (problem ?? criticalityCopy.foot)
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={assets.closeDialog}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || stale}
          >
            {busy ? words.saving : criticalityCopy.save}
          </button>
        </>
      }
    />
  );
}

/**
 * The asset's `⋯` actions: the header actions that moved in at this width,
 * then Edit code, Move, Change state, Score criticality and Retire. It opens
 * ending at the button's trailing edge; the Menu part places, keys and
 * dismisses it, and returns focus to the button before a row runs.
 */
export function AssetActions({
  asset,
  assets,
  onEditCode,
  moved = [],
}: {
  asset: AssetRow;
  assets: Assets;
  onEditCode?: () => void;
  moved?: readonly { label: string; icon: IconId; run: () => void }[];
}) {
  const items: { label: string; icon: IconId; kind: AssetCommand["kind"] }[] =
    [];
  if (assets.mayMove)
    items.push(
      { label: words.move, icon: "move", kind: "move" },
      { label: words.changeState, icon: "power", kind: "state" },
    );
  if (assets.mayScore)
    items.push({
      label: criticalityCopy.scoreCriticality,
      icon: "bars",
      kind: "score",
    });
  if (assets.mayRetire && asset.state !== "retired")
    items.push({ label: words.retire, icon: "archive", kind: "retire" });
  if (items.length === 0 && !onEditCode && moved.length === 0) return null;
  return (
    <div className="asset-actions">
      <MenuTrigger>
        <button
          type="button"
          className="hum-btn hum-btn--secondary asset-more"
          aria-label={words.more}
        >
          <Icon id="more" size={16} />
        </button>
        <Menu placement="bottom end" aria-label={words.more}>
          {moved.map((item) => (
            <MenuItem
              key={`moved-${item.label}`}
              id={`moved-${item.label}`}
              icon={item.icon}
              onAction={item.run}
            >
              {item.label}
            </MenuItem>
          ))}
          {onEditCode ? (
            <MenuItem id="edit-code" icon="pencil" onAction={onEditCode}>
              {labelWords.editCode}
            </MenuItem>
          ) : null}
          {items.map((item) => (
            <MenuItem
              key={item.kind}
              id={item.kind}
              icon={item.icon}
              onAction={() => assets.openDialog(item.kind)}
            >
              {item.label}
            </MenuItem>
          ))}
        </Menu>
      </MenuTrigger>
    </div>
  );
}
