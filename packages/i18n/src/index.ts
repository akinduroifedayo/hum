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
let source: () => Locale = () => current;

export function currentLocale(): Locale {
  return source();
}

// Where every translator reads the language from. The server installs one
// that reads the language of the request being served (`./server.ts`), so a
// render keeps its reader's language across awaits; anywhere else it is the
// language `setLocale` chose.
export function setLocaleSource(read: () => Locale | undefined): void {
  source = () => read() ?? current;
}

// Set once per app load, before the first screen renders. Changing language
// reloads the app, so a module-level t() call is fine.
export function setLocale(locale: Locale): void {
  current = locale;
}

// Renders in another language and puts the previous one back, for a test or a
// client. `render` must be synchronous; the server uses `forReader` from
// `./server.ts`, which also holds the language across awaits.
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
    const words = currentLocale() === "pseudo" ? pseudo(template) : template;
    return params === undefined ? words : fill(words, params);
  }) as Translate<C>;
}

// A module-level table of words, built again for each language it is read
// in, so it follows the reader's language on the server (`forReader`) as a
// t() call inside a function does. Reads, `in`, keys and iteration behave as
// on the table itself. Build it from t() calls only: `build` runs once per
// language.
export function perLanguage<T extends object>(build: () => T): T {
  const built = new Map<Locale, T>();
  const table = (): T => {
    const locale = currentLocale();
    let found = built.get(locale);
    if (found === undefined) {
      found = build();
      built.set(locale, found);
    }
    return found;
  };
  return new Proxy(table(), {
    get: (_, key) => Reflect.get(table(), key),
    has: (_, key) => Reflect.has(table(), key),
    ownKeys: () => Reflect.ownKeys(table()),
    getOwnPropertyDescriptor: (_, key) =>
      Reflect.getOwnPropertyDescriptor(table(), key),
  });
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
