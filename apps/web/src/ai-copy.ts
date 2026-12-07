import type { AiSetupMode } from "@hum/session";

const dataList = new Intl.ListFormat("en", { type: "conjunction" });

export const aiCopy = {
  ai: "AI settings",
  settings: "Settings",
  providerSetup: "AI provider setup",
  providerSetupRow: "Provider setup",
  noTraining: "Customer data is never used for model training.",
  onTitle: "AI is on",
  offTitle: "AI is off for this site",
  unavailableTitle: "AI provider couldn’t be reached",
  manualWork:
    "Every feature works with AI off. People can enter close-out fields by hand.",
  atSite: "AI at this site",
  provider: "Provider in use",
  providerGroup: "Provider",
  providerOptions: "On · Own key · Own agent · Local model on self-host · Off",
  noProvider: "None",
  notConfigured:
    "Hum’s AI provider isn’t set up for this installation yet, so nothing is sent. Manual work is unaffected.",
  profileRemoved: (provider: string) =>
    `${provider} is no longer offered on this installation, so nothing is sent. Choose another provider.`,
  unreachable: "Close-out and other work are still available by hand.",
  siteChanged: (on: boolean) => `AI turned ${on ? "on" : "off"} at this site.`,
  features: "Features",
  sends: (kinds: readonly string[]) => `Sends ${dataList.format(kinds)}.`,
  sendsNothingOff: "Off. Sends nothing.",
  sendsNothingSite: "Sends nothing while AI is off at this site.",
  sendsNothingUnavailable: "Sends nothing while the provider is unavailable.",
  featureSaved: (feature: string, on: boolean) =>
    `${feature} turned ${on ? "on" : "off"}.`,
  useFeature: {
    structured_close_out: "Use AI for structured close-out",
    ask_hum: "Use Ask Hum",
    triage_suggestions: "Use AI for triage suggestions",
    pm_drafts: "Use AI for PM drafts",
    week_drafts: "Use AI for week drafts",
    purchase_suggestions: "Use AI for purchase suggestions",
    nameplate_reading: "Use AI for nameplate reading",
  },
  dataSent: (provider: string) => `Data sent to ${provider}`,
  saveFeature: "Save feature setting",
  proposalNote:
    "A Proposal does nothing until someone with permission selects Confirm.",
  loading: "Loading AI settings",
  loadFailed: "Couldn’t load AI settings",
  tryAgain: "Try again",
  noConnection: "No connection",
  offlineBody: "Connect to change AI settings. You can still read them here.",
  serverError: "Hum couldn’t save that. Try again.",
  refusedTitle: "Your role changed",
  refusedBody: (site: string) =>
    `You no longer manage AI settings at ${site}. Ask an Admin there if you need access.`,
  staleBody:
    "Another Admin changed AI settings. Review the latest settings, then save again.",
  dataFollows: "Data follows the provider",
  dataFollowsBody:
    "A local model on self-host keeps AI processing on site. Review what each feature sends before saving.",
  modes: "Provider mode",
  selected: "Selected",
  setUp: "Set up",
  selfHostOnly: "Self-host only",
  cloudOnly: "Hum Cloud only",
  modeDetail: {
    on: "Hum’s provider for Hum Cloud.",
    own_key: "Your organisation’s account with an approved provider.",
    own_agent: "An agent your server operator connected.",
    local: "A model server inside your building. Nothing leaves it.",
    off: "No AI at this site. Every feature works by hand.",
  },
  save: "Save provider mode",
  checking: "Checking connection…",
  cancel: "Cancel",
  saved: (mode: string, site: string) => `AI now uses ${mode} for ${site}.`,
  show: "Show",
  choose: "Choose…",
  onlyNoTraining: "Only destinations that don’t train on your data are listed.",
  replace: "Replace",
  fields: {
    own_key: { profile: "Provider", secret: "API key" },
    own_agent: { profile: "Agent", secret: "Access token" },
    local: { profile: "Model server", secret: "Access token (optional)" },
  } satisfies Record<AiSetupMode, { profile: string; secret: string }>,
  secretHelp: {
    own_key:
      "Hum stores the key encrypted. After saving, only its last 4 characters show.",
    own_agent: "Your agent receives the same data each feature lists below.",
    local: "Leave the token empty if your model server doesn’t use one.",
  } satisfies Record<AiSetupMode, string>,
  savedSecret: {
    own_key: "Key ending in",
    own_agent: "Token ending in",
    local: "Token ending in",
  } satisfies Record<AiSetupMode, string>,
  savedSecretShort: {
    own_key: "Key saved",
    own_agent: "Token saved",
    local: "Token saved",
  } satisfies Record<AiSetupMode, string>,
  empty: {
    own_key:
      "No providers are set up for this installation yet. Your server operator adds them.",
    own_agent:
      "No agents are set up for this installation yet. Your server operator adds them.",
    local:
      "No model servers are set up for this installation yet. Your server operator adds them.",
  } satisfies Record<AiSetupMode, string>,
  chooseProfile: {
    own_key: "Choose a provider.",
    own_agent: "Choose an agent.",
    local: "Choose a model server.",
  } satisfies Record<AiSetupMode, string>,
  enterSecret: {
    own_key: "Enter the API key.",
    own_agent: "Enter the access token.",
    local: "Enter the access token.",
  } satisfies Record<AiSetupMode, string>,
  secretTooLong: "That’s too long for a key or token.",
  checkFailed: {
    own_key: (p: string) =>
      `Hum couldn’t reach ${p} with this key. Check the key and try again.`,
    own_agent: (p: string) =>
      `Hum couldn’t reach ${p} with this token. Check the token and try again.`,
    local: (p: string) =>
      `Hum couldn’t reach ${p}. Ask your server operator to check it, then try again.`,
  } satisfies Record<AiSetupMode, (provider: string) => string>,
  back: "Back to AI",

  // Recordings and language (#165, AI rule 9). Shown with AI on or off:
  // voice notes are kept under the retention rule either way.
  recordings: "Recordings and language",
  retention: "Recording retention",
  retentionDetail:
    "Voice notes on work orders. The transcript stays on the record.",
  keep: {
    days: "For a set time",
    forever: "Keep recordings",
    until_confirmed: "Delete once the draft is confirmed",
  },
  days: "Days kept",
  daysHelp: (max: number) => `1 to ${max} days`,
  daysProblem: (max: number) => `Enter whole days from 1 to ${max}.`,
  language: "Site language",
  languageHelp:
    "Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.",
  saveRecordings: "Save",
  saving: "Saving…",
  recordingsSaved: (site: string) => `Recording settings saved for ${site}.`,
  recordingsFailed: "Couldn’t load recording settings.",
} as const;
