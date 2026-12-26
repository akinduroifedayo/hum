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
import { phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, type TextInputInstance, View } from "react-native";
import { PickRow, SectionTitle } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { look } from "../auth/look.ts";
import {
  Field,
  FieldFrame,
  Note,
  PrimaryButton,
  SearchField,
  SegmentedField,
} from "../auth/ui";
import { ScanScreen } from "../labels/ScanScreen";
import { HumText, useShell, useShellStatus } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import { StepBones, StepButton, StepNote } from "../work-orders/step-blocks";
import type { PartsApi } from "./api.ts";
import { CardName, Fact, Quiet } from "./facts";
import type { PhonePartIssuesApi } from "./part-issue-api.ts";
import type {
  PhoneMovementIntent,
  QueuedPartIssue,
} from "./part-issue-queue.ts";
import { PhoneSerialRepair } from "./SerialRepair.tsx";
import { ScanSheet } from "./scan-sheet";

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
    <Quiet>
      {t(work ? "session.part-issue.workOrderCost" : "session.part-issue.cost")}{" "}
      · {cost}
    </Quiet>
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
  const { colors } = useShell();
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
    const name = item?.name ?? t("session.part-issue.unavailable");
    const amount = movementAmount(
      issue.remaining_quantity,
      item?.stock_unit ?? "",
    );
    const when = [issueDate(issue, timeZone), issue.serial_number]
      .filter(Boolean)
      .join(" · ");
    const lines = [
      showsPartIssueNoCost(issue) && t("session.part-issue.noCost"),
      issue.pending && t("session.part-issue.pending"),
      issue.counted_in_id &&
        issue.variance !== undefined &&
        `${t("session.part-issue.countVarianceOffset")} · ${movementMoney(issue.currency, issue.variance)}`,
    ].filter((line) => typeof line === "string");
    const giveBack =
      item && allowedReturn(issue) ? (
        <StepButton
          label={t("session.part-issue.return")}
          onPress={() => setOpen(issue)}
        />
      ) : null;
    return (
      <View key={issue.id}>
        <ListRow
          title={name}
          titleLines="wrap"
          figure={amount}
          under={<Quiet>{when}</Quiet>}
          label={[name, amount, when, ...lines].join(", ")}
        >
          {lines.map((line) => (
            <Quiet key={line}>{line}</Quiet>
          ))}
        </ListRow>
        {issue.returned_quantity > 0 && item ? (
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
          >
            {giveBack}
          </PhoneReturnHistory>
        ) : giveBack ? (
          <View style={styles.actions}>{giveBack}</View>
        ) : null}
      </View>
    );
  });
  const offlineLine =
    choices.length === 0 && local.length === 0 && !part
      ? t("session.part-issue.offline")
      : t("session.part-issue.cached");
  return (
    <View style={styles.group}>
      {job ? (
        // As big as the job's other headings.
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {t("session.part-issue.used")}
        </HumText>
      ) : (
        <SectionTitle title={t("session.part-issue.used")} />
      )}
      {part?.storerooms.some((room) =>
        room.bins.some(
          (bin) => (movement.onHand(siteId, bin.id) ?? bin.on_hand) < 0,
        ),
      ) && (
        <StepNote icon="warning" color={colors.amberText}>
          {t("session.part-issue.count")}
        </StepNote>
      )}
      {job && (
        <PhonePartCost
          movement={movement}
          site={siteId}
          scope={{ work_order_id: job.id }}
          online={online}
          revision={revision}
        />
      )}
      {mayIssue ? (
        <StepButton
          label={t("session.part-issue.issue")}
          onPress={() => setOpen("issue")}
        />
      ) : null}

      {!online ? <StepNote icon="no-connection">{offlineLine}</StepNote> : null}

      {failed && online ? (
        <View style={styles.group}>
          <StepNote icon="alert">{t("session.part-issue.loadFailed")}</StepNote>
          <StepButton
            label={t("session.part-issue.retry")}
            onPress={() => setRetry((value) => value + 1)}
          />
        </View>
      ) : null}

      {online && !failed && serverIssues === null && issues.length === 0 ? (
        <StepBones label={t("session.part-issue.loading")} rows={2} />
      ) : issues.length === 0 && pending.length === 0 ? (
        <Quiet>{t("session.part-issue.none")}</Quiet>
      ) : null}
      {pending.map((entry) => (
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
      ))}
      {mayReturn &&
        snapshot?.queuedIssues.map((issue) =>
          !issue.serial_number &&
          !pending.some(({ issueId }) => issueId === issue.id) &&
          candidatePart(issue) ? (
            <StepButton
              key={issue.id}
              label={`${t("session.part-issue.return")} · ${candidatePart(issue)?.name}`}
              onPress={() => setOpen(issue)}
            />
          ) : null,
        )}
      {issues.length ? <Panel>{issueRows}</Panel> : null}
      {mayReturn &&
        issues.length > 0 &&
        issues.every(({ remaining_quantity }) => remaining_quantity <= 0) && (
          <Quiet>{t("session.part-issue.noReturns")}</Quiet>
        )}
      {online && readout?.closeout && readout.closeout.catalogue.length > 0 && (
        <>
          <Panel>
            <PanelRow>
              <CardName>{t("session.part-issue.reconciled")}</CardName>
            </PanelRow>
            {readout.closeout.catalogue.map((row) => (
              <Fact
                key={`${row.part_id}/${row.asset_id}`}
                label={row.name}
                value={String(row.quantity)}
              />
            ))}
          </Panel>
          {readout.closeout.typed.length > 0 && (
            <Panel>
              <PanelRow>
                <CardName>{t("session.part-issue.typedAdditional")}</CardName>
              </PanelRow>
              {readout.closeout.typed.map((row, index) => (
                <Fact
                  key={`${row.name}/${row.asset_id}/${index}`}
                  label={row.name}
                  value={String(row.quantity)}
                />
              ))}
            </Panel>
          )}
          <Quiet>{t("session.part-issue.typedHistory")}</Quiet>
        </>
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

/** What came back of one issue, under the issue's buttons. */
function PhoneReturnHistory({
  movement,
  site,
  issue,
  unit,
  timeZone,
  online,
  local,
  children,
}: {
  movement: PhonePartIssuesApi;
  site: string;
  issue: string;
  unit: string;
  timeZone: string;
  online: boolean;
  local: readonly PartMovement[];
  /** The issue's other button, beside this one. */
  children: ReactNode;
}) {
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
    <>
      <View style={styles.actions}>
        <StepButton
          label={t("session.part-issue.returnHistory")}
          icon={open ? "chevron-down" : "chevron-right"}
          expanded={open}
          onPress={() => setOpen(!open)}
        />
        {children}
      </View>
      {!open ? null : failed && online ? (
        <View style={styles.actions}>
          <Quiet live>{t("session.part-issue.loadFailed")}</Quiet>
          <StepButton
            label={t("session.part-issue.retry")}
            onPress={() => setAttempt((value) => value + 1)}
          />
        </View>
      ) : shown === null ? (
        <View style={styles.actions}>
          <Quiet live>{t("session.part-issue.loading")}</Quiet>
        </View>
      ) : (
        shown.map((row) => (
          <View key={row.id}>
            <Fact
              label={new Date(row.made_at).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone,
              })}
              value={movementAmount(row.quantity, unit)}
            />
            <Fact
              label={t("session.part-issue.credit")}
              value={movementMoney(row.currency, row.amount)}
            />
            {row.receipt_unit_cost != null && (
              <Fact
                label={t("session.part-issue.receiptCost")}
                value={movementMoney(row.currency, row.receipt_unit_cost)}
              />
            )}
            {row.variance !== undefined && (
              <Fact
                label={t(
                  row.counted_in_id
                    ? "session.part-issue.countVarianceOffset"
                    : "session.part-issue.variance",
                )}
                value={movementMoney(row.currency, row.variance)}
              />
            )}
          </View>
        ))
      )}
    </>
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
  const { colors, type } = useShell();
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
  const { changed } = useSentDraft([
    item?.id,
    binId,
    checkpoint,
    charge,
    target,
    reason,
    quantity,
    serial,
  ]);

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
  const choose = (found: CatalogueItem | undefined) => {
    setItem(found);
    setBin("");
    setSerial("");
  };
  const pickedForJob =
    item && bin ? (
      <Fact
        label={t("session.part-issue.picked")}
        value={movementAmount(picked, item.stock_unit)}
      />
    ) : null;
  const camera = scanning ? (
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
        if (foundPart.current?.id === record.id) choose(foundPart.current);
        foundPart.current = null;
        setScanning(false);
      }}
      onSwitch={() => setScanning(false)}
      onClose={() => setScanning(false)}
    />
  ) : null;

  const leaveForm = useLeaveForm(changed, null);
  return (
    <ScanSheet
      title={label}
      dismiss={{ label: t("session.part-issue.cancel") }}
      onClose={() => leaveForm(onClose)}
      camera={camera}
      footer={
        item && (
          <>
            {error ? <Note tone="redline" icon="alert" body={error} /> : null}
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
          </>
        )
      }
    >
      {!item ? (
        <>
          <SearchField
            label={t("session.part-issue.search")}
            value={query}
            onChangeText={setQuery}
          />
          <StepButton
            icon="scan"
            label={t("session.part-issue.scan")}
            disabled={!online && choices.length === 0}
            onPress={() => setScanning(true)}
          />
          {filtered.length === 0 ? (
            <Quiet live>
              {t(
                query
                  ? "session.part-issue.emptySearch"
                  : "session.part-issue.offline",
              )}
            </Quiet>
          ) : (
            <Panel>
              {filtered.map((found) => (
                <ListRow
                  key={found.id}
                  title={found.name}
                  titleLines="wrap"
                  under={found.code}
                  label={spokenText(`${found.name} · ${found.code}`)}
                  onPress={() => choose(found)}
                />
              ))}
            </Panel>
          )}
        </>
      ) : (
        <>
          <View style={styles.name}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {item.name} · {item.code}
            </HumText>
            {bin ? (
              <Quiet>{`${bin.storeroom_name} / ${bin.bin_name}`}</Quiet>
            ) : null}
            {original ? (
              <>
                <Quiet>
                  {original.work_order_id
                    ? t("session.part-issue.jobCharge", {
                        code: job?.code ?? original.work_order_id,
                      })
                    : original.cost_centre
                      ? t("session.part-issue.centreCharge", {
                          name: original.cost_centre,
                        })
                      : t("session.part-issue.assetCharge", {
                          name:
                            options.find(({ id }) => id === original.asset_id)
                              ?.name ??
                            original.asset_id ??
                            "",
                        })}
                </Quiet>
                <Quiet>{issueDate(original, timeZone)}</Quiet>
              </>
            ) : null}
          </View>
          {original ? (
            <>
              <Panel>
                <Fact
                  label={t("session.part-issue.issued")}
                  value={movementAmount(original.quantity, item.stock_unit)}
                />
                <Fact
                  label={t("session.part-issue.returned")}
                  value={movementAmount(
                    original.returned_quantity,
                    item.stock_unit,
                  )}
                />
                <Fact
                  label={t("session.part-issue.remaining")}
                  value={movementAmount(
                    original.remaining_quantity,
                    item.stock_unit,
                  )}
                />
              </Panel>
              {original.remaining_quantity <= 0 ? (
                <Quiet>{t("session.part-issue.noReturns")}</Quiet>
              ) : null}
            </>
          ) : (
            <>
              {!part ? (
                <StepButton
                  icon="search"
                  label={t("session.part-issue.search")}
                  onPress={() => choose(undefined)}
                />
              ) : null}
              {bins.length === 0 ? (
                <Quiet>{t("session.part-issue.noBins")}</Quiet>
              ) : null}
              {bins.length > 1 ? (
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
              ) : null}
              {job ? (
                <>
                  <Panel>
                    <Fact
                      label={t("session.part-issue.charge")}
                      value={t("session.part-issue.jobCharge", {
                        code: job.code,
                      })}
                    />
                    {trackedIssue && job.assetName ? (
                      <Fact
                        label={t("session.part-issue.asset")}
                        value={job.assetName}
                      />
                    ) : null}
                    {job.route ? null : pickedForJob}
                  </Panel>
                  {job.route ? (
                    <>
                      <Choices
                        label={t("session.part-issue.checkpoint")}
                        rows={job.checkpoints}
                        selected={checkpoint}
                        onSelect={setCheckpoint}
                      />
                      {pickedForJob ? <Panel>{pickedForJob}</Panel> : null}
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <SegmentedField
                    label={t("session.part-issue.charge")}
                    choices={[
                      { value: "asset", label: t("session.part-issue.asset") },
                      {
                        value: "centre",
                        label: t("session.part-issue.centre"),
                      },
                    ]}
                    value={charge}
                    onChange={(next) => {
                      setCharge(next);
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
                    <Field
                      ref={targetRef}
                      label={t("session.part-issue.centre")}
                      maxLength={120}
                      value={target}
                      onChangeText={setTarget}
                    />
                  )}
                  <Field
                    ref={reasonRef}
                    label={t("session.part-issue.reason")}
                    maxLength={500}
                    value={reason}
                    onChangeText={setReason}
                  />
                </>
              )}
            </>
          )}
          {trackedIssue ? (
            <>
              {serialBin && eligible === undefined ? (
                <Quiet live>
                  {t(
                    online
                      ? "session.part-issue.loading"
                      : "session.part-issue.offline",
                  )}
                </Quiet>
              ) : null}
              {eligible === null ? (
                <StepButton
                  label={t("session.part-issue.retry")}
                  onPress={() => setSerialAttempt((value) => value + 1)}
                />
              ) : null}
              {eligible?.length === 0 ? (
                <Quiet live>{t("session.serial-spare.noEligible")}</Quiet>
              ) : null}
              {eligible?.length ? (
                <>
                  <Field
                    label={t("session.serial-spare.scanNumber")}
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
              ) : null}
            </>
          ) : (
            <View style={styles.quantity}>
              <View style={styles.amount}>
                <Field
                  ref={quantityRef}
                  label={t("session.part-issue.quantity")}
                  unit={item.stock_unit}
                  keyboardType="decimal-pad"
                  value={quantity}
                  onChangeText={setQuantity}
                />
              </View>
              <Step
                label="−"
                spoken={t("session.part-issue.less")}
                onPress={() => setQuantity(stepStockQuantity(quantity, -1))}
              />
              <Step
                label="+"
                spoken={t("session.part-issue.more")}
                onPress={() => setQuantity(stepStockQuantity(quantity, 1))}
              />
            </View>
          )}
          {!original && onHand !== null ? (
            <Panel>
              <Fact
                label={t("session.part-issue.onHand")}
                value={
                  projected === null
                    ? String(onHand)
                    : `${onHand} → ${movementAmount(projected, item.stock_unit)}`
                }
              />
            </Panel>
          ) : null}
          {projected !== null && projected < 0 ? (
            <Note
              tone="amber"
              icon="warning"
              body={t("session.part-issue.count")}
            />
          ) : null}
          {original && left !== null ? (
            <Panel>
              <Fact
                label={t("session.part-issue.kept")}
                value={`${movementAmount(left, item.stock_unit)} · ${"currency" in original ? movementMoney(original.currency, chargedAfterReturn(original, left)) : t("session.part-issue.costOnSync")}`}
              />
            </Panel>
          ) : null}
        </>
      )}
    </ScanSheet>
  );
}

/** One less or one more. */
function Step(props: { label: string; spoken: string; onPress: () => void }) {
  const { platform } = useShell();
  return (
    <StepButton
      {...props}
      style={[styles.step, { minHeight: look[platform].row }]}
    />
  );
}

/** One of a few, each a row of its own. */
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
  return (
    <FieldFrame label={label} named={false}>
      {rows.length ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={spokenText(label)}
        >
          <Panel>
            {rows.map(({ id, name }) => (
              <PickRow
                key={id}
                label={name}
                title={name}
                chosen={id === selected}
                onPress={() => onSelect(id)}
              />
            ))}
          </Panel>
        </View>
      ) : null}
    </FieldFrame>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  name: { gap: spacing.unit },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: phoneSizes.row.paddingVertical,
  },
  // The two buttons go under the field where the words are too large.
  quantity: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  amount: { flexGrow: 1, flexBasis: 160 },
  step: { minWidth: 56 },
});
