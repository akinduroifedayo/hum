import { t } from "@hum/i18n/session";
import {
  chargedAfterReturn,
  movementAmount,
  movementMoney,
  type PartCostScope,
  type PartIssueList,
  type PartIssueView,
  type PartMovement,
  type PartSummary,
  partIssueInput,
  partReturnInput,
  partsCountForCloseOut,
  showsPartIssueNoCost,
  spokenText,
  stepStockQuantity,
  stockDifference,
  stockQuantity,
} from "@hum/session";
import { nextPhoneSizes, nextPhoneType, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newDeviceId } from "../auth/device-id.ts";
import { PrimaryButton, TextButton } from "../auth/ui";
import { ScanScreen } from "../labels/ScanScreen";
import { HumText, useShell, useShellStatus } from "../shell/ui";
import { Panel } from "../work-orders/next/kit";
import {
  ChoiceCard,
  ChoiceRow,
  StepBones,
  StepButton,
  StepNote,
} from "../work-orders/next/steps-kit";
import type { PartsApi } from "./api.ts";
import type { PhonePartIssuesApi } from "./part-issue-api.ts";
import type {
  PhoneMovementIntent,
  QueuedPartIssue,
} from "./part-issue-queue.ts";
import { PhoneSerialRepair } from "./SerialRepair.tsx";

type ReturnCandidate = PartIssueView | QueuedPartIssue;

type Option = { id: string; name: string };
export interface PhonePartIssueAccess {
  siteId: string;
  api: PartsApi;
  revision: number;
}
export interface PartIssueJob {
  id: string;
  code: string;
  assetName?: string | undefined;
  route: boolean;
  checkpoints: readonly Option[];
}

type CatalogueItem = Pick<
  PartSummary,
  | "name"
  | "code"
  | "id"
  | "site_id"
  | "stock_unit"
  | "storerooms"
  | "tracks_serial_spares"
>;
const emptyCatalogue: readonly CatalogueItem[] = [];

export function PhonePartCost({
  movement,
  site,
  scope,
  online,
  revision = 0,
}: {
  movement: PhonePartIssuesApi;
  site: string;
  scope: PartCostScope;
  online: boolean;
  revision?: number;
}) {
  const { colors } = useShell();
  const status = useShellStatus();
  const [cost, setCost] = useState<string | null>(null);
  const work = "work_order_id" in scope ? scope.work_order_id : null;
  const asset = "asset_id" in scope ? scope.asset_id : null;
  const location = "location_id" in scope ? scope.location_id : "";
  const key = `${site}/${work ?? asset ?? location}`;
  const [loaded, setLoaded] = useState("");
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    void movement
      .cost(
        site,
        work
          ? { work_order_id: work }
          : asset
            ? { asset_id: asset }
            : { location_id: location },
        controller.signal,
      )
      .then((answer) => {
        if (controller.signal.aborted) return;
        setLoaded(key);
        setCost(
          answer.kind === "ok"
            ? movementMoney(answer.value.currency, answer.value.parts_cost)
            : null,
        );
      });
    return () => controller.abort();
  }, [
    online,
    movement,
    site,
    key,
    work,
    asset,
    location,
    status.sync.kind,
    revision,
  ]);
  return online && key === loaded && cost !== null ? (
    <HumText type="body" color={colors.textSecondary}>
      {t(work ? "session.part-issue.workOrderCost" : "session.part-issue.cost")}{" "}
      · {cost}
    </HumText>
  ) : null;
}

export function PhonePartIssues({
  access,
  online,
  mayIssue,
  mayReturn,
  job,
  part,
  currentCatalogue = emptyCatalogue,
  jobAssets,
  timeZone,
  onCataloguePresence,
  onStockChanged,
}: {
  access: PhonePartIssueAccess;
  online: boolean;
  mayIssue: boolean;
  mayReturn: boolean;
  job?: PartIssueJob;
  part?: PartSummary;
  currentCatalogue?: readonly CatalogueItem[] | undefined;
  jobAssets?: readonly Option[];
  timeZone: string;
  onCataloguePresence?: (hasParts: boolean) => void;
  onStockChanged?: (part: PartSummary) => void;
}) {
  const { api, siteId, revision } = access;
  const movement = api.movements;
  const { colors, look } = useShell();
  const next = look === "next";
  const status = useShellStatus();
  const [catalogue, setCatalogue] = useState<readonly CatalogueItem[]>([]);
  const [readout, setReadout] = useState<PartIssueList | null>(null);
  const serverIssues = readout?.issues ?? null;
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [open, setOpen] = useState<"issue" | ReturnCandidate | null>(null);
  const [writes, setWrites] = useState(0);
  const stockChanged = useRef(onStockChanged);
  stockChanged.current = onStockChanged;
  const previousMoves = useRef<string | null>(null);
  const jobId = job?.id;
  const partId = part?.id;
  const scope = {
    ...(jobId ? { work_order_id: jobId } : {}),
    ...(partId ? { part_id: partId } : {}),
  };
  const snapshot = movement?.snapshot(siteId, scope);
  const local = snapshot?.issues ?? [];
  const pending = snapshot?.pending ?? [];
  const issues = online ? (serverIssues ?? (failed ? [] : local)) : local;
  const hasParts =
    issues.some(partsCountForCloseOut) ||
    pending.some(({ issueId }) => issueId === null);
  useEffect(() => {
    onCataloguePresence?.(hasParts);
  }, [hasParts, onCataloguePresence]);

  useEffect(() => {
    if (!movement || !online) return;
    const control = new AbortController();
    setFailed(false);
    void movement
      .list(
        siteId,
        {
          ...(jobId ? { work_order_id: jobId } : {}),
          ...(partId ? { part_id: partId } : {}),
        },
        control.signal,
      )
      .then((answer) => {
        if (control.signal.aborted) return;
        if (answer.kind === "ok") {
          setReadout(answer.value);
          const next = JSON.stringify(
            answer.value.issues.map(({ id, returned_quantity, pending }) => [
              id,
              returned_quantity,
              pending,
            ]),
          );
          const changed =
            previousMoves.current !== null && previousMoves.current !== next;
          previousMoves.current = next;
          if (changed && partId)
            void api.detail(siteId, partId).then((fresh) => {
              if (!control.signal.aborted && fresh.kind === "ok")
                stockChanged.current?.(fresh.value.part);
            });
        } else {
          setReadout(null);
          setFailed(true);
        }
      });
    if (!partId)
      void api.listParts(siteId).then((answer) => {
        if (!control.signal.aborted && answer.kind === "ok")
          setCatalogue(answer.value.parts);
      });
    return () => control.abort();
  }, [
    movement,
    api,
    siteId,
    jobId,
    partId,
    online,
    status.sync.kind,
    retry,
    revision,
  ]);

  if (!movement) return null;
  const choices = catalogue.length ? catalogue : currentCatalogue;
  const partFor = (issue: PartIssueView) =>
    part?.id === issue.part_id
      ? part
      : choices.find(({ id }) => id === issue.part_id);
  const partForQueued = (issue: QueuedPartIssue) =>
    part?.storerooms.some((room) =>
      room.bins.some((bin) => bin.id === issue.part_bin_id),
    )
      ? part
      : choices.find((item) =>
          item.storerooms.some((room) =>
            room.bins.some((bin) => bin.id === issue.part_bin_id),
          ),
        );
  const candidatePart = (issue: ReturnCandidate) =>
    "part_id" in issue ? partFor(issue) : partForQueued(issue);
  const allowedReturn = (issue: PartIssueView) =>
    mayReturn &&
    !issue.serial_number &&
    !issue.pending &&
    issue.remaining_quantity > 0 &&
    !pending.some(({ issueId }) => issueId === issue.id);
  const issueRows = issues.map((issue) => {
    const item = partFor(issue);
    return (
      <View key={issue.id} style={next ? styles.nextIssue : styles.stack}>
        <View style={styles.usedLine}>
          <HumText
            type="row-title"
            color={colors.textPrimary}
            style={styles.usedName}
          >
            {item?.name ?? t("session.part-issue.unavailable")}
          </HumText>
          <HumText
            type="row-title"
            color={colors.textPrimary}
            style={styles.amount}
          >
            {movementAmount(issue.remaining_quantity, item?.stock_unit ?? "")}
          </HumText>
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {issueDate(issue, timeZone)}
          {issue.serial_number && ` · ${issue.serial_number}`}
        </HumText>
        {showsPartIssueNoCost(issue) && (
          <HumText type="meta" color={colors.textSecondary}>
            {t("session.part-issue.noCost")}
          </HumText>
        )}
        {issue.pending && (
          <HumText type="meta" color={colors.amberText}>
            {t("session.part-issue.pending")}
          </HumText>
        )}
        {issue.counted_in_id && issue.variance !== undefined && (
          <HumText type="meta" color={colors.textSecondary}>
            {t("session.part-issue.countVarianceOffset")} ·{" "}
            {movementMoney(issue.currency, issue.variance)}
          </HumText>
        )}
        {issue.returned_quantity > 0 && item && (
          <PhoneReturnHistory
            key={issue.returned_quantity}
            movement={movement}
            site={siteId}
            issue={issue.id}
            unit={item.stock_unit}
            timeZone={timeZone}
            online={online}
            local={
              snapshot?.returns.filter((row) => row.issue_id === issue.id) ?? []
            }
          />
        )}
        {item && allowedReturn(issue) && (
          <TextButton
            align="start"
            label={t("session.part-issue.return")}
            onPress={() => setOpen(issue)}
          />
        )}
      </View>
    );
  });
  const offlineLine =
    choices.length === 0 && local.length === 0 && !part
      ? t("session.part-issue.offline")
      : t("session.part-issue.cached");
  return (
    <View style={styles.stack}>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {t("session.part-issue.used")}
      </HumText>
      {part?.storerooms.some((room) =>
        room.bins.some(
          (bin) => (movement.onHand(siteId, bin.id) ?? bin.on_hand) < 0,
        ),
      ) &&
        (next ? (
          <StepNote icon="warning" color={colors.amberText}>
            {t("session.part-issue.count")}
          </StepNote>
        ) : (
          <HumText type="body" color={colors.amberText}>
            {t("session.part-issue.count")}
          </HumText>
        ))}
      {job && (
        <PhonePartCost
          movement={movement}
          site={siteId}
          scope={{ work_order_id: job.id }}
          online={online}
          revision={revision}
        />
      )}
      {mayIssue && next ? (
        <StepButton
          label={t("session.part-issue.issue")}
          onPress={() => setOpen("issue")}
        />
      ) : null}
      {mayIssue && !next && (
        <PrimaryButton
          tone="secondary"
          label={t("session.part-issue.issue")}
          onPress={() => setOpen("issue")}
        />
      )}
      {!online && next ? (
        <StepNote icon="no-connection">{offlineLine}</StepNote>
      ) : null}
      {!online && !next && (
        <HumText type="meta" color={colors.textSecondary}>
          {offlineLine}
        </HumText>
      )}
      {failed && online && next ? (
        <View style={styles.stack}>
          <StepNote icon="alert">{t("session.part-issue.loadFailed")}</StepNote>
          <StepButton
            label={t("session.part-issue.retry")}
            onPress={() => setRetry((value) => value + 1)}
          />
        </View>
      ) : null}
      {failed && online && !next ? (
        <View>
          <HumText type="body" color={colors.textSecondary}>
            {t("session.part-issue.loadFailed")}
          </HumText>
          <TextButton
            align="start"
            label={t("session.part-issue.retry")}
            onPress={() => setRetry((value) => value + 1)}
          />
        </View>
      ) : null}
      {online &&
      !failed &&
      serverIssues === null &&
      issues.length === 0 &&
      next ? (
        <StepBones label={t("session.part-issue.loading")} rows={2} />
      ) : online && !failed && serverIssues === null && issues.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("session.part-issue.loading")}
        </HumText>
      ) : issues.length === 0 && pending.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("session.part-issue.none")}
        </HumText>
      ) : null}
      {pending.map((entry) =>
        next ? (
          <StepNote key={entry.id} icon="clock">
            {[
              t("session.part-issue.pending"),
              t(
                entry.issueId
                  ? "session.part-issue.return"
                  : "session.part-issue.issue",
              ),
              entry.quantity,
              entry.serial,
            ]
              .filter(Boolean)
              .join(" · ")}
          </StepNote>
        ) : (
          <HumText key={entry.id} type="body" color={colors.textSecondary}>
            {t("session.part-issue.pending")} ·{" "}
            {t(
              entry.issueId
                ? "session.part-issue.return"
                : "session.part-issue.issue",
            )}{" "}
            · {entry.quantity}
            {entry.serial && ` · ${entry.serial}`}
          </HumText>
        ),
      )}
      {mayReturn &&
        snapshot?.queuedIssues.map((issue) =>
          !issue.serial_number &&
          !pending.some(({ issueId }) => issueId === issue.id) &&
          candidatePart(issue) ? (
            <TextButton
              key={issue.id}
              align="start"
              label={`${t("session.part-issue.return")} · ${candidatePart(issue)?.name}`}
              onPress={() => setOpen(issue)}
            />
          ) : null,
        )}
      {next && issues.length ? <Panel>{issueRows}</Panel> : issueRows}
      {mayReturn &&
        issues.length > 0 &&
        issues.every(({ remaining_quantity }) => remaining_quantity <= 0) && (
          <HumText type="body" color={colors.textSecondary}>
            {t("session.part-issue.noReturns")}
          </HumText>
        )}
      {online && readout?.closeout && readout.closeout.catalogue.length > 0 && (
        <View style={styles.stack}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("session.part-issue.reconciled")}
          </HumText>
          {readout.closeout.catalogue.map((row) => (
            <HumText
              key={`${row.part_id}/${row.asset_id}`}
              type="body"
              color={colors.textPrimary}
            >
              {t("session.part-issue.typedQuantity", {
                name: row.name,
                quantity: row.quantity,
              })}
            </HumText>
          ))}
          {readout.closeout.typed.length > 0 && (
            <>
              <HumText type="row-title" color={colors.textPrimary}>
                {t("session.part-issue.typedAdditional")}
              </HumText>
              {readout.closeout.typed.map((row, index) => (
                <HumText
                  key={`${row.name}/${row.asset_id}/${index}`}
                  type="body"
                  color={colors.textPrimary}
                >
                  {t("session.part-issue.typedQuantity", {
                    name: row.name,
                    quantity: row.quantity,
                  })}
                </HumText>
              ))}
            </>
          )}
          <HumText type="meta" color={colors.textSecondary}>
            {t("session.part-issue.typedHistory")}
          </HumText>
        </View>
      )}
      {job && (
        <PhoneSerialRepair
          key={`${siteId}/${job.id}`}
          api={api}
          site={siteId}
          order={job.id}
          code={job.code}
          online={online}
          revision={revision}
        />
      )}
      {open && (open === "issue" ? mayIssue : mayReturn) && (
        <MovementSheet
          key={open === "issue" ? "issue" : open.id}
          api={api}
          movement={movement}
          site={siteId}
          online={online}
          job={job}
          timeZone={timeZone}
          part={open === "issue" ? part : candidatePart(open)}
          original={
            open === "issue"
              ? undefined
              : (issues.find(({ id }) => open.id === id) ?? open)
          }
          choices={choices}
          jobAssets={jobAssets}
          syncRevision={revision + writes}
          onClose={() => setOpen(null)}
          onQueued={() => {
            setOpen(null);
            setWrites((value) => value + 1);
          }}
        />
      )}
    </View>
  );
}

function PhoneReturnHistory({
  movement,
  site,
  issue,
  unit,
  timeZone,
  online,
  local,
}: {
  movement: PhonePartIssuesApi;
  site: string;
  issue: string;
  unit: string;
  timeZone: string;
  online: boolean;
  local: readonly PartMovement[];
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<readonly PartMovement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open || !online) return;
    const control = new AbortController();
    setFailed(false);
    void movement.detail(site, issue, control.signal).then((answer) => {
      if (control.signal.aborted) return;
      if (answer.kind === "ok") setRows(answer.value.returns);
      else {
        setRows(null);
        setFailed(true);
      }
    });
    return () => control.abort();
  }, [movement, open, online, site, issue, attempt]);
  const shown = online ? rows : local;
  return (
    <View style={styles.stack}>
      <TextButton
        align="start"
        label={t("session.part-issue.returnHistory")}
        onPress={() => setOpen(!open)}
      />
      {open &&
        (failed && online ? (
          <>
            <HumText type="body" color={colors.textSecondary}>
              {t("session.part-issue.loadFailed")}
            </HumText>
            <TextButton
              align="start"
              label={t("session.part-issue.retry")}
              onPress={() => setAttempt((value) => value + 1)}
            />
          </>
        ) : shown === null ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("session.part-issue.loading")}
          </HumText>
        ) : (
          shown.map((row) => (
            <View key={row.id} style={styles.stack}>
              <HumText type="meta" color={colors.textSecondary}>
                {new Date(row.made_at).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone,
                })}{" "}
                · {movementAmount(row.quantity, unit)}
              </HumText>
              <HumText type="body" color={colors.textPrimary}>
                {t("session.part-issue.credit")} ·{" "}
                {movementMoney(row.currency, row.amount)}
              </HumText>
              {row.receipt_unit_cost != null && (
                <HumText type="body" color={colors.textPrimary}>
                  {t("session.part-issue.receiptCost")} ·{" "}
                  {movementMoney(row.currency, row.receipt_unit_cost)}
                </HumText>
              )}
              {row.variance !== undefined && (
                <HumText type="body" color={colors.textPrimary}>
                  {t(
                    row.counted_in_id
                      ? "session.part-issue.countVarianceOffset"
                      : "session.part-issue.variance",
                  )}{" "}
                  · {movementMoney(row.currency, row.variance)}
                </HumText>
              )}
            </View>
          ))
        ))}
    </View>
  );
}

function issueDate(issue: { made_at: string | null }, timeZone: string) {
  if (!issue.made_at) return t("session.part-issue.pending");
  return t("session.part-issue.issuedAt", {
    date: new Date(issue.made_at).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }),
  });
}

function MovementSheet({
  api,
  movement,
  site,
  online,
  job,
  timeZone,
  part,
  original,
  choices,
  jobAssets,
  syncRevision,
  onClose,
  onQueued,
}: {
  api: PartsApi;
  movement: PhonePartIssuesApi;
  site: string;
  online: boolean;
  job: PartIssueJob | undefined;
  timeZone: string;
  part: CatalogueItem | undefined;
  original: ReturnCandidate | undefined;
  choices: readonly CatalogueItem[];
  jobAssets: readonly Option[] | undefined;
  syncRevision: number;
  onClose: () => void;
  onQueued: () => void;
}) {
  const { colors, platform, reduceMotion, look } = useShell();
  const next = look === "next";
  const foundPart = useRef<CatalogueItem | null>(null);
  const [item, setItem] = useState(part);
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState("");
  const [binId, setBin] = useState("");
  const [checkpoint, setCheckpoint] = useState("");
  const [charge, setCharge] = useState<"asset" | "centre">("asset");
  const [assets, setAssets] = useState<readonly Option[]>(() =>
    movement.cachedAssets(site),
  );
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [serial, setSerial] = useState("");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(0);
  const quantityRef = useRef<TextInputInstance>(null);
  const targetRef = useRef<TextInputInstance>(null);
  const reasonRef = useRef<TextInputInstance>(null);
  const written = useRef(false);

  const bins = item ? item.storerooms.flatMap((room) => room.bins) : [];
  const bin =
    bins.find(({ id }) => id === (original?.part_bin_id ?? binId)) ??
    (!original && bins.length === 1 ? bins[0] : undefined);
  const binKey = bin?.id;
  const onHand = bin ? (movement.onHand(site, bin.id) ?? bin.on_hand) : null;
  const trackedIssue = !original && item?.tracks_serial_spares;
  const [serialRead, setSerialRead] = useState<{
    bin: string;
    rows: string[] | null;
  }>();
  const [serialAttempt, setSerialAttempt] = useState(0);
  const serialBin = trackedIssue ? binKey : undefined;
  const eligible =
    serialRead?.bin === serialBin
      ? serialRead?.rows
      : serialBin && !online
        ? api.serialSparesDevice?.available(site, serialBin)
        : undefined;
  const validSerial = eligible?.includes(serial.trim());
  useEffect(() => {
    if (!serialBin || !online || !api.availableSerials) return;
    const request = new AbortController();
    void api
      .availableSerials(site, serialBin, request.signal)
      .then((answer) => {
        if (request.signal.aborted) return;
        if (answer.kind === "ok")
          api.serialSparesDevice?.saveAvailable(site, serialBin, answer.value);
        setSerialRead({
          bin: serialBin,
          rows: answer.kind === "ok" ? answer.value : null,
        });
      });
    return () => request.abort();
  }, [site, serialBin, online, api, syncRevision, serialAttempt]);
  const count = trackedIssue ? 1 : stockQuantity(quantity);
  const projected =
    count !== null &&
    onHand !== null &&
    !original &&
    (!trackedIssue || validSerial)
      ? stockDifference(onHand, Math.max(0, stockDifference(count, picked)))
      : null;
  const left =
    original && count !== null && count <= original.remaining_quantity
      ? stockDifference(original.remaining_quantity, count)
      : null;
  const options = jobAssets ?? assets;
  const orderId = job?.id;

  useEffect(() => {
    if (!online || job) return;
    const control = new AbortController();
    void movement.assets(site, control.signal).then((answer) => {
      if (!control.signal.aborted && answer.kind === "ok")
        setAssets(
          answer.value.assets.filter(({ state }) => state !== "retired"),
        );
    });
    return () => control.abort();
  }, [movement, online, job, site]);

  useEffect(() => {
    const reservations = api.reservations;
    if (!reservations || !orderId || !binKey) return;
    let active = true;
    const control = new AbortController();
    const apply = (
      source: Awaited<ReturnType<typeof reservations>> | undefined,
    ) => {
      const result = source?.kit?.result;
      if (active)
        setPicked(
          result && "kit" in result
            ? result.kit.picks
                .filter(({ part_bin_id }) => part_bin_id === binKey)
                .reduce((sum, { quantity }) => sum + quantity, 0)
            : 0,
        );
    };
    if (online)
      void reservations(site, orderId, control.signal, () => {}).then(
        apply,
        () => apply(undefined),
      );
    return () => {
      active = false;
      control.abort();
    };
  }, [api, orderId, binKey, online, site, syncRevision]);

  function submit() {
    if (written.current || !item) return;
    const id = newDeviceId();
    let intent: PhoneMovementIntent | null = null;
    if (original) {
      const input = partReturnInput(id, original, quantity);
      if (input) intent = { kind: "return", issueId: original.id, input };
    } else if (bin && onHand !== null && (!job?.route || checkpoint)) {
      const to = job
        ? {
            work_order_id: job.id,
            ...(job.route ? { checkpoint_id: checkpoint } : {}),
          }
        : charge === "asset"
          ? { asset_id: target, reason }
          : { cost_centre: target, reason };
      const input = partIssueInput(
        id,
        { ...bin, on_hand: onHand },
        trackedIssue ? "1" : quantity,
        to,
      );
      if (input && (!trackedIssue || validSerial))
        intent = {
          kind: "issue",
          input: {
            ...input,
            ...(trackedIssue && { serial_number: serial.trim() }),
          },
        };
    }
    if (!intent) {
      setError(
        t(
          original
            ? "session.part-issue.returnLimit"
            : "session.part-issue.invalid",
        ),
      );
      if (!job && !original && charge === "centre" && !target.trim())
        targetRef.current?.focus();
      else if (!job && !original && !reason.trim()) reasonRef.current?.focus();
      else quantityRef.current?.focus();
      return;
    }
    written.current = true;
    try {
      if (movement.queue(site, intent)) {
        onQueued();
        return;
      }
    } catch {
      // The outbox transaction did not report a queued movement.
    }
    written.current = false;
    setError(t("session.part-issue.failed"));
  }

  const label = original
    ? t("session.part-issue.return")
    : t("session.part-issue.issue");
  const filtered = choices.filter((part) =>
    `${part.name} ${part.code}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const fieldStyle = [
    styles.field,
    { borderColor: colors.textSecondary, color: colors.textPrimary },
    look === "next" && [
      nextPhoneType[platform].fact,
      styles.nextField,
      {
        borderColor: colors.controlLine,
        backgroundColor: colors.surface,
        lineHeight: undefined,
      },
    ],
  ];
  const value = (text: string) => (
    <HumText type="body" mono={!next} tabular={next} color={colors.textPrimary}>
      {text}
    </HumText>
  );
  const detail = (text: string) => (
    <HumText type="body" color={colors.textSecondary}>
      {text}
    </HumText>
  );

  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={scanning ? () => setScanning(false) : onClose}
    >
      <SafeAreaView
        style={[
          styles.fill,
          { backgroundColor: next ? colors.canvas : colors.surface },
        ]}
      >
        {scanning ? (
          <ScanScreen
            siteName=""
            resolve={async (text) => {
              const id = await movement.scan(site, text, !online, choices);
              const found = id && online ? await api.detail(site, id) : null;
              const resolved = online
                ? found?.kind === "ok"
                  ? found.value.part
                  : null
                : (choices.find((part) => part.id === id) ?? null);
              if (!resolved) return { outcome: "unknown" };
              foundPart.current = resolved;
              return {
                outcome: "open",
                record: {
                  kind: "part",
                  id: resolved.id,
                  name: resolved.name,
                  code: resolved.code,
                },
              };
            }}
            matches={() => []}
            decide={() => ({ outcome: "unknown" })}
            nameOfSite={() => ""}
            opening={null}
            onClearOpening={() => {}}
            onOpen={(record) => {
              if (foundPart.current?.id === record.id) {
                setItem(foundPart.current);
                setBin("");
                setSerial("");
              }
              foundPart.current = null;
              setScanning(false);
            }}
            onSwitch={() => setScanning(false)}
            onClose={() => setScanning(false)}
          />
        ) : (
          <KeyboardAvoidingView
            style={styles.fill}
            behavior={platform === "ios" ? "padding" : undefined}
          >
            <View style={[styles.header, next && styles.nextHeader]}>
              <HumText
                type="row-title"
                color={colors.textPrimary}
                style={next && styles.nextTitle}
              >
                {label}
              </HumText>
              <TextButton
                label={t("session.part-issue.cancel")}
                onPress={onClose}
              />
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.body}
            >
              {!item ? (
                <>
                  <TextInput
                    accessibilityLabel={spokenText(
                      t("session.part-issue.search"),
                    )}
                    placeholder={t("session.part-issue.search")}
                    placeholderTextColor={colors.textSecondary}
                    autoCorrect={false}
                    value={query}
                    onChangeText={setQuery}
                    style={fieldStyle}
                  />
                  <TextButton
                    align="start"
                    label={t("session.part-issue.scan")}
                    disabled={!online && choices.length === 0}
                    onPress={() => setScanning(true)}
                  />
                  {query && (
                    <TextButton
                      align="start"
                      label={t("session.part-issue.clear")}
                      onPress={() => setQuery("")}
                    />
                  )}
                  {filtered.length === 0 &&
                    detail(
                      t(
                        query
                          ? "session.part-issue.emptySearch"
                          : "session.part-issue.offline",
                      ),
                    )}
                  {filtered.map((found) => (
                    <TextButton
                      key={found.id}
                      align="start"
                      label={`${found.name} · ${found.code}`}
                      onPress={() => {
                        setItem(found);
                        setBin("");
                        setSerial("");
                      }}
                    />
                  ))}
                </>
              ) : (
                <>
                  <HumText type="row-title" color={colors.textPrimary}>
                    {item.name} · {item.code}
                  </HumText>
                  {bin && detail(`${bin.storeroom_name} / ${bin.bin_name}`)}
                  {original ? (
                    <>
                      {detail(
                        original.work_order_id
                          ? t("session.part-issue.jobCharge", {
                              code: job?.code ?? original.work_order_id,
                            })
                          : original.cost_centre
                            ? t("session.part-issue.centreCharge", {
                                name: original.cost_centre,
                              })
                            : t("session.part-issue.assetCharge", {
                                name:
                                  options.find(
                                    ({ id }) => id === original.asset_id,
                                  )?.name ??
                                  original.asset_id ??
                                  "",
                              }),
                      )}
                      {detail(issueDate(original, timeZone))}
                      <View style={styles.metrics}>
                        <View>
                          {detail(t("session.part-issue.issued"))}
                          {value(
                            movementAmount(original.quantity, item.stock_unit),
                          )}
                        </View>
                        <View>
                          {detail(t("session.part-issue.returned"))}
                          {value(
                            movementAmount(
                              original.returned_quantity,
                              item.stock_unit,
                            ),
                          )}
                        </View>
                        <View>
                          {detail(t("session.part-issue.remaining"))}
                          {value(
                            movementAmount(
                              original.remaining_quantity,
                              item.stock_unit,
                            ),
                          )}
                        </View>
                      </View>
                      {original.remaining_quantity <= 0 &&
                        detail(t("session.part-issue.noReturns"))}
                    </>
                  ) : (
                    <>
                      {!part && (
                        <TextButton
                          align="start"
                          label={t("session.part-issue.search")}
                          onPress={() => {
                            setItem(undefined);
                            setBin("");
                            setSerial("");
                          }}
                        />
                      )}
                      {bins.length === 0 &&
                        detail(t("session.part-issue.noBins"))}
                      {bins.length > 1 && (
                        <Choices
                          label={t("session.part-issue.bin")}
                          rows={bins.map((bin) => ({
                            id: bin.id,
                            name: `${bin.storeroom_name} / ${bin.bin_name}`,
                          }))}
                          selected={binId}
                          onSelect={(id) => {
                            setBin(id);
                            setSerial("");
                            setPicked(0);
                          }}
                        />
                      )}
                      {job ? (
                        <>
                          {detail(
                            `${t("session.part-issue.charge")} · ${t("session.part-issue.jobCharge", { code: job.code })}`,
                          )}
                          {trackedIssue &&
                            job.assetName &&
                            detail(job.assetName)}
                          {job.route && (
                            <Choices
                              label={t("session.part-issue.checkpoint")}
                              rows={job.checkpoints}
                              selected={checkpoint}
                              onSelect={setCheckpoint}
                            />
                          )}
                          {bin &&
                            detail(
                              `${t("session.part-issue.picked")} · ${movementAmount(picked, item.stock_unit)}`,
                            )}
                        </>
                      ) : (
                        <>
                          <Choices
                            label={t("session.part-issue.charge")}
                            rows={[
                              {
                                id: "asset",
                                name: t("session.part-issue.asset"),
                              },
                              {
                                id: "centre",
                                name: t("session.part-issue.centre"),
                              },
                            ]}
                            selected={charge}
                            onSelect={(id) => {
                              setCharge(id === "asset" ? "asset" : "centre");
                              setTarget("");
                            }}
                          />
                          {charge === "asset" ? (
                            <Choices
                              label={t("session.part-issue.asset")}
                              rows={options}
                              selected={target}
                              onSelect={setTarget}
                            />
                          ) : (
                            <TextInput
                              ref={targetRef}
                              accessibilityLabel={spokenText(
                                t("session.part-issue.centre"),
                              )}
                              placeholder={t("session.part-issue.centre")}
                              placeholderTextColor={colors.textSecondary}
                              style={fieldStyle}
                              maxLength={120}
                              value={target}
                              onChangeText={setTarget}
                            />
                          )}
                          <TextInput
                            ref={reasonRef}
                            accessibilityLabel={spokenText(
                              t("session.part-issue.reason"),
                            )}
                            placeholder={t("session.part-issue.reason")}
                            placeholderTextColor={colors.textSecondary}
                            style={fieldStyle}
                            maxLength={500}
                            value={reason}
                            onChangeText={setReason}
                          />
                        </>
                      )}
                    </>
                  )}
                  {trackedIssue ? (
                    <View style={styles.stack}>
                      {serialBin &&
                        eligible === undefined &&
                        detail(
                          t(
                            online
                              ? "session.part-issue.loading"
                              : "session.part-issue.offline",
                          ),
                        )}
                      {eligible === null && (
                        <PrimaryButton
                          tone="secondary"
                          label={t("session.part-issue.retry")}
                          onPress={() => setSerialAttempt((value) => value + 1)}
                        />
                      )}
                      {eligible?.length === 0 &&
                        detail(t("session.serial-spare.noEligible"))}
                      {!!eligible?.length && (
                        <>
                          {detail(t("session.serial-spare.scanNumber"))}
                          <TextInput
                            accessibilityLabel={spokenText(
                              t("session.serial-spare.scanNumber"),
                            )}
                            style={fieldStyle}
                            maxLength={120}
                            value={serial}
                            onChangeText={setSerial}
                            autoCapitalize="none"
                            autoCorrect={false}
                          />
                          <Choices
                            label={t("session.serial-spare.chooseNumber")}
                            rows={eligible.map((number) => ({
                              id: number,
                              name: number,
                            }))}
                            selected={validSerial ? serial.trim() : ""}
                            onSelect={setSerial}
                          />
                        </>
                      )}
                    </View>
                  ) : (
                    <View style={styles.stack}>
                      {detail(t("session.part-issue.quantity"))}
                      <View style={styles.quantity}>
                        <Step
                          label="−"
                          accessibilityLabel={spokenText(
                            t("session.part-issue.less"),
                          )}
                          onPress={() =>
                            setQuantity(stepStockQuantity(quantity, -1))
                          }
                        />
                        <TextInput
                          ref={quantityRef}
                          accessibilityLabel={spokenText(
                            t("session.part-issue.quantity"),
                          )}
                          keyboardType="decimal-pad"
                          style={[...fieldStyle, styles.fill]}
                          value={quantity}
                          onChangeText={setQuantity}
                        />
                        <Step
                          label="+"
                          accessibilityLabel={spokenText(
                            t("session.part-issue.more"),
                          )}
                          onPress={() =>
                            setQuantity(stepStockQuantity(quantity, 1))
                          }
                        />
                      </View>
                    </View>
                  )}
                  {!original &&
                    onHand !== null &&
                    detail(
                      `${t("session.part-issue.onHand")} · ${projected === null ? onHand : `${onHand} → ${movementAmount(projected, item.stock_unit)}`}`,
                    )}
                  {projected !== null && projected < 0 && next ? (
                    <StepNote icon="warning" color={colors.amberText}>
                      {t("session.part-issue.count")}
                    </StepNote>
                  ) : null}
                  {projected !== null && projected < 0 && !next && (
                    <HumText type="body" color={colors.amberText}>
                      {t("session.part-issue.count")}
                    </HumText>
                  )}
                  {original &&
                    left !== null &&
                    detail(
                      `${t("session.part-issue.kept")} · ${movementAmount(left, item.stock_unit)} · ${"currency" in original ? movementMoney(original.currency, chargedAfterReturn(original, left)) : t("session.part-issue.costOnSync")}`,
                    )}
                </>
              )}
              {error && next ? (
                <StepNote icon="alert" color={colors.redlineText}>
                  {error}
                </StepNote>
              ) : null}
              {error && !next && (
                <HumText
                  accessibilityRole="alert"
                  type="body"
                  color={colors.redlineText}
                >
                  {error}
                </HumText>
              )}
            </ScrollView>
            {item && (
              <View
                style={[
                  styles.header,
                  next && [
                    styles.nextFooter,
                    {
                      backgroundColor: colors.surface,
                      borderTopColor: colors.hairline,
                    },
                  ],
                ]}
              >
                <PrimaryButton
                  label={
                    trackedIssue
                      ? t("session.serial-spare.issueOne")
                      : count === null
                        ? label
                        : t(
                            original
                              ? "session.part-issue.returnQuantity"
                              : "session.part-issue.issueQuantity",
                            { quantity: count, unit: item.stock_unit },
                          )
                  }
                  disabled={
                    original
                      ? original.remaining_quantity <= 0
                      : !bin || (!!trackedIssue && !validSerial)
                  }
                  onPress={submit}
                />
              </View>
            )}
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

/** One less or one more. */
function Step(props: React.ComponentProps<typeof TextButton>) {
  const { look } = useShell();
  return look === "next" ? (
    <StepButton
      label={props.label}
      spoken={props.accessibilityLabel}
      onPress={props.onPress}
      style={styles.nextStep}
    />
  ) : (
    <TextButton {...props} />
  );
}

function Choices({
  label,
  rows,
  selected,
  onSelect,
}: {
  label: string;
  rows: readonly Option[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { colors, look } = useShell();
  if (look === "next")
    return (
      <View style={styles.stack}>
        <HumText type="body" color={colors.textSecondary}>
          {label}
        </HumText>
        {rows.length ? (
          <ChoiceCard label={label}>
            {rows.map(({ id, name }) => (
              <ChoiceRow
                key={id}
                label={name}
                chosen={id === selected}
                onPress={() => onSelect(id)}
              />
            ))}
          </ChoiceCard>
        ) : null}
      </View>
    );
  return (
    <View style={styles.stack}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      {rows.map(({ id, name }) => (
        <PrimaryButton
          key={id}
          tone={id === selected ? "primary" : "secondary"}
          label={name}
          onPress={() => onSelect(id)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.sm },
  usedLine: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  usedName: { flexGrow: 1, flexBasis: 150 },
  amount: { fontVariant: ["tabular-nums"] },
  body: { padding: spacing.lg, gap: spacing.lg },
  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  field: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    minHeight: 48,
  },
  quantity: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  nextIssue: {
    gap: spacing.unit,
    paddingHorizontal: nextPhoneSizes.panel.padding,
    paddingVertical: nextPhoneSizes.row.paddingVertical,
  },
  nextField: {
    borderWidth: 1,
    borderRadius: nextPhoneSizes.check.buttonRadius,
  },
  nextHeader: { flexDirection: "row", alignItems: "center" },
  nextTitle: { flex: 1 },
  nextFooter: { borderTopWidth: 1, paddingVertical: spacing.md },
  nextStep: { minWidth: 56 },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
});
