import { useEffect, useState } from "react";

/** A save's failure, dropped offline so it never comes back on reconnect. */
export function useFailedSave<T>(online: boolean) {
  const [failed, setFailed] = useState<T | null>(null);
  useEffect(() => {
    if (!online) setFailed(null);
  }, [online]);
  return [failed, setFailed] as const;
}
