import { errorKind } from "./webhook-delivery.ts";
import type { WebhookSetup } from "./webhook-setup.ts";

/**
 * Sends what is due (#1490; Webhook rules 5 and 8), or nothing at all while no
 * payload is built: a reader without one would mark each event as handled.
 * One pass at a time looks for work. Each receiver's send then runs by itself,
 * so one that doesn't answer holds up no other.
 */
export function startWebhookWorker(
  setup: Pick<WebhookSetup, "delivers" | "startDue">,
  everyMs = 1000,
) {
  if (!setup.delivers()) return undefined;
  let stopped = false;
  let looking: Promise<void> | null = null;
  const sending = new Set<Promise<unknown>>();
  // An error's own text can hold an address or what was sent.
  const failed = (error: unknown) =>
    console.error("could not send webhooks:", errorKind(error));

  async function pass() {
    try {
      for (const started of await setup.startDue()) {
        const send = started.then(
          () => {
            sending.delete(send);
            // Its receiver may have more waiting.
            look();
          },
          (error) => {
            sending.delete(send);
            failed(error);
          },
        );
        sending.add(send);
      }
    } catch (error) {
      failed(error);
    }
  }
  function look() {
    if (stopped || looking) return;
    looking = pass().finally(() => {
      looking = null;
    });
  }
  const timer = setInterval(look, everyMs).unref();

  return {
    /** Starts nothing more, and waits for each send's answer to be written. */
    async stop() {
      stopped = true;
      clearInterval(timer);
      await looking;
      await Promise.all(sending);
    },
  };
}
