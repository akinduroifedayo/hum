import { t } from "@hum/i18n/web";
import type {
  PrivateAddresses,
  PrivateAddressesView,
  WebhookAccount,
  WebhookInstall,
  WebhookSetupError,
} from "@hum/session";
import type { Result } from "./api-call.ts";
import {
  failureWords,
  mayBeDone,
  type WebhookFailure,
} from "./webhook-failure.ts";
import type {
  SiteWebhook,
  SiteWebhookIssued,
  WebhooksApi,
} from "./webhooks-api.ts";
import {
  draftChanged,
  draftOf,
  draftProblems,
  resendableLink,
  settingsOf,
  testText,
  type WebhookDraft,
  type WebhookField,
  type WebhookProblems,
} from "./webhooks-model.ts";

export interface SheetNote {
  text: string;
  /** Someone else changed it, so the note offers `Show their version`. */
  theirs?: boolean;
}

export interface WebhookSheetState {
  /** As last read or saved. Null while adding. */
  saved: SiteWebhook | null;
  /** Null when the sheet is open only for a secret. */
  draft: WebhookDraft | null;
  problems: WebhookProblems;
  /** The address is refused for being private, which this site can allow. */
  allowPrivate: boolean;
  note: SheetNote | null;
  busy: "save" | "issue" | "theirs" | null;
  /** Shown once. It is nowhere else on this computer. */
  secret: string | null;
  /** Saved, but the answer with its secret never got here. */
  lost: boolean;
  /** The secret came with switching it on, which is said once it is put away. */
  switchedOn: boolean;
  /** Counts refused saves, so each puts focus on the first wrong field. */
  wrong: number;
}

export type WebhookAsk = { note: string | null; busy: boolean } & (
  | { kind: "rotate" | "remove"; webhook: SiteWebhook }
  | {
      kind: "private";
      to: PrivateAddresses;
      webhooks: readonly { id: string; name: string }[];
    }
);

export interface WebhookResultLine {
  text: string;
  wrong: boolean;
  /** It was just switched on, so what can still be sent by hand is offered. */
  nowOn?: true;
}

export interface WebhooksState {
  load: "loading" | "ready" | "failed" | "refused";
  webhooks: readonly SiteWebhook[];
  accounts: readonly WebhookAccount[];
  install: WebhookInstall;
  /** Only a stated self-host has it. */
  setting: PrivateAddressesView | null;
  sheet: WebhookSheetState | null;
  /** Put aside, with what was typed, to change the private setting. */
  parked: WebhookSheetState | null;
  ask: WebhookAsk | null;
  /** The webhook whose own buttons are waiting for an answer. */
  sending: string | null;
  /** What came of a row's own button, by webhook. */
  results: Readonly<Record<string, WebhookResultLine>>;
  settingBusy: boolean;
  settingNote: string | null;
  /** Read out. */
  said: string;
  /** Where focus goes once a dialog has gone: a webhook's row, or the title. */
  land: { row: string | null } | null;
}

export interface WebhooksDesk {
  get(): WebhooksState;
  subscribe(listener: () => void): () => void;
  start(): void;
  /** Leaving, signing out, or another site: everything here is dropped, and so is every answer still on its way. */
  stop(): void;
  load(): Promise<void>;
  add(): void;
  edit(id: string): void;
  type(patch: Partial<WebhookDraft>): void;
  check(field: WebhookField): void;
  save(): Promise<void>;
  showTheirs(): Promise<void>;
  issueLost(): Promise<void>;
  /** Puts the secret away. */
  done(): void;
  /** Closes the sheet. It stays while it waits for an answer or shows a secret. */
  close(): void;
  park(): void;
  unpark(): void;
  askTo(kind: "rotate" | "remove", id: string): void;
  confirm(): Promise<void>;
  dismiss(): void;
  issueAfterRestore(id: string): Promise<void>;
  pause(id: string): Promise<void>;
  resume(id: string): Promise<void>;
  test(id: string): Promise<void>;
  allow(to: PrivateAddresses): Promise<void>;
  landed(): void;
}

/** Typed text or an uncopied secret, which leaving would lose. */
export function holdsWork({ sheet, parked }: WebhooksState): boolean {
  return parked !== null || sheet?.secret != null || sheetChanged(sheet);
}

export function sheetChanged(sheet: WebhookSheetState | null): boolean {
  return (
    sheet?.draft != null && draftChanged(sheet.draft, draftOf(sheet.saved))
  );
}

/**
 * One id for each change. Sending the same thing again keeps it, so Hum never
 * does it twice; sending anything else takes a new one.
 */
export function createIntents(newId: () => string) {
  const held = new Map<string, { sent: string; intent: string }>();
  return {
    of(change: string, content: unknown): string {
      const sent = JSON.stringify(content);
      const before = held.get(change);
      if (before?.sent === sent) return before.intent;
      const intent = newId();
      held.set(change, { sent, intent });
      return intent;
    },
    settle(change: string) {
      held.delete(change);
    },
    clear() {
      held.clear();
    },
  };
}

const empty: WebhooksState = {
  load: "loading",
  webhooks: [],
  accounts: [],
  // Until the server says, nothing is claimed about it.
  install: "unstated",
  setting: null,
  sheet: null,
  parked: null,
  ask: null,
  sending: null,
  results: {},
  settingBusy: false,
  settingNote: null,
  said: "",
  land: null,
};

const opened = (saved: SiteWebhook | null): WebhookSheetState => ({
  saved,
  draft: draftOf(saved),
  problems: {},
  allowPrivate: false,
  note: null,
  busy: null,
  secret: null,
  lost: false,
  switchedOn: false,
  wrong: 0,
});

/**
 * What Settings › Webhooks does at one site, without the drawing. It holds a
 * secret only in `sheet.secret`, and never sends anything again by itself.
 */
export function createWebhooksDesk({
  api,
  site,
  onRefused,
  onSignedOut,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
}: {
  api: WebhooksApi;
  site: { name: string; time_zone: string };
  onRefused: () => void;
  onSignedOut: () => void;
  now?: () => Date;
  newId?: () => string;
}): WebhooksDesk {
  let state = empty;
  /** Which visit an answer belongs to. An older one's is dropped unread. */
  let visit = 0;
  let live = false;
  const listeners = new Set<() => void>();
  const intents = createIntents(newId);
  /**
   * Webhooks whose secret may have been issued without this page hearing, and
   * when their secret then dated from.
   */
  const unsure = new Map<string, string | null>();
  /**
   * Tests whose answer was lost, and the version each was for. While its words
   * show, pressing again asks for that same test, so it isn't sent twice.
   */
  const lostTests = new Map<string, number>();
  /** The id of the webhook being added. */
  let adding: string | null = null;

  const set = (patch: Partial<WebhooksState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const setSheet = (patch: Partial<WebhookSheetState>) => {
    if (state.sheet) set({ sheet: { ...state.sheet, ...patch } });
  };
  const setAsk = (patch: { note?: string | null; busy?: boolean }) => {
    if (state.ask) set({ ask: { ...state.ask, ...patch } });
  };
  const forget = () => {
    visit += 1;
    intents.clear();
    unsure.clear();
    lostTests.clear();
    adding = null;
  };
  const refuse = () => {
    forget();
    set({ ...empty, load: "refused" });
    onRefused();
  };

  /** Null when the answer came too late, or was the end of this visit. */
  async function heard<T>(
    asked: Promise<Result<T, WebhookSetupError>>,
  ): Promise<Result<T, WebhookSetupError> | null> {
    const mine = visit;
    const result = await asked;
    if (!live || mine !== visit) return null;
    if (result.ok) return result;
    if (result.error.error === "role_refused") {
      refuse();
      return null;
    }
    if (result.error.error === "server_error" && result.error.status === 401) {
      forget();
      set(empty);
      onSignedOut();
      return null;
    }
    return result;
  }

  const wordsFor = (failure: WebhookFailure) =>
    failureWords(failure, {
      site: site.name,
      timeZone: site.time_zone,
      now: now(),
      install: state.install,
    });
  const find = (id: string) => state.webhooks.find((w) => w.id === id) ?? null;
  const put = (webhook: SiteWebhook) =>
    set({
      webhooks: [
        ...state.webhooks.filter(({ id }) => id !== webhook.id),
        webhook,
      ].sort((a, b) => a.name.localeCompare(b.name)),
    });
  const result = (id: string, line: WebhookResultLine, said = line.text) =>
    set({ results: { ...state.results, [id]: line }, said });
  /** `Line board is on.`, then what can still be sent by hand. */
  const isOn = (webhook: SiteWebhook) => {
    const text = t("web.webhooks.isOn", { name: webhook.name });
    const more = resendableLink(webhook)?.text;
    result(
      webhook.id,
      { text, wrong: false, nowOn: true },
      more ? `${text} ${more}` : text,
    );
  };
  const isPaused = ({ id, name }: SiteWebhook) => {
    clearResult(id);
    set({ said: t("web.webhooks.isPaused", { name }) });
  };
  const clearResult = (id: string) => {
    lostTests.delete(id);
    const { [id]: _, ...results } = state.results;
    set({ results });
  };

  async function load(): Promise<void> {
    if (state.load === "failed") set({ load: "loading" });
    const [webhooks, accounts, setting] = await Promise.all([
      heard(api.list()),
      heard(api.accounts()),
      heard(api.privateAddresses()),
    ]);
    if (!webhooks || !accounts || !setting) return;
    if (!webhooks.ok && webhooks.error.error === "not_found") return refuse();
    if (!webhooks.ok || !accounts.ok || !setting.ok) {
      if (state.load !== "ready") set({ load: "failed" });
      return;
    }
    set({
      load: "ready",
      webhooks: webhooks.value,
      accounts: accounts.value,
      setting: setting.value.setting,
      install: setting.value.setting ? "self_host" : setting.value.install,
    });
    tellLost();
  }

  /** After an answer that never came: a secret issued all the same is told. */
  function tellLost() {
    if (state.sheet || state.ask) return;
    for (const [id, issuedAt] of unsure) {
      unsure.delete(id);
      const webhook = find(id);
      if (!webhook || webhook.secret_issued_at === issuedAt) continue;
      set({ sheet: { ...opened(webhook), draft: null, lost: true } });
      return;
    }
  }

  /** The one place a new secret arrives, or turns out to be lost. */
  function issued(
    { webhook, secret }: SiteWebhookIssued,
    draft: WebhookDraft | null,
    switchedOn: boolean,
  ) {
    unsure.delete(webhook.id);
    put(webhook);
    set({
      ask: null,
      sheet: {
        ...opened(webhook),
        draft,
        secret,
        lost: secret === null,
        switchedOn,
      },
    });
  }

  /** Under its field, or in the sheet's foot. What was typed stays. */
  function showFailure(failure: WebhookFailure) {
    const { sheet } = state;
    if (!sheet) return;
    const { field, text } = wordsFor(failure);
    if (field && sheet.draft)
      setSheet({
        busy: null,
        note: null,
        problems: { [field]: text },
        allowPrivate:
          failure.error === "address_refused" &&
          failure.reason === "private_address" &&
          state.setting !== null,
        wrong: sheet.wrong + 1,
      });
    else
      setSheet({
        busy: null,
        note: {
          text,
          theirs:
            failure.error === "changed" ||
            (failure.error === "intent_conflict" && sheet.saved !== null),
        },
      });
    if (
      failure.error === "account_unavailable" ||
      failure.error === "not_found"
    )
      void load();
  }

  async function create(draft: WebhookDraft) {
    const settings = settingsOf(draft);
    // An id that may already be a webhook is kept, whatever is typed since: it
    // is how Hum finds that webhook again instead of adding a second one.
    if (adding === null || !unsure.has(adding))
      adding = intents.of("create", settings);
    const intent = adding;
    const answer = await heard(api.create({ ...settings, intent }));
    if (!answer) return;
    if (answer.ok) {
      intents.settle("create");
      adding = null;
      return issued(answer.value, null, false);
    }
    if (answer.error.error === "intent_conflict") return foundAgain(intent);
    if (mayBeDone(answer.error)) unsure.set(intent, null);
    showFailure(answer.error);
  }

  /** It was saved as typed before. What is typed now becomes a change to it. */
  async function foundAgain(id: string) {
    const answer = await heard(api.detail(id));
    if (!answer) return;
    if (!answer.ok && answer.error.error !== "not_found")
      return showFailure(answer.error);
    intents.settle("create");
    unsure.delete(id);
    adding = null;
    if (!answer.ok)
      return setSheet({
        busy: null,
        note: { text: t("web.webhooks.failure.addedThenRemoved") },
      });
    put(answer.value);
    setSheet({ saved: answer.value, busy: null, note: null, lost: true });
  }

  async function change(saved: SiteWebhook, draft: WebhookDraft) {
    const content = { ...settingsOf(draft), version: saved.version };
    const action = `edit:${saved.id}`;
    const answer = await heard(
      api.edit(saved.id, { ...content, intent: intents.of(action, content) }),
    );
    if (!answer) return;
    if (!answer.ok) return showFailure(answer.error);
    intents.settle(action);
    clearResult(saved.id);
    put(answer.value.webhook);
    if (state.sheet?.lost)
      return setSheet({
        saved: answer.value.webhook,
        draft: null,
        busy: null,
        note: null,
      });
    set({
      sheet: null,
      said: t("web.webhooks.saved", { name: answer.value.webhook.name }),
      land: { row: saved.id },
    });
  }

  /** Null once it is dealt with, else the failure to show. */
  async function issue(
    webhook: SiteWebhook,
    way: "newSecret" | "switchOn",
  ): Promise<WebhookFailure | null> {
    const action = `${way}:${webhook.id}`;
    const intent = intents.of(action, webhook.secret_issued_at);
    const draft = state.sheet?.draft ?? null;
    const answer = await heard(api[way](webhook.id, { intent }));
    if (!answer) return null;
    if (answer.ok) {
      intents.settle(action);
      clearResult(webhook.id);
      issued(answer.value, draft, way === "switchOn");
      return null;
    }
    if (mayBeDone(answer.error))
      unsure.set(webhook.id, webhook.secret_issued_at);
    return answer.error;
  }

  /** A row's own button: its answer goes under the row. */
  async function fromRow(
    id: string,
    send: (webhook: SiteWebhook) => Promise<WebhookFailure | null>,
    /** This button's own words for a failure, where they aren't the usual ones. */
    words: (failure: WebhookFailure) => string | null = () => null,
    /** Says so if the webhook turns out to be as the button would leave it. */
    sayDone: (webhook: SiteWebhook) => void = () => {},
  ) {
    const webhook = find(id);
    if (!webhook || state.sending) return;
    clearResult(id);
    set({ sending: id });
    const mine = visit;
    const failure = await send(webhook);
    if (!live || mine !== visit) return;
    set({ sending: null });
    if (!failure) return;
    const text = words(failure) ?? wordsFor(failure).text;
    result(id, { text, wrong: true });
    // The row shows what is there now, beside what went wrong.
    await load();
    if (!live || mine !== visit) return;
    const now = find(id);
    if (now && (mayBeDone(failure) || failure.error === "intent_conflict"))
      sayDone(now);
  }

  async function sendOnce<T>(
    action: string,
    webhook: SiteWebhook,
    send: (
      id: string,
      body: { intent: string; version: number },
    ) => Promise<Result<T, WebhookSetupError>>,
    done: (value: T) => void,
  ): Promise<WebhookFailure | null> {
    const { id, version } = webhook;
    const change = `${action}:${id}`;
    const intent = intents.of(change, version);
    const answer = await heard(send(id, { intent, version }));
    if (!answer) return null;
    if (answer.ok || !mayBeDone(answer.error)) intents.settle(change);
    if (!answer.ok) return answer.error;
    done(answer.value);
    return null;
  }

  async function allow(to: PrivateAddresses, confirmed?: readonly string[]) {
    const { setting, settingBusy } = state;
    if (!setting || settingBusy) return;
    const content = {
      private_addresses: to,
      version: setting.version,
      ...(confirmed && { confirmed }),
    };
    set({ settingBusy: true, settingNote: null });
    setAsk({ busy: true, note: null });
    const answer = await heard(
      api.setPrivateAddresses({
        ...content,
        intent: intents.of("private", content),
      }),
    );
    if (!answer) return;
    set({ settingBusy: false });
    if (answer.ok) {
      intents.settle("private");
      set({ setting: answer.value.setting, ask: null });
      return;
    }
    if (answer.error.error === "webhooks_need_private") {
      const { webhooks } = answer.error;
      set({ ask: { kind: "private", to, webhooks, note: null, busy: false } });
      return;
    }
    const { text } = wordsFor(answer.error);
    if (mayBeDone(answer.error) && state.ask)
      return setAsk({ busy: false, note: text });
    set({ ask: null, settingNote: text });
    if (!mayBeDone(answer.error)) await load();
  }

  async function remove(webhook: SiteWebhook) {
    const { id, name } = webhook;
    const action = `remove:${id}`;
    const intent = intents.of(action, id);
    const answer = await heard(api.remove(id, { intent }));
    if (!answer) return;
    if (!answer.ok && answer.error.error !== "not_found")
      return setAsk({ busy: false, note: wordsFor(answer.error).text });
    intents.settle(action);
    clearResult(id);
    set({
      ask: null,
      webhooks: state.webhooks.filter((w) => w.id !== id),
      said: t("web.webhooks.removed", { name }),
      land: { row: null },
    });
    // Gone already, or out of this Admin's reach: the list knows which.
    if (!answer.ok) await load();
  }

  /** A rule may have been given this webhook since the list was read, so the question asks again. */
  async function nameCallers(webhook: SiteWebhook) {
    const answer = await heard(api.detail(webhook.id));
    const { ask } = state;
    // Too late once it is closed, or being removed: the row must not come back.
    if (!answer?.ok || ask?.kind !== "remove") return;
    if (ask.webhook !== webhook || ask.busy) return;
    put(answer.value);
    set({ ask: { ...ask, webhook: answer.value } });
  }

  const mayBeDoneText = ({ error }: WebhookFailure) =>
    error === "intent_conflict" ? t("web.webhooks.failure.mayBeDone") : null;

  const open = (sheet: WebhookSheetState) =>
    set({ sheet, parked: null, land: null });

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      live = true;
      set(empty);
      void load();
    },
    stop() {
      live = false;
      forget();
      set(empty);
    },
    load,
    add() {
      const { parked } = state;
      if (parked && !parked.saved) return open(parked);
      intents.settle("create");
      adding = null;
      open(opened(null));
    },
    edit(id) {
      const { parked } = state;
      if (parked?.saved?.id === id) return open(parked);
      const webhook = find(id);
      if (webhook) open(opened(webhook));
    },
    type(patch) {
      const { sheet } = state;
      if (!sheet?.draft || sheet.busy) return;
      const draft = { ...sheet.draft, ...patch };
      const now = draftProblems(draft);
      const typed = (field: string) =>
        field in patch || (field === "role" && "runsAs" in patch);
      const problems = Object.fromEntries(
        Object.entries(sheet.problems).flatMap(([field, text]) =>
          typed(field)
            ? Object.entries(now).filter(([wrong]) => wrong === field)
            : [[field, text]],
        ),
      );
      setSheet({
        draft,
        problems,
        allowPrivate: sheet.allowPrivate && !("address" in patch),
      });
    },
    check(field) {
      const { sheet } = state;
      if (!sheet?.draft || sheet.problems[field]) return;
      const wrong = draftProblems(sheet.draft)[field];
      if (wrong) setSheet({ problems: { ...sheet.problems, [field]: wrong } });
    },
    async save() {
      const { sheet } = state;
      if (!sheet?.draft || sheet.busy || sheet.secret !== null) return;
      const { draft, saved, wrong } = sheet;
      const problems = draftProblems(draft);
      if (Object.keys(problems).length > 0)
        return setSheet({ problems, wrong: wrong + 1 });
      setSheet({ busy: "save", note: null, problems: {}, allowPrivate: false });
      await (saved ? change(saved, draft) : create(draft));
    },
    async showTheirs() {
      const { sheet } = state;
      if (!sheet?.saved || sheet.busy) return;
      setSheet({ busy: "theirs" });
      const answer = await heard(api.detail(sheet.saved.id));
      if (!answer) return;
      if (!answer.ok) return showFailure(answer.error);
      put(answer.value);
      set({ sheet: { ...opened(answer.value), lost: sheet.lost } });
    },
    async issueLost() {
      const { sheet } = state;
      if (!sheet?.saved || !sheet.lost || sheet.busy) return;
      setSheet({ busy: "issue", note: null });
      const failure = await issue(
        sheet.saved,
        sheet.saved.off?.reason === "restore" ? "switchOn" : "newSecret",
      );
      if (failure) showFailure(failure);
    },
    done() {
      const { sheet } = state;
      if (!sheet?.saved || sheet.secret === null) return;
      if (sheetChanged(sheet)) return setSheet({ secret: null });
      const { saved, switchedOn } = sheet;
      set({ sheet: null, said: "", land: { row: saved.id } });
      if (switchedOn) isOn(find(saved.id) ?? saved);
    },
    close() {
      const { sheet } = state;
      if (!sheet || sheet.busy || sheet.secret !== null) return;
      set({
        sheet: null,
        ...(sheet.saved && { land: { row: sheet.saved.id } }),
      });
      if (unsure.size > 0) void load();
    },
    park() {
      const { sheet } = state;
      if (!sheet || sheet.busy || sheet.secret !== null) return;
      set({
        sheet: null,
        parked: { ...sheet, problems: {}, allowPrivate: false },
      });
    },
    unpark() {
      if (state.parked) open(state.parked);
    },
    askTo(kind, id) {
      const webhook = find(id);
      if (!webhook) return;
      set({ ask: { kind, webhook, note: null, busy: false } });
      if (kind === "remove") void nameCallers(webhook);
    },
    async confirm() {
      const { ask } = state;
      if (!ask || ask.busy) return;
      if (ask.kind === "private")
        return allow(
          ask.to,
          ask.webhooks.map(({ id }) => id),
        );
      setAsk({ busy: true, note: null });
      if (ask.kind === "remove") return remove(ask.webhook);
      const failure = await issue(ask.webhook, "newSecret");
      if (!failure) return;
      setAsk({ busy: false, note: wordsFor(failure).text });
      if (!mayBeDone(failure)) await load();
    },
    dismiss() {
      if (!state.ask || state.ask.busy) return;
      set({ ask: null });
      if (unsure.size > 0) void load();
    },
    issueAfterRestore: (id) =>
      fromRow(id, (webhook) => issue(webhook, "switchOn")),
    pause: (id) =>
      fromRow(
        id,
        (webhook) =>
          sendOnce("pause", webhook, api.pause, (saved) => {
            put(saved.webhook);
            isPaused(saved.webhook);
          }),
        (failure) =>
          failure.error === "webhook_off"
            ? t("web.webhooks.failure.alreadyOff")
            : mayBeDoneText(failure),
        (webhook) => {
          if (webhook.off?.reason === "paused") isPaused(webhook);
        },
      ),
    resume: (id) =>
      fromRow(
        id,
        (webhook) =>
          sendOnce("resume", webhook, api.resume, (saved) => {
            put(saved.webhook);
            isOn(saved.webhook);
          }),
        mayBeDoneText,
        (webhook) => {
          if (webhook.off === null) isOn(webhook);
        },
      ),
    test: (id) => {
      const lost = lostTests.get(id);
      return fromRow(
        id,
        async (webhook) => {
          const version = lost ?? webhook.version;
          const failure = await sendOnce(
            "test",
            { ...webhook, version },
            api.test,
            (tested) =>
              result(id, {
                text: testText(webhook.name, tested, site.time_zone),
                wrong: tested.outcome !== "accepted",
              }),
          );
          if (failure && mayBeDone(failure)) lostTests.set(id, version);
          return failure;
        },
        (failure) =>
          mayBeDone(failure)
            ? t("web.webhooks.test.lost")
            : failure.error === "intent_conflict"
              ? t("web.webhooks.test.mayBeSent")
              : failure.error === "webhook_off"
                ? t("web.webhookLog.refused.off")
                : null,
      );
    },
    allow: (to) => allow(to),
    landed: () => set({ land: null }),
  };
}
