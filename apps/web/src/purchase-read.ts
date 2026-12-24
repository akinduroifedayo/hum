import { useCallback, useEffect, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import {
  type PurchaseProblem,
  purchaseProblem,
} from "./purchase-stock-alert.ts";

const call = createCaller(humFetch, () => null);

export type PurchaseRead<T> = {
  key: string;
  attempt: number;
  value?: T | undefined;
  problem?: PurchaseProblem | undefined;
};

export type PurchaseHold = "checking" | "blocked";

export function nextPurchaseRead<T>(
  previous: PurchaseRead<T> | undefined,
  { key, attempt }: { key: string; attempt: number },
  answer: { value: T } | { problem: PurchaseProblem },
): PurchaseRead<T> {
  if ("value" in answer) return { key, attempt, value: answer.value };
  const kept =
    answer.problem === "failed" && previous?.key === key
      ? previous.value
      : undefined;
  return { key, attempt, value: kept, problem: answer.problem };
}

export function purchaseReadState<T>(
  read: PurchaseRead<T> | undefined,
  now: { key: string; attempt: number; online: boolean },
): {
  value?: T | undefined;
  problem?: PurchaseProblem | undefined;
  loading: boolean;
  hold: PurchaseHold | undefined;
} {
  const last = read?.key === now.key ? read : undefined;
  const current = last?.attempt === now.attempt;
  return {
    value: last?.value,
    problem: now.online ? last?.problem : undefined,
    loading: now.online && !last,
    hold:
      !now.online || (current && last.problem)
        ? "blocked"
        : current
          ? undefined
          : "checking",
  };
}

export function usePurchaseRead<T>(
  path: string,
  parse: (body: unknown, site: string, id: string) => T,
  { site, id, online }: { site: string; id: string; online: boolean },
) {
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<PurchaseRead<T>>();
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    if (!online) {
      setRead((last) => last && { ...last, attempt: -1 });
      return;
    }
    const controller = new AbortController();
    void call(path, { method: "GET", signal: controller.signal }, (body) =>
      parse(body, site, id),
    ).then((answer) => {
      if (controller.signal.aborted) return;
      setRead((previous) =>
        nextPurchaseRead(
          previous,
          { key: path, attempt },
          answer.ok
            ? { value: answer.value }
            : { problem: purchaseProblem(answer.error) },
        ),
      );
    });
    return () => controller.abort();
  }, [path, parse, site, id, online, attempt]);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [reload]);
  return {
    ...purchaseReadState(read, { key: path, attempt, online }),
    attempt,
    reload,
  };
}
