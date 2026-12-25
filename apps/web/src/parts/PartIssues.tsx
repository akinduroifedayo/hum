import { t } from "@hum/i18n/session";
import {
  chargedAfterReturn,
  flattenPartBins,
  labelToken,
  movementAmount,
  movementMoney,
  type PartCostScope,
  type PartIssueInput,
  type PartIssueList,
  type PartIssueView,
  type PartMovement,
  type PartReturnInput,
  type PartSummary,
  partIssueInput,
  partReturnInput,
  partsCountForCloseOut,
  readScannedLabel,
  showsPartIssueNoCost,
  stepStockQuantity,
  stockDifference,
  stockQuantity,
} from "@hum/session";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Select } from "@/select.tsx";
import { writeSignal } from "../api-call.ts";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { createAssetsApi } from "../assets-api.ts";
import { createLabelsApi } from "../labels-api.ts";
import { createPartsApi, type PartsApi } from "../parts-api.ts";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import { partIssueApi } from "./part-issue-api.ts";
import { SerialRepair } from "./SerialRepair.tsx";
import "./part-issue.css";

const catalogue = createPartsApi();
const assetsApi = createAssetsApi();
const labels = createLabelsApi();

type Option = { id: string; name: string; assetId?: string };
type Job = {
  id: string;
  code: string;
  assetName?: string | undefined;
  route: boolean;
  checkpoints: readonly Option[];
};
type Intent =
  | { kind: "issue"; input: PartIssueInput }
  | { kind: "return"; issueId: string; input: PartReturnInput };

function intentKey(intent: Intent) {
  if (intent.kind === "issue") {
    const { id: _id, seen_on_hand: _seen, ...fields } = intent.input;
    return JSON.stringify([intent.kind, fields]);
  }
  const { id: _id, seen_returned: _seen, ...fields } = intent.input;
  return JSON.stringify([intent.kind, intent.issueId, fields]);
}

export function PartCost({
  site,
  scope,
  online,
  refresh = 0,
}: {
  site: string;
  scope: PartCostScope;
  online: boolean;
  refresh?: number;
}) {
  const key =
    "asset_id" in scope
      ? scope.asset_id
      : "work_order_id" in scope
        ? scope.work_order_id
        : scope.location_id;
  return online ? (
    <PartCostRead
      key={`${site}/${key}`}
      site={site}
      scope={scope}
      refresh={refresh}
    />
  ) : null;
}

function PartCostRead({
  site,
  scope,
  refresh,
}: {
  site: string;
  scope: PartCostScope;
  refresh: number;
}) {
  const [cost, setCost] = useState("");
  const revision = useSyncExternalStore(
    writeSignal.subscribe,
    writeSignal.current,
  );
  const work = "work_order_id" in scope ? scope.work_order_id : null;
  const asset = "asset_id" in scope ? scope.asset_id : null;
  const location = "location_id" in scope ? scope.location_id : "";
  useEffect(() => {
    const request = new AbortController();
    void partIssueApi
      .cost(
        site,
        work
          ? { work_order_id: work }
          : asset
            ? { asset_id: asset }
            : { location_id: location },
        request.signal,
      )
      .then((answer) => {
        if (!request.signal.aborted)
          setCost(
            answer.ok
              ? movementMoney(answer.value.currency, answer.value.parts_cost)
              : "",
          );
      });
    return () => request.abort();
  }, [site, work, asset, location, revision, refresh]);
  return cost ? (
    <p>
      {t(work ? "session.part-issue.workOrderCost" : "session.part-issue.cost")}{" "}
      <strong>{cost}</strong>
    </p>
  ) : null;
}

export function PartIssues({
  site,
  timeZone,
  online,
  mayIssue,
  mayReturn,
  job,
  part,
  api = catalogue,
  refresh = 0,
  onChanged,
  onSignedOut,
  onCataloguePresence,
}: {
  site: string;
  timeZone?: string | undefined;
  online: boolean;
  mayIssue: boolean;
  mayReturn: boolean;
  job?: Job;
  part?: PartSummary;
  api?: PartsApi;
  refresh?: number;
  onChanged?: () => void;
  onSignedOut?: () => void;
  onCataloguePresence?: (orderId: string, hasParts: boolean) => void;
}) {
  const [readout, setReadout] = useState<PartIssueList | null>(null);
  const issues = readout?.issues ?? null;
  const [names, setNames] = useState<readonly PartSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<"issue" | PartIssueView | null>(null);
  const uncertain = useRef(new Map<string, Intent>());
  const [message, setMessage] = useState("");
  const revision = useSyncExternalStore(
    writeSignal.subscribe,
    writeSignal.current,
  );
  const orderId = job?.id;
  const partId = part?.id;
  useEffect(() => {
    if (!online) return;
    const read = new AbortController();
    setFailed(false);
    void partIssueApi
      .list(
        site,
        {
          ...(orderId ? { work_order_id: orderId } : {}),
          ...(partId ? { part_id: partId } : {}),
        },
        read.signal,
      )
      .then((answer) => {
        if (read.signal.aborted) return;
        if (!answer.ok) {
          setReadout(null);
          setFailed(true);
          if (
            answer.error.error === "signed_out" ||
            answer.error.error === "session_ended"
          )
            onSignedOut?.();
          return;
        }
        setReadout(answer.value);
        if (!partId && answer.value.issues.length) {
          void api.listParts(site).then((answer) => {
            if (!read.signal.aborted)
              setNames(answer.ok ? answer.value.parts : []);
          });
        }
      });
    return () => read.abort();
  }, [
    site,
    orderId,
    partId,
    online,
    revision,
    refresh,
    attempt,
    api,
    onSignedOut,
  ]);

  const hasParts = issues?.some(partsCountForCloseOut) ?? false;
  useEffect(() => {
    if (orderId) onCataloguePresence?.(orderId, online && hasParts);
  }, [orderId, hasParts, online, onCataloguePresence]);
  const nameOf = (id: string) =>
    part?.id === id ? part : names.find((row) => row.id === id);
  const close = () => setOpen(null);
  return (
    <section className="part-issues">
      <h3 className="hum-type-title-section">{t("session.part-issue.used")}</h3>
      {part?.storerooms.some((room) =>
        room.bins.some((bin) => bin.on_hand < 0),
      ) && <p className="part-issue-count">{t("session.part-issue.count")}</p>}
      {job && (
        <PartCost
          site={site}
          scope={{ work_order_id: job.id }}
          online={online}
          refresh={refresh}
        />
      )}
      {mayIssue && (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online}
          onClick={() => {
            setMessage("");
            setOpen("issue");
          }}
        >
          {t("session.part-issue.issue")}
        </button>
      )}
      {!online ? (
        <p>{t("session.part-issue.offline")}</p>
      ) : failed ? (
        <p>
          {t("session.part-issue.loadFailed")}{" "}
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t("session.part-issue.retry")}
          </button>
        </p>
      ) : issues === null ? (
        <p role="status">{t("session.part-issue.loading")}</p>
      ) : issues.length === 0 ? (
        <p>{t("session.part-issue.none")}</p>
      ) : (
        <ul className="part-issue-list">
          {issues.map((issue) => {
            const item = nameOf(issue.part_id);
            return (
              <li key={issue.id}>
                <div>
                  <strong>
                    {item?.name ?? t("session.part-issue.unavailable")}
                  </strong>{" "}
                  <span className="wo-mono">
                    {movementAmount(
                      issue.remaining_quantity,
                      item?.stock_unit ?? "",
                    )}
                  </span>
                  {issue.serial_number && <span> · {issue.serial_number}</span>}
                  {issue.pending && (
                    <span> · {t("session.part-issue.pending")}</span>
                  )}
                  {showsPartIssueNoCost(issue) && (
                    <span> · {t("session.part-issue.noCost")}</span>
                  )}
                </div>
                <span>
                  {t("session.part-issue.issuedAt", {
                    date: dateOf(issue, timeZone),
                  })}
                </span>
                {issue.counted_in_id && issue.variance !== undefined && (
                  <span>
                    {t("session.part-issue.countVarianceOffset")} ·{" "}
                    {movementMoney(issue.currency, issue.variance)}
                  </span>
                )}
                {issue.returned_quantity > 0 && item && (
                  <ReturnHistory
                    key={issue.returned_quantity}
                    site={site}
                    issue={issue.id}
                    unit={item.stock_unit}
                    timeZone={timeZone}
                  />
                )}
                {mayReturn &&
                  !issue.serial_number &&
                  item &&
                  !issue.pending &&
                  issue.remaining_quantity > 0 && (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => {
                        setMessage("");
                        setOpen(issue);
                      }}
                    >
                      {t("session.part-issue.return")}
                    </button>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {mayReturn &&
      online &&
      issues?.length &&
      !issues.some((issue) => issue.remaining_quantity > 0) ? (
        <p>{t("session.part-issue.noReturns")}</p>
      ) : null}
      {online && readout?.closeout && readout.closeout.catalogue.length > 0 && (
        <div className="part-issue-fields">
          <h4>{t("session.part-issue.reconciled")}</h4>
          <ul className="part-issue-list">
            {readout.closeout.catalogue.map((row) => (
              <li key={`${row.part_id}/${row.asset_id}`}>
                {t("session.part-issue.typedQuantity", {
                  name: row.name,
                  quantity: row.quantity,
                })}
                {
                  job?.checkpoints.find(
                    ({ assetId }) => assetId === row.asset_id,
                  )?.name
                }
              </li>
            ))}
          </ul>
          {readout.closeout.typed.length > 0 && (
            <>
              <h4>{t("session.part-issue.typedAdditional")}</h4>
              <ul className="part-issue-list">
                {readout.closeout.typed.map((row, index) => (
                  <li key={`${row.name}/${row.asset_id}/${index}`}>
                    {t("session.part-issue.typedQuantity", {
                      name: row.name,
                      quantity: row.quantity,
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>{t("session.part-issue.typedHistory")}</p>
        </div>
      )}
      {job && (
        <SerialRepair
          key={`${site}/${job.id}`}
          site={site}
          order={job.id}
          code={job.code}
          online={online}
          revision={revision}
        />
      )}
      {message && <p role="status">{message}</p>}
      {open && (open === "issue" ? mayIssue : mayReturn) && (
        <MovementDialog
          site={site}
          timeZone={timeZone}
          online={online}
          api={api}
          job={job}
          part={open === "issue" ? part : nameOf(open.part_id)}
          original={open === "issue" ? undefined : open}
          latest={
            open === "issue"
              ? undefined
              : issues?.find(({ id }) => open.id === id)
          }
          uncertain={uncertain.current}
          onClose={close}
          onRefresh={() => {
            setReadout(null);
            setAttempt((value) => value + 1);
            onChanged?.();
          }}
          onSaved={() => {
            close();
            setMessage(t("session.part-issue.saved"));
            onChanged?.();
          }}
          onSignedOut={onSignedOut}
        />
      )}
    </section>
  );
}

function dateOf(issue: PartIssueView, timeZone?: string) {
  return new Date(issue.made_at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
}

function ReturnHistory({
  site,
  issue,
  unit,
  timeZone,
}: {
  site: string;
  issue: string;
  unit: string;
  timeZone?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<readonly PartMovement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    const control = new AbortController();
    setFailed(false);
    void partIssueApi.detail(site, issue, control.signal).then((answer) => {
      if (control.signal.aborted) return;
      if (answer.ok) setRows(answer.value.returns);
      else {
        setRows(null);
        setFailed(true);
      }
    });
    return () => control.abort();
  }, [open, site, issue, attempt]);
  return (
    <div>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t("session.part-issue.returnHistory")}
      </button>
      {open &&
        (failed ? (
          <p>
            {t("session.part-issue.loadFailed")}{" "}
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("session.part-issue.retry")}
            </button>
          </p>
        ) : rows === null ? (
          <p>{t("session.part-issue.loading")}</p>
        ) : (
          <ul className="part-issue-list">
            {rows.map((row) => (
              <li key={row.id}>
                <span>
                  {new Date(row.made_at).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone,
                  })}{" "}
                  · {movementAmount(row.quantity, unit)}
                </span>
                <span>
                  {t("session.part-issue.credit")} ·{" "}
                  {movementMoney(row.currency, row.amount)}
                </span>
                {row.receipt_unit_cost != null && (
                  <span>
                    {t("session.part-issue.receiptCost")} ·{" "}
                    {movementMoney(row.currency, row.receipt_unit_cost)}
                  </span>
                )}
                {row.variance !== undefined && (
                  <span>
                    {t(
                      row.counted_in_id
                        ? "session.part-issue.countVarianceOffset"
                        : "session.part-issue.variance",
                    )}{" "}
                    · {movementMoney(row.currency, row.variance)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function MovementDialog({
  site,
  timeZone,
  online,
  api,
  job,
  part,
  original,
  latest,
  uncertain,
  onRefresh,
  onClose,
  onSaved,
  onSignedOut,
}: {
  site: string;
  timeZone?: string | undefined;
  online: boolean;
  api: PartsApi;
  job: Job | undefined;
  part: PartSummary | undefined;
  original: PartIssueView | undefined;
  latest: PartIssueView | undefined;
  uncertain: Map<string, Intent>;
  onRefresh: () => void;
  onClose: () => void;
  onSaved: () => void;
  onSignedOut: (() => void) | undefined;
}) {
  const [selected, setPart] = useState(part);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<readonly PartSummary[] | null>(null);
  const [assets, setAssets] = useState<readonly Option[]>([]);
  const [binId, setBinId] = useState("");
  const [checkpoint, setCheckpoint] = useState("");
  const [target, setTarget] = useState<"asset" | "centre">("asset");
  const [targetValue, setTargetValue] = useState("");
  const [reason, setReason] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [serial, setSerial] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Intent | null>(null);
  const [busy, setBusy] = useState(false);
  const [looking, setLooking] = useState(false);
  const [balanceChanged, setBalanceChanged] = useState(false);
  const running = useRef(false);
  const generation = useRef(0);
  const [picked, setPicked] = useState<number | null>(null);
  const issue = balanceChanged ? latest : original;
  const item = balanceChanged ? selected : (part ?? selected);
  const bins = item ? flattenPartBins(item) : [];
  const chosen = bins.find((bin) => bin.id === (issue?.part_bin_id ?? binId));
  const bin = chosen ?? (!original && bins.length === 1 ? bins[0] : undefined);
  const trackedIssue = !original && item?.tracks_serial_spares;
  const count = trackedIssue ? 1 : stockQuantity(quantity);
  const left =
    issue && count !== null && count <= issue.remaining_quantity
      ? stockDifference(issue.remaining_quantity, count)
      : null;
  const editable = online && !busy && !retry && !looking;
  const serialBin = trackedIssue ? bin?.id : undefined;
  const [serialRead, setSerialRead] = useState<{
    bin: string;
    rows: string[] | null;
  }>();
  const [serialAttempt, setSerialAttempt] = useState(0);
  const eligible = serialRead?.bin === serialBin ? serialRead?.rows : undefined;
  const validSerial = eligible?.includes(serial.trim());
  const projected =
    !original && bin && count !== null && (!trackedIssue || validSerial)
      ? stockDifference(
          bin.on_hand,
          Math.max(0, stockDifference(count, picked ?? 0)),
        )
      : null;
  // The charge is asked for only when no work order carries it.
  const direct = !original && !job;
  const check = useFieldCheck(
    retry || !item
      ? {}
      : {
          ...(!original &&
            job?.route &&
            !checkpoint && {
              checkpoint: t("session.part-issue.checkpointBlank"),
            }),
          ...(direct &&
            !targetValue.trim() && {
              charge: t("session.part-issue.rechargeRequired"),
            }),
          ...(direct &&
            !reason.trim() && {
              reason: t("session.part-issue.reasonBlank"),
            }),
          ...(issue
            ? left === null && {
                quantity: t("session.part-issue.returnLimit"),
              }
            : count === null && { quantity: t("session.part-issue.invalid") }),
        },
  );
  const leaving = useLeaveAsk({
    dirty:
      selected?.id !== part?.id ||
      [binId, checkpoint, targetValue, reason, serial].some(Boolean) ||
      target !== "asset" ||
      quantity !== "1",
    onClose,
  });
  useEffect(() => {
    if (!serialBin || !online) return;
    const request = new AbortController();
    void partIssueApi
      .availableSerials(site, serialBin, request.signal)
      .then((answer) => {
        if (!request.signal.aborted)
          setSerialRead({
            bin: serialBin,
            rows: answer.ok ? answer.value : null,
          });
      });
    return () => request.abort();
  }, [site, serialBin, online, serialAttempt]);

  useEffect(() => {
    if (job || !online) return;
    let active = true;
    void assetsApi.list(site).then((answer) => {
      if (active && answer.ok)
        setAssets(
          answer.value.assets.filter((asset) => asset.state !== "retired"),
        );
    });
    return () => {
      active = false;
    };
  }, [job, online, site]);

  useEffect(() => {
    const readReservations = api.reservations;
    if (!job || !bin || !online || !readReservations) return;
    const controller = new AbortController();
    void readReservations(site, job.id, controller.signal, () => {}).then(
      (answer) => {
        if (!controller.signal.aborted)
          setPicked(
            answer.kit && "kit" in answer.kit.result
              ? answer.kit.result.kit.picks
                  .filter((pick) => pick.part_bin_id === bin.id)
                  .reduce((sum, pick) => sum + pick.quantity, 0)
              : null,
          );
      },
      () => {
        if (!controller.signal.aborted) setPicked(null);
      },
    );
    return () => controller.abort();
  }, [job, bin, online, api, site]);

  async function search() {
    if (!online || !query.trim()) return;
    const request = ++generation.current;
    const raw = query.trim();
    setLooking(true);
    setError("");
    const ref = readScannedLabel(raw, window.location.origin);
    if (ref) {
      const found = await labels.lookup(labelToken(ref));
      if (request !== generation.current) return;
      if (
        found.ok &&
        found.value.outcome === "found" &&
        found.value.site_id === site &&
        found.value.record.kind === "part"
      ) {
        const answer = await api.detail(site, found.value.record.id);
        if (request !== generation.current) return;
        if (answer.ok) {
          setPart(answer.value.part);
          setBinId("");
          setSerial("");
          setLooking(false);
          return;
        }
      }
      setLooking(false);
      setError(t("session.part-issue.unavailable"));
      return;
    }
    const answer = await api.listParts(site, raw);
    if (request !== generation.current) return;
    setLooking(false);
    if (answer.ok) setMatches(answer.value.parts);
    else setError(t("session.part-issue.loadFailed"));
  }

  async function submit() {
    if (running.current || !online || !item || looking) return;
    const id = retry?.input.id ?? crypto.randomUUID();
    let intent = retry;
    if (!intent) {
      if (check.askAll()) return;
      if (issue) {
        const input = partReturnInput(id, issue, quantity);
        if (input) intent = { kind: "return", issueId: issue.id, input };
      } else if (!original && bin && (!job?.route || checkpoint)) {
        const charge = job
          ? {
              work_order_id: job.id,
              ...(job.route ? { checkpoint_id: checkpoint } : {}),
            }
          : target === "asset"
            ? { asset_id: targetValue, reason }
            : { cost_centre: targetValue, reason };
        const input = partIssueInput(
          id,
          bin,
          trackedIssue ? "1" : quantity,
          charge,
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
    }
    if (!intent) {
      setError(
        original
          ? t("session.part-issue.returnLimit")
          : t("session.part-issue.invalid"),
      );
      return;
    }
    const key = intentKey(intent);
    intent = uncertain.get(key) ?? intent;
    uncertain.set(key, intent);
    running.current = true;
    setBusy(true);
    setError("");
    const answer = await (intent.kind === "issue"
      ? partIssueApi.issue(site, intent.input)
      : partIssueApi.return(site, intent.issueId, intent.input));
    running.current = false;
    setBusy(false);
    if (answer.ok) {
      uncertain.delete(key);
      setRetry(null);
      onSaved();
      return;
    }
    const code = answer.error.error;
    if (code === "signed_out" || code === "session_ended") onSignedOut?.();
    if (code === "no_connection" || code === "server_error") {
      setRetry(intent);
      setError(t("session.part-issue.uncertain"));
    } else {
      uncertain.delete(key);
      setRetry(null);
      if (code === "part_balance_changed" || code === "return_quantity") {
        setBalanceChanged(true);
        setSerialAttempt((value) => value + 1);
        setError(t("session.part-issue.balanceChanged"));
        onRefresh();
        if (!original && item) {
          setLooking(true);
          const fresh = await api.detail(site, item.id);
          setPart(fresh.ok ? fresh.value.part : undefined);
          setLooking(false);
        }
      } else {
        setError(
          code === "role_refused" || code === "not_found"
            ? t("session.part-issue.denied")
            : t("session.part-issue.failed"),
        );
      }
    }
  }

  const chooseBlank = (
    <option value="">{t("session.part-issue.choose")}</option>
  );
  return (
    <>
      <Modal
        width={480}
        className="part-dialog"
        title={
          original
            ? t("session.part-issue.return")
            : t("session.part-issue.issue")
        }
        intro={item ? `${item.name} · ${item.code}` : ""}
        busy={busy}
        onClose={leaving.close}
        onSubmit={() => void submit()}
        body={
          <div className={`part-issue-form${retry ? " is-busy" : ""}`}>
            {!online && <p role="status">{t("session.part-issue.offline")}</p>}
            {!item ? (
              <>
                <Row label={t("session.part-issue.search")}>
                  {(control) => (
                    <div className="parts-fit-search-row">
                      <input
                        {...control}
                        className="hum-input at-input"
                        value={query}
                        disabled={!editable}
                        onChange={(event) => {
                          generation.current++;
                          setLooking(false);
                          setQuery(event.target.value);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            void search();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        disabled={!editable}
                        onClick={() => void search()}
                      >
                        {t("session.part-issue.search")}
                      </button>
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        onClick={() => {
                          generation.current++;
                          setLooking(false);
                          setQuery("");
                          setMatches(null);
                          setError("");
                        }}
                      >
                        {t("session.part-issue.clear")}
                      </button>
                    </div>
                  )}
                </Row>
                {looking && (
                  <p role="status">{t("session.part-issue.loading")}</p>
                )}
                {matches?.length === 0 && (
                  <p>{t("session.part-issue.emptySearch")}</p>
                )}
                {matches?.map((result) => (
                  <button
                    key={result.id}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => {
                      setPart(result);
                      setBinId("");
                      setSerial("");
                    }}
                  >
                    {result.name} · {result.code}
                  </button>
                ))}
              </>
            ) : (
              <>
                {original ? (
                  <>
                    {bin && (
                      <p>
                        {bin.storeroom_name} / {bin.bin_name}
                      </p>
                    )}
                    {issue && (
                      <>
                        <p>{issueChargeLabel(issue, job, assets)}</p>
                        <p>
                          {t("session.part-issue.issuedAt", {
                            date: dateOf(issue, timeZone),
                          })}
                        </p>
                        <dl className="part-issue-metrics">
                          <div>
                            <dt>{t("session.part-issue.issued")}</dt>
                            <dd>
                              {movementAmount(issue.quantity, item.stock_unit)}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("session.part-issue.returned")}</dt>
                            <dd>
                              {movementAmount(
                                issue.returned_quantity,
                                item.stock_unit,
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("session.part-issue.remaining")}</dt>
                            <dd>
                              {movementAmount(
                                issue.remaining_quantity,
                                item.stock_unit,
                              )}
                            </dd>
                          </div>
                        </dl>
                        {issue.remaining_quantity === 0 && (
                          <p>{t("session.part-issue.noReturns")}</p>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {!part && (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary part-issue-again"
                        disabled={!editable}
                        onClick={() => {
                          setPart(undefined);
                          setBinId("");
                          setSerial("");
                        }}
                      >
                        {t("session.part-issue.search")}
                      </button>
                    )}
                    {bins.length === 0 ? (
                      <p>{t("session.part-issue.noBins")}</p>
                    ) : (
                      <Row label={t("session.part-issue.bin")}>
                        {(control) => (
                          <Select
                            {...control}
                            aria-required
                            value={bin?.id ?? ""}
                            disabled={!editable}
                            onChange={(event) => {
                              setPicked(null);
                              setBinId(event.target.value);
                              setSerial("");
                            }}
                          >
                            {chooseBlank}
                            {bins.map((row) => (
                              <option key={row.id} value={row.id}>
                                {row.storeroom_name} / {row.bin_name}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Row>
                    )}
                    {job ? (
                      <>
                        <p>
                          {t("session.part-issue.charge")} ·{" "}
                          {t("session.part-issue.jobCharge", {
                            code: job.code,
                          })}
                          {trackedIssue &&
                            job.assetName &&
                            ` · ${job.assetName}`}
                        </p>
                        {job.route && (
                          <Row
                            label={t("session.part-issue.checkpoint")}
                            error={check.problems.checkpoint ?? null}
                          >
                            {(control) => (
                              <Select
                                {...control}
                                aria-required
                                disabled={!editable}
                                value={checkpoint}
                                onChange={(event) =>
                                  setCheckpoint(event.target.value)
                                }
                              >
                                {chooseBlank}
                                {job.checkpoints.map((row) => (
                                  <option key={row.id} value={row.id}>
                                    {row.name}
                                  </option>
                                ))}
                              </Select>
                            )}
                          </Row>
                        )}
                        {picked !== null && (
                          <p>
                            {t("session.part-issue.picked")} ·{" "}
                            {movementAmount(picked, item.stock_unit)}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <Row label={t("session.part-issue.charge")}>
                          {(control) => (
                            <Select
                              {...control}
                              disabled={!editable}
                              value={target}
                              onChange={(event) => {
                                setTarget(
                                  event.target.value === "asset"
                                    ? "asset"
                                    : "centre",
                                );
                                setTargetValue("");
                              }}
                            >
                              <option value="asset">
                                {t("session.part-issue.asset")}
                              </option>
                              <option value="centre">
                                {t("session.part-issue.centre")}
                              </option>
                            </Select>
                          )}
                        </Row>
                        <Row
                          key={target}
                          label={
                            target === "asset"
                              ? t("session.part-issue.asset")
                              : t("session.part-issue.centre")
                          }
                          error={check.problems.charge ?? null}
                        >
                          {(control) =>
                            target === "asset" ? (
                              <Select
                                {...control}
                                aria-required
                                disabled={!editable}
                                value={targetValue}
                                onChange={(event) =>
                                  setTargetValue(event.target.value)
                                }
                              >
                                {chooseBlank}
                                {assets.map((row) => (
                                  <option key={row.id} value={row.id}>
                                    {row.name}
                                  </option>
                                ))}
                              </Select>
                            ) : (
                              <input
                                {...control}
                                className="hum-input at-input"
                                required
                                disabled={!editable}
                                value={targetValue}
                                onChange={(event) =>
                                  setTargetValue(event.target.value)
                                }
                              />
                            )
                          }
                        </Row>
                        <Row
                          label={t("session.part-issue.reason")}
                          error={check.problems.reason ?? null}
                        >
                          {(control) => (
                            <input
                              {...control}
                              className="hum-input at-input"
                              required
                              disabled={!editable}
                              value={reason}
                              onChange={(event) =>
                                setReason(event.target.value)
                              }
                            />
                          )}
                        </Row>
                      </>
                    )}
                  </>
                )}
                {trackedIssue ? (
                  <>
                    {serialBin && eligible === undefined && (
                      <p role="status">{t("session.part-issue.loading")}</p>
                    )}
                    {eligible === null && (
                      <p>
                        {t("session.part-issue.loadFailed")}{" "}
                        <button
                          type="button"
                          className="at-link"
                          onClick={() => setSerialAttempt((value) => value + 1)}
                        >
                          {t("session.part-issue.retry")}
                        </button>
                      </p>
                    )}
                    {eligible?.length === 0 && (
                      <p>{t("session.serial-spare.noEligible")}</p>
                    )}
                    {!!eligible?.length && (
                      <>
                        <Row label={t("session.serial-spare.scanNumber")}>
                          {(control) => (
                            <input
                              {...control}
                              className="hum-input at-input"
                              disabled={!editable}
                              maxLength={120}
                              value={serial}
                              onChange={(event) =>
                                setSerial(event.target.value)
                              }
                            />
                          )}
                        </Row>
                        <Row label={t("session.serial-spare.chooseNumber")}>
                          {(control) => (
                            <Select
                              {...control}
                              disabled={!editable}
                              value={validSerial ? serial.trim() : ""}
                              onChange={(event) =>
                                setSerial(event.target.value)
                              }
                            >
                              {chooseBlank}
                              {eligible.map((number) => (
                                <option key={number} value={number}>
                                  {number}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Row>
                      </>
                    )}
                  </>
                ) : (
                  <Row
                    label={t("session.part-issue.quantity")}
                    error={check.problems.quantity ?? null}
                  >
                    {(control) => (
                      <div className="part-issue-quantity">
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          disabled={!editable}
                          aria-label={t("session.part-issue.less")}
                          onClick={() =>
                            setQuantity(stepStockQuantity(quantity, -1))
                          }
                        >
                          −
                        </button>
                        <input
                          {...control}
                          className="hum-input at-input"
                          inputMode="decimal"
                          required
                          disabled={!editable}
                          value={quantity}
                          onChange={(event) => setQuantity(event.target.value)}
                          onBlur={(event) =>
                            check.leave("quantity", event, quantity)
                          }
                        />
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          disabled={!editable}
                          aria-label={t("session.part-issue.more")}
                          onClick={() =>
                            setQuantity(stepStockQuantity(quantity, 1))
                          }
                        >
                          +
                        </button>
                      </div>
                    )}
                  </Row>
                )}
                {!original && bin && (
                  <p>
                    {t("session.part-issue.onHand")} ·{" "}
                    <span className="wo-mono">
                      {bin.on_hand}
                      {projected === null
                        ? ""
                        : ` → ${movementAmount(projected, item.stock_unit)}`}
                    </span>
                  </p>
                )}
                {projected !== null && projected < 0 && (
                  <p className="part-issue-count" role="status">
                    {t("session.part-issue.count")}
                  </p>
                )}
                {issue && left !== null && (
                  <p>
                    {t("session.part-issue.kept")} ·{" "}
                    {movementAmount(left, item.stock_unit)} ·{" "}
                    {movementMoney(
                      issue.currency,
                      chargedAfterReturn(issue, left),
                    )}
                  </p>
                )}
              </>
            )}
            {error && (
              <p className="hum-field-error" role="alert">
                {error}
              </p>
            )}
          </div>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={busy}
              label={t("session.part-issue.cancel")}
              onClick={leaving.close}
            />
            {item && (
              <Primary
                busy={busy}
                online={online}
                disabled={
                  original
                    ? !issue || issue.remaining_quantity <= 0
                    : !bin || (!!trackedIssue && !validSerial && !retry)
                }
                label={
                  retry
                    ? t("session.part-issue.retry")
                    : trackedIssue
                      ? t("session.serial-spare.issueOne")
                      : count === null
                        ? t(
                            original
                              ? "session.part-issue.return"
                              : "session.part-issue.issue",
                          )
                        : t(
                            original
                              ? "session.part-issue.returnQuantity"
                              : "session.part-issue.issueQuantity",
                            { quantity: count, unit: item.stock_unit },
                          )
                }
                busyLabel={t("session.part-issue.sending")}
              />
            )}
          </>
        }
      />
      {leaving.question}
    </>
  );
}

function issueChargeLabel(
  issue: PartIssueView,
  job: Job | undefined,
  assets: readonly Option[],
) {
  if (issue.work_order_id)
    return t("session.part-issue.jobCharge", {
      code: job?.code ?? issue.work_order_id,
    });
  if (issue.cost_centre)
    return t("session.part-issue.centreCharge", { name: issue.cost_centre });
  return t("session.part-issue.assetCharge", {
    name:
      assets.find(({ id }) => id === issue.asset_id)?.name ??
      issue.asset_id ??
      "",
  });
}
