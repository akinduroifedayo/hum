import {
  defaultPrioritySetting,
  type RequestSuggestion,
  type SiteRequest,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import type { QueuedRequest } from "../src/requests/offline.ts";
import type { PhoneRequests } from "../src/requests/RequestsSection.tsx";
import type { Look } from "./draw-part.ts";
import { type At, tap, typeIn } from "./phone-requests-1358-draw.ts";
import { type Drawn, h } from "./render-bar.ts";

// Every state the request screens show, with invented requests.

export const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
export const MOTOR = "0a1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
export const HALL = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const PERSON = "request:abc";
const id = (kind: string, n: number) =>
  `${kind}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const NOW = Date.parse("2026-12-04T12:00:00.000Z");
const press = () => {};

export const request = (
  n: number,
  over: Partial<SiteRequest> = {},
): SiteRequest => ({
  id: id("a", n),
  site_id: SITE,
  asset_id: MOTOR,
  location_id: HALL,
  description: "Grinding noise from the drive end. It gets louder when loaded.",
  state: "sent",
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at: `2026-12-04T0${n}:38:00.000Z`,
  created_by: PERSON,
  photos: [],
  ...over,
});
const photo = (n: number, verified = true) => ({
  id: id("b", n),
  verified_at: verified ? "2026-12-04T08:00:00.000Z" : null,
});

const order = (n: number, over: object = {}) => ({
  id: id("c", n),
  code: `WO-104${n}`,
  title: "Replace the drive end bearing",
  status: "scheduled" as const,
  priority: 2 as const,
  asset_id: MOTOR,
  ...over,
});
export const orders = [
  order(2),
  order(3, {
    title: "Weekly belt check",
    asset_id: id("9", 1),
    priority: 3,
    code: null,
  }),
];
export const suggestion = (
  n: number,
  over: Partial<RequestSuggestion> = {},
): RequestSuggestion => ({
  id: id("e", n),
  request_id: id("a", n),
  request_version: 1,
  urgency: { value: "high", reason: "The noise gets louder under load." },
  duplicate: {
    work_order_id: id("c", 2),
    reason: "Both name the drive end bearing.",
  },
  related_request_id: null,
  ...over,
});
const queued = (
  n: number,
  kind: "approve" | "merge" | "reject",
  state: "saved_on_device" | "queued" | "uploading" | "sent",
) =>
  ({
    change_id: id("f", n),
    request_id: id("a", n),
    state,
    made_at: "2026-12-04T11:00:00.000Z",
    decision:
      kind === "approve"
        ? {
            kind,
            work_order_id: id("c", 9),
            title: "Grinding noise",
            work_type: "corrective",
            urgency: "high",
          }
        : kind === "merge"
          ? { kind, work_order_id: id("c", 2) }
          : { kind, reason: "Already fixed." },
  }) as unknown as PhoneRequests["data"]["rows"][number]["queued"];

type Rows = PhoneRequests["data"]["rows"];
export const inbox = (
  rows: Rows,
  over: Partial<PhoneRequests> = {},
): PhoneRequests => ({
  data: { rows, toDecide: rows.filter((r) => !r.queued).length },
  content: (photoId) => ({ uri: `https://photos.example/${photoId}` }),
  online: true,
  audit: null,
  suggestions: {},
  orders,
  placeOf: ({ asset_id }) => (asset_id ? "AST-0307" : "Packaging Hall"),
  pictureOf: ({ asset_id }) =>
    asset_id
      ? {
          assetId: asset_id,
          name: "Drive motor M-307",
          mainPhoto: { kind: "media", id: id("d", 1) },
          type: { drawing: null },
        }
      : null,
  timeZone: "Europe/London",
  setting: defaultPrioritySetting,
  criticalityOf: () => ({
    safety: 5,
    production: 5,
    quality: 3,
    repairCost: 3,
  }),
  decide: press,
  takeBack: press,
  ...over,
});

const row = (
  over: Partial<SiteRequest> = {},
  decision: Rows[number]["queued"] = null,
  n = 1,
): Rows[number] => ({ request: request(n, over), queued: decision });

/** The list of requests to decide. */
export const list = (
  at: At,
  look: Look,
  rows: Rows = [
    row({ photos: [photo(1), photo(2)] }),
    row(
      {
        asset_id: null,
        description: "The hall door does not close.",
        photos: [],
      },
      null,
      2,
    ),
    row(
      { description: "Belt slips at start." },
      queued(3, "approve", "queued"),
      3,
    ),
    row(
      { description: "Guard is loose." },
      queued(4, "reject", "uploading"),
      4,
    ),
  ],
) =>
  at(
    "RequestsSection.tsx",
    "RequestsSection",
    look,
  )({
    requests: inbox(rows, { suggestions: { [id("a", 1)]: suggestion(1) } }),
    now: NOW,
    waiting: new Set([id("a", 2)]),
    onOpen: press,
  });

type Step = (drawn: Drawn) => void;

/** One request, opened, after `steps` are done on it. */
export const record = (
  at: At,
  look: Look,
  {
    requests,
    agent,
    steps = [],
    onDone = press,
    extra = {},
  }: {
    requests: PhoneRequests;
    agent?: unknown;
    steps?: Step[];
    onDone?: () => void;
    extra?: Record<string, unknown>;
  },
): Drawn => {
  const show = at("RequestsSection.tsx", "RequestSheet", look, extra);
  const props = {
    row: requests.data.rows[0],
    requests,
    now: NOW,
    agent,
    onChanged: press,
    onDone,
    onOpenOrder: press,
  };
  let drawn = show(props);
  for (const step of steps) {
    step(drawn);
    drawn = show(props);
  }
  return drawn;
};

const pressed =
  (label: string): Step =>
  (drawn) =>
    tap(drawn, label);
const typed =
  (label: string, text: string): Step =>
  (drawn) =>
    typeIn(drawn, label, text);

export const suggested = (over: Partial<PhoneRequests> = {}) =>
  inbox(
    [
      row({ photos: [photo(1), photo(2)] }),
      row({ description: "Motor is loud." }, null, 2),
    ],
    {
      audit: {} as PhoneRequests["audit"],
      suggestions: {
        [id("a", 1)]: suggestion(1, { related_request_id: id("a", 2) }),
      },
      ...over,
    },
  );
const plain = (over: Partial<SiteRequest> = {}) => inbox([row(over)]);
const agent = h("HumText", { type: "body", children: "(an agent's proposal)" });

// The person who asked --------------------------------------------------------

type Entry = Record<string, unknown>;
const label = (
  kind: "asset" | "location",
  labelId: string,
  name: string,
  code: string,
  over: Entry = {},
) => ({
  id: labelId,
  site_id: SITE,
  version: 1,
  data: { kind, name, code, ...over },
});
const refusedChange = (
  n: number,
  detail: string,
  table: "request" | "media",
  fields: Entry,
  record_id: string,
) => ({
  reason: "invalid",
  detail,
  change: { change_id: id("f", n), table, record_id, fields },
});

/** This phone's own copy, as far as the request screens read it. */
export function phone({
  sync = {},
  refused = [],
  outbox = [],
  media = [],
  sentPhotos = 0,
  orders: linked = [],
}: {
  sync?: Record<string, string>;
  refused?: unknown[];
  outbox?: unknown[];
  media?: { id: string; path: string | null }[];
  sentPhotos?: number;
  orders?: { id: string; status: string }[];
} = {}) {
  const calls: [string, ...unknown[]][] = [];
  const log =
    (name: string, answer?: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return answer;
    };
  let left = refused as { change: { change_id: string } }[];
  const store = {
    confirmedRecords: (table: string) =>
      table === "request_label"
        ? [
            label("asset", MOTOR, "Drive motor M-307", "AST-0307"),
            label("location", HALL, "Packaging Hall", "LOC-0004"),
          ]
        : table === "request_work_order"
          ? linked.map((o) => ({
              id: o.id,
              site_id: SITE,
              data: { status: o.status },
            }))
          : table === "media"
            ? Array.from({ length: sentPhotos }, (_, i) => ({
                id: id("b", 20 + i),
                site_id: SITE,
                data: { request_id: id("a", 1) },
              }))
            : [],
    recordSyncState: (_table: string, recordId: string) =>
      sync[recordId] ?? "synced",
    notApplied: () => left,
    mediaOn: () => media,
    outbox: () => outbox,
    resend: log("resend"),
    discard: (changeId: string) => {
      calls.push(["discard", changeId]);
      left = left.filter(({ change }) => change.change_id !== changeId);
    },
    withdraw: log("withdraw", true),
    update: log("update"),
  };
  return { store: store as unknown as DeviceStore, calls };
}

export const mine = (
  requests: SiteRequest[],
  over: Record<string, unknown> = {},
) => ({
  store: phone().store,
  queued: [] as QueuedRequest[],
  onWrite: press,
  siteId: SITE,
  requests,
  unread: new Set<string>(),
  onRead: press,
  onRequest: press,
  canEdit: true,
  readsSite: false,
  photoLimit: 5,
  onPhoto: async () => null,
  ...over,
});
export const waitingReport = (
  over: Partial<QueuedRequest> = {},
): QueuedRequest => ({
  id: id("a", 8),
  label: { kind: "asset", id: MOTOR },
  description: "Oil on the floor by the motor.",
  madeAt: "2026-12-04T10:00:00.000Z",
  formerSite: false,
  sync: "queued",
  refusal: null,
  ...over,
});

export const ownList = [
  request(1),
  request(2, {
    asset_id: null,
    description: "The hall door does not close.",
    state: "approved",
    work_order_id: id("c", 2),
  }),
  request(3, { description: "Belt slips at start.", state: "merged" }),
  request(4, {
    description: "Guard is loose.",
    state: "rejected",
    reject_reason: "Already fixed.",
  }),
];

const pages = (
  at: At,
  look: Look,
  data: unknown,
  {
    initial,
    steps = [],
    extra = {},
    ...over
  }: {
    initial?: string;
    steps?: Step[];
    extra?: Record<string, unknown>;
    [prop: string]: unknown;
  } = {},
): Drawn => {
  const show = at(
    "MyRequests.tsx",
    "MyRequests",
    look,
    // On signal, and the last refresh came through.
    {
      useShellStatus: () => ({
        sync: { kind: "synced", ago: "just-now" },
        connection: "online",
        syncError: null,
      }),
      ...extra,
    },
  );
  const props = { data, initial, onClose: press, ...over };
  let drawn = show(props);
  for (const step of steps) {
    step(drawn);
    drawn = show(props);
  }
  return drawn;
};
export const myRequests = pages;

/** One of the person's own requests, opened. */
export const own = (
  at: At,
  look: Look,
  over: Partial<SiteRequest> = {},
  data: Record<string, unknown> = {},
  steps: Step[] = [],
) =>
  pages(at, look, mine([request(1, over)], data), {
    initial: id("a", 1),
    steps,
  });

export const badText = () =>
  refusedChange(
    1,
    "request_description_invalid",
    "request",
    { description: "x" },
    id("a", 1),
  );
export const tooMany = (n: number) =>
  refusedChange(
    n,
    "request_too_many_photos",
    "media",
    { request_id: id("a", 1) },
    id("b", n),
  );
export const kept = (n: number) => ({
  id: id("b", n),
  path: `file:///kept-${n}.jpg`,
});

// Reporting a problem ---------------------------------------------------------

export const sheet = async (
  at: At,
  look: Look,
  {
    steps = [],
    ...over
  }: { steps?: (Step | "answer")[]; [prop: string]: unknown } = {},
): Promise<Drawn> => {
  const show = at("ReportProblemSheet.tsx", "ReportProblemSheet", look);
  const props = {
    origin: "qr",
    siteName: "Dallas Plant 02",
    place: {
      kind: "asset",
      id: MOTOR,
      name: "Drive motor M-307",
      code: "AST-0307",
      path: ["Packaging Hall", "Line 4"],
    },
    photoLimit: 2,
    paused: false,
    onClose: press,
    onSend: () => new Promise(() => {}),
    ...over,
  };
  let drawn = show(props);
  for (const step of steps) {
    if (step === "answer") await new Promise((done) => setImmediate(done));
    else step(drawn);
    drawn = show(props);
  }
  return drawn;
};

const photos = (
  at: At,
  look: Look,
  over: Record<string, unknown> = {},
  steps: Step[] = [],
): Drawn => {
  const show = at("RequestPhotos.tsx", "RequestPhotos", look);
  const props = {
    ids: [id("b", 1)],
    content: (photoId: string) => ({
      uri: `https://photos.example/${photoId}`,
    }),
    online: true,
    ...over,
  };
  let drawn = show(props);
  for (const step of steps) {
    step(drawn);
    drawn = show(props);
  }
  return drawn;
};

type Show = (at: At, look: Look) => Drawn | Promise<Drawn>;

export const shows: Record<string, Show> = {
  "requests to decide": (at, look) => list(at, look),

  "a request": (at, look) => record(at, look, { requests: plain() }),
  "a request at a place, with no machine": (at, look) =>
    record(at, look, { requests: plain({ asset_id: null }) }),
  "a request with photos, Hum's suggestion, a likely match, an agent's proposal and activity":
    (at, look) => record(at, look, { requests: suggested(), agent }),
  "a request whose photo is still on its way": (at, look) =>
    record(at, look, { requests: plain({ photos: [photo(1, false)] }) }),
  "a request whose photos this phone can't show": (at, look) =>
    record(at, look, {
      requests: inbox([row({ photos: [photo(1)] })], { content: undefined }),
    }),
  "a request with a photo and no signal": (at, look) =>
    record(at, look, {
      requests: inbox([row({ photos: [photo(1)] })], { online: false }),
    }),
  "a request, its activity": (at, look) =>
    record(at, look, { requests: suggested(), steps: [pressed("Activity")] }),

  "approving it": (at, look) =>
    record(at, look, {
      requests: plain(),
      steps: [pressed("Approve into work order")],
    }),
  "approving it with Hum's urgency": (at, look) =>
    record(at, look, {
      requests: suggested(),
      steps: [pressed("Approve into work order")],
    }),
  "approving it with no title and no urgency": (at, look) =>
    record(at, look, {
      requests: plain(),
      steps: [
        pressed("Approve into work order"),
        typed("Title", " "),
        pressed("Approve and create work order"),
      ],
    }),

  "merging it": (at, look) =>
    record(at, look, {
      requests: plain(),
      steps: [pressed("Merge into a work order")],
    }),
  "merging it, none picked": (at, look) =>
    record(at, look, {
      requests: plain(),
      steps: [
        pressed("Merge into a work order"),
        pressed("Pick the work order to merge into."),
      ],
    }),
  "merging it into Hum's match, with another request": (at, look) =>
    record(at, look, {
      requests: suggested(),
      steps: [pressed("Merge into a work order")],
    }),
  "merging it when no work is open": (at, look) =>
    record(at, look, {
      requests: inbox([row()], { orders: [] }),
      steps: [pressed("Merge into a work order")],
    }),

  "rejecting it": (at, look) =>
    record(at, look, { requests: plain(), steps: [pressed("Reject")] }),
  "rejecting it with no reason": (at, look) =>
    record(at, look, {
      requests: plain(),
      steps: [pressed("Reject"), pressed("Reject request")],
    }),

  "a decision waiting to be sent": (at, look) =>
    record(at, look, {
      requests: inbox([row({}, queued(1, "approve", "saved_on_device"))]),
      agent,
    }),
  "a decision being sent": (at, look) =>
    record(at, look, {
      requests: inbox([row({}, queued(1, "merge", "uploading"))]),
    }),
  "a decision waiting to be sent, rejected": (at, look) =>
    record(at, look, {
      requests: inbox([row({}, queued(1, "reject", "queued"))]),
    }),

  "my requests": (at, look) =>
    pages(
      at,
      look,
      mine(ownList, {
        store: phone({
          sync: { [id("a", 1)]: "queued", [id("a", 3)]: "needs_review" },
        }).store,
        unread: new Set([id("a", 2)]),
        queued: [
          waitingReport(),
          waitingReport({
            id: id("a", 9),
            refusal: { detail: "request_paused" },
            sync: "needs_review",
          }),
        ],
      }),
      {
        filter: {
          value: "all",
          unread: new Set([id("a", 2)]),
          onChange: press,
        },
      },
    ),
  "my requests, none yet": (at, look) => pages(at, look, mine([])),
  "my requests, none unread": (at, look) =>
    pages(at, look, mine(ownList), {
      filter: { value: "unread", unread: new Set(), onChange: press },
    }),
  "my requests, more than a screen holds": (at, look) =>
    pages(at, look, mine([1, 2, 3, 4, 5, 6, 7, 8].map((n) => request(n)))),
  "my requests with no site": (at, look) =>
    pages(at, look, {
      store: phone().store,
      onWrite: press,
      siteId: null,
      queued: [waitingReport({ formerSite: true })],
    }),
  "my requests on Home": (at, look) =>
    at(
      "MyRequests.tsx",
      "MyRequestsEntry",
      look,
    )({ unread: true, onOpen: press }),

  "my report, waiting to be sent": (at, look) =>
    pages(
      at,
      look,
      mine([], {
        queued: [waitingReport()],
        store: phone({ media: [kept(1), kept(2)] }).store,
      }),
      { initial: id("a", 8) },
    ),
  "my report, sent from a paused label": (at, look) =>
    pages(
      at,
      look,
      mine([], {
        queued: [
          waitingReport({
            refusal: { detail: "request_paused" },
            sync: "needs_review",
          }),
        ],
      }),
      { initial: id("a", 8) },
    ),
  "my report, its label gone": (at, look) =>
    pages(
      at,
      look,
      mine([], {
        queued: [
          waitingReport({
            refusal: { detail: "request_label" },
            sync: "needs_review",
          }),
        ],
      }),
      { initial: id("a", 8) },
    ),
  "my report, its words kept": (at, look) =>
    pages(at, look, mine([], { queued: [waitingReport({ copyPaths: [] })] }), {
      initial: id("a", 8),
    }),
  "my report, its photos kept": (at, look) =>
    pages(
      at,
      look,
      mine([], {
        queued: [waitingReport({ copyPaths: ["file:///kept-1.jpg"] })],
      }),
      { initial: id("a", 8) },
    ),

  "my request, sent": (at, look) => own(at, look),
  "my request, sent, on a phone that can't change it": (at, look) =>
    own(at, look, {}, { canEdit: false }),
  "my request, approved, its work in progress": (at, look) =>
    own(
      at,
      look,
      { state: "approved", work_order_id: id("c", 2) },
      {
        store: phone({
          orders: [{ id: id("c", 2), status: "in_progress" }],
        }).store,
      },
    ),
  "my request, merged": (at, look) => own(at, look, { state: "merged" }),
  "my request, rejected": (at, look) =>
    own(at, look, { state: "rejected", reject_reason: "Already fixed." }),
  "my request, changing its words": (at, look) =>
    own(at, look, {}, {}, [pressed("Edit what’s wrong")]),
  "my request, its words taken away": (at, look) =>
    own(at, look, {}, {}, [
      pressed("Edit what’s wrong"),
      typed("What’s wrong?", " "),
    ]),
  "my request, a correction waiting to be sent": (at, look) =>
    own(
      at,
      look,
      {},
      {
        store: phone({
          outbox: [
            {
              state: "queued",
              change: {
                change_id: id("f", 5),
                resends: id("f", 1),
                table: "request",
                record_id: id("a", 1),
                fields: { description: "The bearing at the drive end grinds." },
              },
            },
          ],
        }).store,
      },
    ),
  "my request, its words sent back": (at, look) =>
    own(at, look, {}, { store: phone({ refused: [badText()] }).store }),
  "my request, correcting its words": (at, look) =>
    own(at, look, {}, { store: phone({ refused: [badText()] }).store }, [
      pressed("Correct and resend"),
    ]),
  "my request, a change that came too late": (at, look) =>
    own(
      at,
      look,
      { state: "approved" },
      { store: phone({ refused: [badText()] }).store },
    ),
  "my request, a photo sent back": (at, look) =>
    own(
      at,
      look,
      {},
      {
        photoLimit: null,
        store: phone({ refused: [tooMany(1)], media: [kept(1)] }).store,
      },
    ),
  "my request, too many photos": (at, look) =>
    own(
      at,
      look,
      {},
      {
        store: phone({
          refused: [tooMany(1), tooMany(2)],
          media: [kept(1), kept(2)],
          sentPhotos: 4,
        }).store,
      },
    ),
  "my request, choosing which photos stay": (at, look) =>
    own(
      at,
      look,
      {},
      {
        store: phone({
          refused: [tooMany(1), tooMany(2)],
          media: [kept(1), kept(2)],
          sentPhotos: 4,
        }).store,
      },
      [pressed("Correct and resend")],
    ),
  "my request, no photo stays": (at, look) =>
    own(
      at,
      look,
      {},
      {
        store: phone({
          refused: [tooMany(1)],
          media: [kept(1)],
          sentPhotos: 5,
        }).store,
      },
      [pressed("Correct and resend"), pressed("Remove")],
    ),
  "my request, a change thrown away": (at, look) =>
    own(at, look, {}, { store: phone({ refused: [badText()] }).store }, [
      pressed("Discard"),
    ]),

  "a problem to report": (at, look) => sheet(at, look),
  "a problem to report, opened from a machine": (at, look) =>
    sheet(at, look, { origin: "asset" }),
  "a problem to report, its label not on this phone": (at, look) =>
    sheet(at, look, { siteName: null, place: null }),
  "a problem to report where reports are paused": (at, look) =>
    sheet(at, look, { paused: true }),
  "a problem to report, typed, with photos": (at, look) =>
    sheet(at, look, {
      steps: [
        typed("What’s wrong?", "It grinds."),
        pressed("Add photo"),
        pressed("(camera)"),
        pressed("Add photo"),
        pressed("(camera)"),
      ],
    }),
  "a problem being sent": (at, look) =>
    sheet(at, look, {
      steps: [
        typed("What’s wrong?", "It grinds."),
        pressed("Add photo"),
        pressed("(camera)"),
        pressed("Report a problem"),
      ],
    }),
  "a problem that wasn't sent": (at, look) =>
    sheet(at, look, {
      onSend: async () => {
        throw new Error("no answer");
      },
      steps: [
        typed("What’s wrong?", "It grinds."),
        pressed("Report a problem"),
        "answer",
      ],
    }),
  "a problem to send later": (at, look) =>
    sheet(at, look, {
      onSend: async () => ({
        tone: "amber",
        body: "This label has had many reports. Try again from 14:20.",
        // Long gone, so no timer outlives the test.
        retryAt: Date.now() + 5,
        time: "14:20",
      }),
      steps: [
        typed("What’s wrong?", "It grinds."),
        pressed("Report a problem"),
        "answer",
      ],
    }),

  "a photo": (at, look) => photos(at, look),
  "a photo with no signal": (at, look) => photos(at, look, { online: false }),
  "a photo that has gone": (at, look) =>
    photos(at, look, { content: () => null }),
  "several photos": (at, look) =>
    photos(at, look, { ids: [id("b", 1), id("b", 2), id("b", 3)] }),
  "several photos, one opened": (at, look) =>
    photos(at, look, { ids: [id("b", 1), id("b", 2), id("b", 3)] }, [
      pressed("Request photo · 1 / 3. View full screen"),
    ]),
};
