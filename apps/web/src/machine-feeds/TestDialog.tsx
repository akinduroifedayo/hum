import { t } from "@hum/i18n/web";
import type { MachineFeedView, MachineTestView } from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import { Select } from "@/select.tsx";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import type { MachineFailure, MachineFeedsApi } from "../machine-feeds-api.ts";
import {
  exampleEvent,
  failureText,
  feedAddress,
  maybeSaved,
  reasonText,
  sentText,
  testReadAs,
  testResultText,
  typedEvent,
} from "../machine-feeds-model.ts";
import { CopyButton, copyText } from "../people/CopyLink.tsx";
import { Result } from "./parts.tsx";
import { useWhileOpen } from "./useWhileOpen.ts";

/** Sends one made-up event, and shows what Hum would make of it and of the gateway's own tests. */
export function TestDialog({
  feed,
  siteId,
  timeZone,
  api,
  quiet,
  online,
  onFailure,
  onClose,
}: {
  feed: MachineFeedView;
  siteId: string;
  timeZone: string;
  api: MachineFeedsApi;
  /** The same calls, which don't keep a person signed in. */
  quiet: MachineFeedsApi;
  online: boolean;
  onFailure: (failure: MachineFailure) => void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(feed.signals[0]?.id ?? "");
  const [typed, setTyped] = useState(() =>
    exampleEvent(feed.signals[0], new Date()),
  );
  const [tests, setTests] = useState<readonly MachineTestView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  const read = useCallback(
    async (signal: AbortSignal) => {
      const answer = await quiet.tests(feed.id, signal);
      if (signal.aborted) return;
      setFailed(!answer.ok);
      if (answer.ok) setTests(answer.value);
      else onFailure(answer.error);
    },
    [quiet, feed.id, onFailure],
  );
  const again = useWhileOpen(read, online && !busy);

  async function send() {
    const read = typedEvent(typed);
    if (!read) return setProblem(t("web.machineFeeds.failure.test_invalid"));
    setBusy(true);
    setNote(null);
    setProblem(undefined);
    const answer = await api.test(feed.id, read.event);
    setBusy(false);
    if (!answer.ok) {
      if (answer.error.error === "bad_request")
        setProblem(t("web.machineFeeds.failure.test_invalid"));
      else
        setNote(
          maybeSaved(answer.error)
            ? t("web.machineFeeds.failure.unsureTest")
            : failureText(answer.error),
        );
      return onFailure(answer.error);
    }
    setTests(answer.value);
    setFailed(false);
    const [latest] = answer.value;
    if (latest)
      setSaid(
        t("web.machineFeeds.said.tested", {
          result: testResultText(latest.result),
          reason: reasonText(latest) ?? "",
        }).trim(),
      );
  }
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(""), 5000);
    return () => clearTimeout(timer);
  }, [said]);

  const address = feedAddress(window.location.origin, siteId, feed.id, true);
  return (
    <Modal
      width={640}
      className="mf-test"
      title={t("web.machineFeeds.test.title")}
      intro={t("web.machineFeeds.test.intro")}
      busy={busy}
      onClose={onClose}
      onSubmit={() => void send()}
      note={note ?? (online ? null : t("web.machineFeeds.offline"))}
      body={
        <div className="mf-test-body">
          <Row label={t("web.machineFeeds.test.event")} error={problem}>
            {(control) => (
              <textarea
                {...control}
                className="hum-input webhook-mono mf-event"
                rows={8}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                readOnly={busy}
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setProblem(undefined);
                }}
              />
            )}
          </Row>
          <div className="mf-start">
            {feed.signals.length > 0 ? (
              <Row label={t("web.machineFeeds.test.startFrom")}>
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input"
                    value={from}
                    disabled={busy}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      setProblem(undefined);
                      setTyped(
                        exampleEvent(
                          feed.signals.find(({ id }) => id === e.target.value),
                          new Date(),
                        ),
                      );
                    }}
                  >
                    {feed.signals.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </Select>
                )}
              </Row>
            ) : null}
            <div className="mf-address">
              <span className="mf-quiet">
                {t("web.machineFeeds.test.orGateway")}
              </span>
              <code>{address}</code>
              <CopyButton
                text
                label={t("web.machineFeeds.copyAddress")}
                onCopy={() => copyText(Promise.resolve(address))}
              />
            </div>
          </div>
          <p className="sr-only" role="status">
            {said}
          </p>
          {tests === null ? (
            failed ? (
              <div role="alert" className="mf-again">
                <p>{t("web.machineFeeds.test.loadFailed")}</p>
                <Secondary
                  busy={!online}
                  label={t("web.machineFeeds.events.tryAgain")}
                  onClick={again}
                />
              </div>
            ) : null
          ) : tests.length === 0 ? (
            <p className="mf-quiet">{t("web.machineFeeds.test.none")}</p>
          ) : (
            <table className="loc-table mf-table mf-tests">
              <thead>
                <tr>
                  <th scope="col">{t("web.machineFeeds.test.received")}</th>
                  <th scope="col">{t("web.machineFeeds.test.readsAs")}</th>
                  <th scope="col">{t("web.machineFeeds.test.result")}</th>
                </tr>
              </thead>
              <tbody>
                {tests.map((test) => (
                  <tr key={test.id}>
                    <td className="webhook-mono">
                      {test.sent.signal} {sentText(test.sent)}
                    </td>
                    <td data-label={t("web.machineFeeds.test.readsAs")}>
                      {testReadAs(test, timeZone)}
                    </td>
                    <td data-label={t("web.machineFeeds.test.result")}>
                      <Result
                        result={test.result}
                        word={testResultText(test.result)}
                        reason={reasonText(test)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      }
      actions={
        <>
          <Secondary
            busy={busy}
            label={t("web.machineFeeds.test.close")}
            onClick={onClose}
          />
          <Primary
            busy={busy}
            online={online}
            label={t("web.machineFeeds.test.go")}
            busyLabel={t("web.machineFeeds.test.go")}
          />
        </>
      }
    />
  );
}
