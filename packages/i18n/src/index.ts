// Every word Hum shows comes from a catalog under `src/messages/<language>/`,
// looked up by key through a translator made here (spec: Interface languages
// rule 4). English is the only language until Launch 2; `pseudo` is the test
// language that marks every catalog word so a test can find text that skipped
// the catalogs.

export type Plural = { readonly one: string; readonly other: string };
export type Message = string | Plural;
export type Catalog = { readonly [key: string]: Message };

export type Locale = "en" | "pseudo";

type Slots<S> = S extends `${string}{${infer P}}${infer R}`
  ? P | Slots<R>
  : never;
type SlotsOf<M> = M extends string
  ? Slots<M>
  : M extends Plural
    ? "count" | Slots<M["one"]> | Slots<M["other"]>
    : never;
export type Params<M> = {
  readonly [P in SlotsOf<M>]: P extends "count" ? number : string | number;
};
type Args<M> = [SlotsOf<M>] extends [never] ? [] : [params: Params<M>];

export type Translate<C extends Catalog> = <K extends keyof C & string>(
  key: K,
  ...args: Args<C[K]>
) => string;

let current: Locale = "en";

export function currentLocale(): Locale {
  return current;
}

// Set once per app load, before the first screen renders. Changing language
// reloads the app, so a module-level t() call is fine.
export function setLocale(locale: Locale): void {
  current = locale;
}

// Renders in another language and puts the previous one back: the server uses
// it to build an email, PDF or label for its reader. `render` must be
// synchronous, so no other request runs while the language is switched.
export function inLocale<T>(locale: Locale, render: () => T): T {
  const before = current;
  current = locale;
  try {
    return render();
  } finally {
    current = before;
  }
}

export function createTranslator<C extends Catalog>(english: C): Translate<C> {
  return ((key: string, params?: Record<string, string | number>) => {
    const message = english[key];
    if (message === undefined) return key;
    const template =
      typeof message === "string"
        ? message
        : pluralForm(message, params?.count);
    const words = current === "pseudo" ? pseudo(template) : template;
    return params === undefined ? words : fill(words, params);
  }) as Translate<C>;
}

function pluralForm(
  message: Plural,
  count: string | number | undefined,
): string {
  return Number(count) === 1 ? message.one : message.other;
}

function fill(
  template: string,
  params: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) =>
    name in params ? String(params[name]) : slot,
  );
}

const PSEUDO_OPEN = "⟦";
const PSEUDO_CLOSE = "⟧";
const PLAIN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MARKED = [..."áƀçďéƒğĥíĵķľɱñóþʠřšťúṽŵẋýžÁƁÇĎÉƑĞĤÍĴĶĽṀÑÓÞǪŘŠŤÚṼŴẊÝŽ"];

// The test language: each catalog word with its letters accented, the whole
// message between ⟦ and ⟧, and {slots} left as they are so values still fill.
export function pseudo(template: string): string {
  const parts = template.split(/(\{\w+\})/);
  const marked = parts
    .map((part) =>
      /^\{\w+\}$/.test(part)
        ? part
        : part.replace(/[A-Za-z]/g, (l) => MARKED[PLAIN.indexOf(l)] ?? l),
    )
    .join("");
  return `${PSEUDO_OPEN}${marked}${PSEUDO_CLOSE}`;
}

// Words in `rendered` that sit outside a ⟦…⟧ test-language message: text that
// skipped the catalogs. A word is two or more ASCII letters.
export function untranslatedWords(rendered: string): string[] {
  const outside = rendered.replace(/⟦[^⟧]*⟧/g, " ");
  return outside.match(/[A-Za-z]{2,}/g) ?? [];
}
