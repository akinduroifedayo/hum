import type {
  PmCoverageAnswer,
  PmExceptionFailure,
  PmExceptionRequest,
} from "@hum/session";
import { pmExceptionRereads } from "@hum/session";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPmCoverageApi } from "../pm-coverage-api.ts";
import { SIGNED_OUT, usePmRead } from "../pms/usePms.ts";

export type PmExceptionResult =
  | { ok: true }
  | {
      ok: false;
      error: PmExceptionFailure;
      /** Coverage read after the refusal; null when it wasn't or couldn't be. */
      now: PmCoverageAnswer | null;
    };

/**
 * Coverage is only ever about now. Without a connection, or after a read that
 * failed, there is no view at all, never an earlier one.
 */
export function usePmCoverage({
  may,
  siteId,
  active,
  online,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createPmCoverageApi(), []);
  const load = useCallback(() => api.read(siteId), [api, siteId]);
  const read = usePmRead(siteId, active && may, online, load, onSignedOut);
  const { saved, put } = read;
  /** When the view that a lost connection ended was read. */
  const [ended, setEnded] = useState<string | null>(null);
  const at = saved?.at ?? null;
  useEffect(() => {
    if (!online) setEnded(at);
  }, [online, at]);
  const view =
    online && saved && !read.failed && at !== ended ? saved.value : null;

  const write = useCallback(
    async (request: PmExceptionRequest): Promise<PmExceptionResult> => {
      const result = await api.write(siteId, request);
      if (result.ok) {
        put(result.value);
        return { ok: true };
      }
      const { error } = result;
      if (SIGNED_OUT.includes(error.error)) {
        onSignedOut();
        return { ok: false, error, now: null };
      }
      if (!pmExceptionRereads(error)) return { ok: false, error, now: null };
      const again = await api.read(siteId);
      if (again.ok) put(again.value);
      return { ok: false, error, now: again.ok ? again.value : null };
    },
    [api, siteId, put, onSignedOut],
  );

  return {
    online,
    view,
    failed: read.failed,
    busy: read.busy,
    reload: read.reload,
    write,
  };
}

export type PmCoverage = ReturnType<typeof usePmCoverage>;
