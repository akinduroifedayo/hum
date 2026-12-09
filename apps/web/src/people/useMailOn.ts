import { useEffect, useState } from "react";
import type { PeopleApi } from "../people-api.ts";

/**
 * Whether the selected site has a mail service, read from its mail-service
 * endpoint before an add or restore (#413): the helper under the button says
 * who sends the link next. Off until the read answers, and Off if it fails,
 * so the helper never promises an email Hum won't send.
 */
export function useMailOn(api: Pick<PeopleApi, "mailOn">, siteId: string) {
  const [mailOn, setMailOn] = useState(false);
  useEffect(() => {
    let live = true;
    setMailOn(false);
    api.mailOn(siteId).then((on) => {
      if (live) setMailOn(on);
    });
    return () => {
      live = false;
    };
  }, [api, siteId]);
  return mailOn;
}
