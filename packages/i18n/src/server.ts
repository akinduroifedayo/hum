import { AsyncLocalStorage } from "node:async_hooks";
import { createTranslator, type Locale, setLocaleSource } from "./index.ts";
import { server } from "./messages/en/server.ts";

const reader = new AsyncLocalStorage<Locale>();
setLocaleSource(() => reader.getStore());

export const t = createTranslator(server);

// Builds an email, PDF, CSV, label or response in its reader's language.
// `render` may be async: every await inside it keeps that language, and other
// requests served meanwhile keep theirs. Words from `@hum/i18n/session` follow
// it too.
export function forReader<T>(locale: Locale, render: () => T): T {
  return reader.run(locale, render);
}
