import { partsBarBlocked } from "@hum/session";

/** Check at press time so an already mounted button works again at 500 ms. */
export function barPress<Args extends unknown[]>(
  press: (...args: Args) => void,
) {
  return (...args: Args) => {
    if (!partsBarBlocked()) press(...args);
  };
}
