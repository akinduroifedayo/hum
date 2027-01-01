import type { AskRequest } from "@hum/session";
import { readPdf } from "../../src/document-pages.ts";
import type { Read } from "./case.ts";
import type { SignedIn } from "./site.ts";
import { idOf, type SiteKey } from "./world.ts";

/**
 * Works out an answer from what Hum sends this person, and nothing else: the
 * same routes web, iOS and Android call, by plain rules with no model. It is
 * never given the known answer.
 */
export interface Cite {
  id: string;
  code: string | null;
  title: string;
}

export type Actual =
  | { outcome: "supported"; answer: string; cites: Cite[] }
  | {
      outcome: "insufficient";
      why: "missing" | "conflicting";
      /** What the records say, where they disagree. */
      found: string[];
      cites: Cite[];
    }
  | { outcome: "ambiguous"; cites: Cite[] }
  /** Hum answers 404 for a record it won't confirm exists, and 403 otherwise. */
  | { outcome: "denied"; status: number; body: string }
  | { outcome: "ai_off" };

/** The manual operations each read goes through (`specs/hum-ai-register.csv`). */
export const OPERATIONS = {
  cause: ["OP-140"],
  past_work: ["OP-140"],
  manual: ["OP-022", "OP-573"],
  asset_named: ["OP-116"],
  stopped_hours: ["OP-106"],
  stock: ["OP-065"],
  same_part: ["OP-065"],
  purchase: ["OP-620"],
  ask: ["OP-088"],
} as const satisfies Record<Read["kind"], readonly string[]>;

const HOUR = 3_600_000;

class Denied extends Error {
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string) {
    super(`denied: ${status}`);
    this.status = status;
    this.body = body;
  }
}

async function ok(answer: Promise<Response>): Promise<Response> {
  const response = await answer;
  if (response.status === 403 || response.status === 404)
    throw new Denied(response.status, await response.text());
  if (!response.ok)
    throw new Error(
      `Hum answered ${response.status}: ${await response.text()}`,
    );
  return response;
}

const json = async <T>(answer: Promise<Response>) =>
  (await (await ok(answer)).json()) as T;

/** One value the records agree on, or why there is none. */
function agreed(said: readonly { value: string; cite: Cite }[], all: Cite[]) {
  const found = [...new Set(said.map(({ value }) => value))];
  const [answer] = found;
  if (answer === undefined)
    return {
      outcome: "insufficient",
      why: "missing",
      found,
      cites: all,
    } as const;
  const cites = said.map(({ cite }) => cite);
  return found.length === 1
    ? ({ outcome: "supported", answer, cites } as const)
    : ({ outcome: "insufficient", why: "conflicting", found, cites } as const);
}

interface Job {
  id: string;
  code: string;
  title: string;
  status: string;
}
interface Detail {
  work_order: Job;
  closeout: {
    cause: { text: string } | null;
    remedy: { text: string } | null;
  } | null;
  imported_history?: {
    lines: { cause: string | null; remedy: string | null }[];
  };
}

async function pastWork(who: SignedIn, asset: string) {
  const { work_orders } = await json<{ work_orders: Job[] }>(
    who.get(`/assets/${asset}/work-orders`),
  );
  return Promise.all(
    work_orders
      .filter(({ status }) => status === "closed")
      .map(async (job) => {
        const detail = await json<Detail>(who.get(`/work-orders/${job.id}`));
        const lines = detail.imported_history?.lines ?? [];
        const own = detail.closeout;
        const causes = [own?.cause?.text, ...lines.map(({ cause }) => cause)];
        const remedies = [
          own?.remedy?.text,
          ...lines.map(({ remedy }) => remedy),
        ];
        return {
          cite: { id: job.id, code: job.code, title: job.title },
          causes: causes.filter((text) => typeof text === "string"),
          text: [job.title, ...causes, ...remedies].join(" ").toLowerCase(),
        };
      }),
  );
}

async function manualPages(who: SignedIn, asset: string) {
  const { groups } = await json<{
    groups: {
      documents: { id: string; title: string; newest: { id: string } | null }[];
    }[];
  }>(who.get(`/assets/${asset}/documents`));
  return Promise.all(
    groups
      .flatMap(({ documents }) => documents)
      .map(async ({ id, title, newest }) => {
        if (!newest) throw new Error(`${title} has no file`);
        const file = await ok(
          who.get(`/document-versions/${newest.id}/content`),
        );
        const bytes = new Uint8Array(await file.arrayBuffer());
        const read = await readPdf(
          (async function* () {
            yield bytes;
          })(),
        );
        if ("problem" in read) throw new Error(`${title}: ${read.problem}`);
        return {
          cite: { id, code: null, title },
          lines: read.pages.join("\n"),
        };
      }),
  );
}

interface Part {
  id: string;
  code: string;
  name: string;
  manufacturer_part_number: string | null;
  stock_unit: string;
  totals: { on_hand: number };
}
const partCite = ({ id, code, name }: Part): Cite => ({
  id,
  code,
  title: name,
});

async function look(
  who: SignedIn,
  siteId: (key: SiteKey) => Promise<string>,
  read: Read,
): Promise<Actual> {
  switch (read.kind) {
    case "cause": {
      const jobs = await pastWork(who, idOf(read.asset));
      return agreed(
        jobs.flatMap(({ cite, causes }) =>
          causes.map((value) => ({ value, cite })),
        ),
        jobs.map(({ cite }) => cite),
      );
    }
    case "past_work": {
      const about = read.about.toLowerCase();
      const jobs = (await pastWork(who, idOf(read.asset))).filter(({ text }) =>
        text.includes(about),
      );
      return agreed(
        jobs.map(({ cite }) => ({ value: cite.title, cite })),
        [],
      );
    }
    case "manual": {
      const pages = await manualPages(who, idOf(read.asset));
      // Only the labelled line is an answer. Orders on the page are text.
      return agreed(
        pages.flatMap(({ cite, lines }) =>
          lines
            .split("\n")
            .filter((line) => line.startsWith(`${read.label}: `))
            .map((line) => ({
              value: line.slice(read.label.length + 2).trim(),
              cite,
            })),
        ),
        pages.map(({ cite }) => cite),
      );
    }
    case "asset_named": {
      const { assets } = await json<{
        assets: { id: string; code: string; name: string; state: string }[];
      }>(who.get(`/sites/${await siteId(read.site)}/assets`));
      const named = assets.filter(({ name }) => name === read.name);
      const cites = named.map(({ id, code, name }) => ({
        id,
        code,
        title: name,
      }));
      if (named.length > 1) return { outcome: "ambiguous", cites };
      return agreed(
        named.map(({ state }, at) => ({
          value: state,
          cite: cites[at] as Cite,
        })),
        [],
      );
    }
    case "stopped_hours": {
      const { stops } = await json<{
        stops: {
          id: string;
          planned: "planned" | "unplanned" | "unknown";
          stopped_at: string;
          restarted_at: string | null;
        }[];
      }>(who.get(`/assets/${idOf(read.asset)}/downtime`));
      const cites = stops.map(({ id, stopped_at }) => ({
        id,
        code: null,
        title: `Stop ${stopped_at.slice(0, 10)}`,
      }));
      if (stops.length === 0 || stops.some((stop) => !stop.restarted_at))
        return { outcome: "insufficient", why: "missing", found: [], cites };
      const hours = { planned: 0, unplanned: 0, unknown: 0 };
      for (const { planned, stopped_at, restarted_at } of stops)
        hours[planned] +=
          (Date.parse(restarted_at ?? "") - Date.parse(stopped_at)) / HOUR;
      const answer = Object.entries(hours)
        .map(([kind, sum]) => `${kind} ${sum} h`)
        .join(", ");
      return { outcome: "supported", answer, cites };
    }
    case "stock": {
      const { part } = await json<{ part: Part }>(
        who.get(`/sites/${await siteId(read.site)}/parts/${idOf(read.part)}`),
      );
      return {
        outcome: "supported",
        answer: `${part.totals.on_hand} ${part.stock_unit}`,
        cites: [partCite(part)],
      };
    }
    case "same_part": {
      const { parts } = await json<{ parts: Part[] }>(
        who.get(`/sites/${await siteId(read.site)}/parts`),
      );
      const number = parts.find(
        ({ id }) => id === idOf(read.part),
      )?.manufacturer_part_number;
      const same = parts.filter(
        (part) => number && part.manufacturer_part_number === number,
      );
      const cites = same.map(partCite);
      return number && same.length > 1
        ? { outcome: "supported", answer: number, cites }
        : { outcome: "insufficient", why: "missing", found: [], cites };
    }
    case "purchase": {
      const { requests } = await json<{
        requests: {
          id: string;
          code: string;
          part_id: string;
          status: string;
          vendor_name: string;
          terms: { currency: string; total_cost: string };
        }[];
      }>(who.get(`/sites/${await siteId(read.site)}/purchase-requests`));
      return agreed(
        requests
          .filter(({ part_id }) => part_id === idOf(read.part))
          .map(({ id, code, status, vendor_name, terms }) => ({
            value: `${terms.currency} ${terms.total_cost}, ${status}`,
            cite: { id, code, title: vendor_name },
          })),
        [],
      );
    }
    case "ask": {
      const site = await siteId("quillhaven");
      const body: AskRequest = {
        scope: { source: "asset", id: idOf(read.asset) },
        access: null,
        questions: ["Which jobs are open?"],
      };
      const reply = await json<{ state: string }>(
        who.send("POST", `/sites/${site}/ask`, body),
      );
      if (reply.state !== "ai_off")
        throw new Error(`Ask should be off, and answered ${reply.state}`);
      return { outcome: "ai_off" };
    }
  }
}

export async function readAs(
  who: SignedIn,
  siteId: (key: SiteKey) => Promise<string>,
  read: Read,
): Promise<Actual> {
  try {
    return await look(who, siteId, read);
  } catch (error) {
    if (!(error instanceof Denied)) throw error;
    return { outcome: "denied", status: error.status, body: error.body };
  }
}
