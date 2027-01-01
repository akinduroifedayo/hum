/**
 * Just enough of a page for React to draw real React Aria parts on, and for a
 * test to press their keys. Its own events are the browser's: trusted, with a
 * way down and up. Import it before React DOM.
 */
type Listener = ((event: Heard) => void) | { handleEvent(event: Heard): void };
interface Hears {
  listener: Listener;
  capture: boolean;
}

/** An event as a control hears it. */
export class Heard {
  readonly type: string;
  target: unknown = null;
  currentTarget: unknown = null;
  bubbles = true;
  cancelable = true;
  defaultPrevented = false;
  isTrusted = false;
  eventPhase = 0;
  timeStamp = performance.now();
  stopped = false;
  ended = false;
  path: Hearing[] = [];
  [more: string]: unknown;
  constructor(type: string, more: object = {}) {
    this.type = type;
    for (const key of ["key", "code", "repeat", "detail", "button"])
      if (key in more) this[key] = (more as Record<string, unknown>)[key];
    for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"])
      this[key] = (more as Record<string, unknown>)[key] ?? false;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.stopped = true;
  }
  stopImmediatePropagation() {
    this.stopped = this.ended = true;
  }
  composedPath() {
    return this.path;
  }
}

class Hearing {
  private readonly hears = new Map<string, Hears[]>();
  parentNode: Hearing | null = null;
  /** Listeners there now, for a test that none is left. */
  count(type: string) {
    return this.hears.get(type)?.length ?? 0;
  }
  addEventListener(type: string, listener: Listener, how?: unknown) {
    const capture = isCapture(how);
    const all = this.hears.get(type) ?? [];
    if (all.some((h) => h.listener === listener && h.capture === capture))
      return;
    this.hears.set(type, [...all, { listener, capture }]);
  }
  removeEventListener(type: string, listener: Listener, how?: unknown) {
    const capture = isCapture(how);
    const all = this.hears.get(type) ?? [];
    this.hears.set(
      type,
      all.filter((h) => h.listener !== listener || h.capture !== capture),
    );
  }
  /** From the window down to this, and back up. */
  dispatchEvent(event: Heard) {
    const up: Hearing[] = [];
    for (let at: Hearing | null = this; at; at = at.parentNode) up.push(at);
    event.path = up;
    event.target = this;
    const tell = (on: Hearing, capture: boolean) => {
      event.currentTarget = on;
      for (const each of on.hears.get(event.type) ?? []) {
        if (event.ended) return;
        if (each.capture !== capture) continue;
        if (!on.hears.get(event.type)?.includes(each)) continue;
        if (typeof each.listener === "function") each.listener(event);
        else each.listener.handleEvent(event);
      }
    };
    for (const on of [...up].reverse()) if (!event.stopped) tell(on, true);
    for (const on of event.bubbles ? up : [this])
      if (!event.stopped) tell(on, false);
    return !event.defaultPrevented;
  }
}
const isCapture = (how: unknown) =>
  typeof how === "object" && how !== null
    ? Boolean((how as { capture?: boolean }).capture)
    : Boolean(how);

export class SmallNode extends Hearing {
  nodeType = 3;
  nodeName = "#text";
  nodeValue = "";
  childNodes: SmallNode[] = [];
  declare ownerDocument: unknown;
  get parentElement(): SmallElement | null {
    return this.parentNode instanceof SmallElement ? this.parentNode : null;
  }
  get firstChild(): SmallNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): SmallNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): SmallNode | null {
    const all = (this.parentNode as SmallNode | null)?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  get isConnected() {
    return this.getRootNode() === (document as unknown);
  }
  getRootNode(): unknown {
    let at: SmallNode = this;
    while (at.parentNode instanceof SmallNode) at = at.parentNode;
    return at;
  }
  get textContent(): string {
    return this.childNodes.length > 0
      ? this.childNodes.map((each) => each.textContent).join("")
      : this.nodeValue;
  }
  set textContent(words: string) {
    for (const each of [...this.childNodes]) this.removeChild(each);
    if (words) this.appendChild(textNode(words));
  }
  contains(other: unknown): boolean {
    for (let at = other as SmallNode | null; at; )
      if (at === this) return true;
      else at = at.parentNode as SmallNode | null;
    return false;
  }
  insertBefore(child: SmallNode, before: SmallNode | null) {
    (child.parentNode as SmallNode | null)?.removeChild(child);
    const at = before ? this.childNodes.indexOf(before) : -1;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child);
    child.parentNode = this;
    return child;
  }
  appendChild(child: SmallNode) {
    return this.insertBefore(child, null);
  }
  removeChild(child: SmallNode) {
    // A browser moves focus to the page, and the part hears of none.
    if (child.contains(page.activeElement)) page.activeElement = page.body;
    this.childNodes = this.childNodes.filter((each) => each !== child);
    child.parentNode = null;
    return child;
  }
}
const textNode = (words: string) =>
  Object.assign(new SmallNode(), { nodeValue: words, ownerDocument: page });

export class SmallElement extends SmallNode {
  override nodeType = 1;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  style = { setProperty: () => {}, removeProperty: () => {} };
  private readonly given = new Map<string, string>();
  constructor(name = "div") {
    super();
    this.nodeName = name.toUpperCase();
  }
  get tagName() {
    return this.nodeName;
  }
  get type() {
    return this.getAttribute("type") ?? "submit";
  }
  get dataset() {
    const camel = (name: string) =>
      name.slice(5).replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    return Object.fromEntries(
      [...this.given]
        .filter(([name]) => name.startsWith("data-"))
        .map(([name, value]) => [camel(name), value]),
    );
  }
  getAttribute(name: string) {
    return this.given.get(name) ?? null;
  }
  hasAttribute(name: string) {
    return this.given.has(name);
  }
  setAttribute(name: string, value: unknown) {
    this.given.set(name, String(value));
  }
  removeAttribute(name: string) {
    this.given.delete(name);
  }
  matches(what: string): boolean {
    return what.split(",").some((each) => {
      const one = each.trim();
      if (one === ":disabled") return this.hasAttribute("disabled");
      const [, tag, name, value] =
        /^([a-z]*)(?:\[([\w-]+)[\^]?(?:="(.*)")?\])?$/.exec(one) ?? [];
      if (!tag && !name) return false;
      if (tag && tag.toUpperCase() !== this.tagName) return false;
      if (!name) return true;
      return value === undefined
        ? this.hasAttribute(name)
        : this.getAttribute(name) === value;
    });
  }
  closest(what: string): SmallElement | null {
    for (let at: SmallElement | null = this; at; at = at.parentElement)
      if (at.matches(what)) return at;
    return null;
  }
  querySelectorAll(what: string): SmallElement[] {
    return this.childNodes.flatMap((each) =>
      each instanceof SmallElement
        ? [
            ...(each.matches(what) ? [each] : []),
            ...each.querySelectorAll(what),
          ]
        : [],
    );
  }
  querySelector(what: string) {
    return this.querySelectorAll(what)[0] ?? null;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 90, bottom: 30, width: 90, height: 30 };
  }
  getAnimations() {
    return [];
  }
  focus() {
    const was = page.activeElement;
    if (was === this || !this.isConnected) return;
    page.activeElement = this;
    const tell = (on: SmallElement, type: string, other: unknown) =>
      on.dispatchEvent(
        Object.assign(new Heard(type), {
          isTrusted: true,
          relatedTarget: other,
          bubbles: type.startsWith("focus") && type !== "focus",
        }),
      );
    if (was !== page.body) {
      tell(was, "blur", this);
      tell(was, "focusout", this);
    }
    tell(this, "focus", was);
    tell(this, "focusin", was);
  }
}
class SmallButton extends SmallElement {}
class SmallInput extends SmallElement {}
class SmallTextArea extends SmallElement {}

class Page extends SmallNode {
  override nodeType = 9;
  override nodeName = "#document";
  documentElement = new SmallElement("html");
  body = new SmallElement("body");
  activeElement: SmallElement = this.body;
  visibilityState = "visible";
  defaultView: unknown;
  createElement(name: string) {
    const is = name === "button" ? SmallButton : SmallElement;
    return Object.assign(new is(name), { ownerDocument: this });
  }
  createElementNS(_: string, name: string) {
    return this.createElement(name);
  }
  createTextNode(words: string) {
    return textNode(words);
  }
  createComment() {
    return Object.assign(textNode(""), { nodeType: 8 });
  }
  getElementById() {
    return null;
  }
  querySelectorAll(what: string) {
    return this.documentElement.querySelectorAll(what);
  }
  querySelector(what: string) {
    return this.querySelectorAll(what)[0] ?? null;
  }
}
/** What a screen is on. */
export const page = new Page();
page.appendChild(page.documentElement);
page.documentElement.appendChild(page.body);
/** What the page is in, and hears everything first. */
export const view = new Hearing();
page.parentNode = view;

Object.assign(view, {
  document: page,
  event: undefined,
  self: view,
  top: view,
  innerHeight: 900,
  innerWidth: 1440,
  screen: { width: 1440, height: 900 },
  Node: SmallNode,
  Element: SmallElement,
  HTMLElement: SmallElement,
  SVGElement: class {},
  HTMLButtonElement: SmallButton,
  HTMLInputElement: SmallInput,
  HTMLTextAreaElement: SmallTextArea,
  HTMLIFrameElement: class {},
  ShadowRoot: class {},
  MutationObserver: class {
    observe() {}
    disconnect() {}
  },
  KeyboardEvent: Heard,
  MouseEvent: Heard,
  PointerEvent: Heard,
  matchMedia: () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
  getComputedStyle: () => ({
    transitionProperty: "none",
    getPropertyValue: () => "",
  }),
  requestAnimationFrame: (then: () => void) => setImmediate(then),
  cancelAnimationFrame: clearImmediate,
});
Object.assign(page, { defaultView: view });
for (const part of [page.documentElement, page.body])
  Object.assign(part, { ownerDocument: page });
/** `platform`, for what React Aria does on a Mac alone. */
export const browser = { platform: "Linux", userAgent: "", maxTouchPoints: 0 };
Object.defineProperty(globalThis, "navigator", {
  value: browser,
  configurable: true,
});
Object.assign(globalThis, view, {
  window: view,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.assign(view, { navigator: browser });
