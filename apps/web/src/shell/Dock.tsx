import { currentRole, currentSite, mayHere, type Session } from "@hum/session";
import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  copy,
  type IconId,
  laterVersionMessage,
  middleTruncate,
  moduleMessage,
  modules,
  moduleTooltip,
  navFolds,
  navSplit,
  syncPill,
  type Tooltip,
} from "../shell-model.ts";
import { managesSites } from "../sites-model.ts";
import type { Chrome } from "./chrome.tsx";
import { Icon } from "./Icon.tsx";
import { SiteSwitcher } from "./SiteSwitcher.tsx";

const tipGap = 8;

const staggerAt = (order: number) => ({ "--i": order }) as CSSProperties;

/** Back's parent name, middle-truncated to fit the 390 px top bar. */
const backChars = 22;

function useViewportWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

interface NavItem {
  key: string;
  label: string;
  icon: IconId;
  current: boolean;
  later: Tooltip | null;
  count: number;
  onPress: () => void;
}

const countLabel = (item: NavItem) =>
  item.count > 0
    ? `${item.label}, ${syncPill({ kind: "needs_review", count: item.count }).text}`
    : undefined;

function NavIcon({ item }: { item: NavItem }) {
  return (
    <span className="nav-icon">
      <Icon id={item.icon} size={20} />
      {item.count > 0 ? (
        <span className="dock-count" aria-hidden="true">
          {item.count.toLocaleString("en-GB")}
        </span>
      ) : null}
    </span>
  );
}

function NavButton({ item }: { item: NavItem }) {
  const tipId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const [tipOpen, setTipOpen] = useState(false);

  // Fixed, so the scrolling nav plate can't clip it.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const tip = tipRef.current;
    if (!tipOpen || !button || !tip) return;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const left = anchor.left + anchor.width / 2 - tip.offsetWidth / 2;
      tip.style.left = `${Math.max(8, Math.min(left, window.innerWidth - tip.offsetWidth - 8))}px`;
      tip.style.top =
        anchor.top < window.innerHeight / 2
          ? `${anchor.bottom + tipGap}px`
          : `${anchor.top - tipGap - tip.offsetHeight}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [tipOpen]);

  useEffect(() => {
    if (!tipOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTipOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tipOpen]);

  const tip = item.later;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`nav-item${item.current ? " is-current" : ""}${tip ? " is-unbuilt" : ""}`}
        aria-label={countLabel(item)}
        aria-current={item.current ? "page" : undefined}
        aria-describedby={tip?.body ? tipId : undefined}
        onClick={item.onPress}
        onPointerEnter={tip ? () => setTipOpen(true) : undefined}
        onPointerLeave={tip ? () => setTipOpen(false) : undefined}
        onFocus={tip ? () => setTipOpen(true) : undefined}
        onBlur={tip ? () => setTipOpen(false) : undefined}
      >
        <NavIcon item={item} />
        <span className="nav-label">{item.label}</span>
      </button>
      {tip ? (
        <span
          ref={tipRef}
          className={`dock-tip${tipOpen ? " is-open" : ""}`}
          role="tooltip"
          id={tipId}
        >
          <span className="dock-tip-head">
            <span className="dock-tip-title">{tip.title}</span>
            {tip.badge ? (
              <span className="dock-tip-badge">{tip.badge}</span>
            ) : null}
          </span>
          {tip.body ? <span className="dock-tip-body">{tip.body}</span> : null}
        </span>
      ) : null}
    </>
  );
}

const within = (
  node: EventTarget | null,
  ...boxes: Array<HTMLElement | null>
) => node instanceof Node && boxes.some((box) => box?.contains(node));

function AccountMenu({
  id,
  anchor,
  name,
  email,
  line,
  onSignOut,
  onClose,
}: {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  name: string;
  email?: string;
  line: string;
  onSignOut: () => void;
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current;
    const at = anchor.current;
    if (!menu || !at) return;
    const place = () => {
      const box = at.getBoundingClientRect();
      menu.style.top = `${box.bottom + 8}px`;
      menu.style.right = `${Math.max(8, window.innerWidth - box.right)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(true);
    };
    const onPointer = (e: PointerEvent) => {
      if (!within(e.target, ref.current, anchor.current)) onClose(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      id={id}
      className="account-menu"
      role="dialog"
      aria-label={copy.accountLabel(name)}
      onBlur={(e) => {
        if (!within(e.relatedTarget, ref.current, anchor.current))
          onClose(false);
      }}
    >
      <p className="account-name">{name}</p>
      {email ? <p className="account-email">{email}</p> : null}
      <p className="account-line">{line}</p>
      <button type="button" className="account-sign-out" onClick={onSignOut}>
        <Icon id="sign-out" size={16} />
        {copy.signOut}
      </button>
    </div>
  );
}

export type ShellPage =
  | "work-orders"
  | "assets"
  | "sites"
  | "people"
  | "asset-types"
  | "audit"
  | "ai"
  | "priority"
  | "request-links"
  | "conflicts";

function MoreSheet({
  id,
  anchor,
  items,
  onClose,
}: {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  items: readonly NavItem[];
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(true);
    };
    const onPointer = (e: PointerEvent) => {
      if (!within(e.target, ref.current, anchor.current)) onClose(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      id={id}
      className="more-sheet"
      role="dialog"
      aria-label={copy.more}
      onBlur={(e) => {
        if (!within(e.relatedTarget, ref.current, anchor.current))
          onClose(false);
      }}
    >
      <ul className="more-list">
        {items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className={`more-row${item.current ? " is-current" : ""}${item.later ? " is-unbuilt" : ""}`}
              aria-label={countLabel(item)}
              aria-current={item.current ? "page" : undefined}
              onClick={() => {
                onClose(false);
                item.onPress();
              }}
            >
              <NavIcon item={item} />
              <span className="nav-label">{item.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Dock({
  session,
  organisation,
  email,
  page,
  online,
  commandRef,
  notify,
  onPage,
  onSwitchSite,
  onSignOut,
  inbox,
  chrome,
}: {
  /** Back and `+` lent by the open page (web narrow only). */
  chrome?: Chrome;
  /** The Conflict Inbox destination, for roles that have one (Foundation rule 14). */
  inbox?: { count: number };
  session: Session;
  organisation: string;
  email?: string;
  page: ShellPage;
  online: boolean;
  commandRef: RefObject<HTMLButtonElement | null>;
  notify: (message: string) => void;
  onPage: (page: ShellPage) => void;
  onSwitchSite: (siteId: string) => void;
  onSignOut: () => void;
}) {
  const { person } = session;
  const site = currentSite(session);
  const role = currentRole(session);
  const admin = managesSites(session);
  const managing =
    page !== "assets" && page !== "work-orders" && page !== "conflicts";
  const [menuOpen, setMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const switcherId = useId();
  const badgeRef = useRef<HTMLButtonElement>(null);
  const closeSwitcher = useCallback((refocus: boolean) => {
    setSwitcherOpen(false);
    if (refocus) badgeRef.current?.focus();
  }, []);
  const menuId = useId();
  const avatarRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) avatarRef.current?.focus();
  }, []);
  const moreId = useId();
  const moreRef = useRef<HTMLButtonElement>(null);
  const closeMore = useCallback((refocus: boolean) => {
    setMoreOpen(false);
    if (refocus) moreRef.current?.focus();
  }, []);
  const navRef = useRef<HTMLUListElement>(null);

  const items: NavItem[] = modules.map((m) => ({
    key: m.id,
    label: m.label,
    icon: m.icon,
    current: m.built && page === m.id,
    later: m.built ? null : moduleTooltip(m),
    count: 0,
    onPress: () => {
      const message = moduleMessage(m);
      if (message) notify(message);
      else if (m.id === "work-orders" || m.id === "assets") onPage(m.id);
    },
  }));
  if (inbox)
    items.push({
      key: "conflicts",
      label: copy.conflictInbox,
      icon: "alert",
      current: page === "conflicts",
      later: null,
      count: inbox.count,
      onPress: () => onPage("conflicts"),
    });
  if (admin || mayHere(session, "readSiteRecords"))
    items.push({
      key: "manage",
      label: admin ? copy.settings : copy.manage,
      icon: "gear",
      current: managing,
      later: null,
      count: 0,
      onPress: () => onPage(admin ? "sites" : "asset-types"),
    });
  const width = useViewportWidth();
  const folds = navFolds(width, items.length);
  const split = folds
    ? navSplit(items)
    : { shown: items, more: [], moreCurrent: false };
  const back = chrome?.back ?? null;
  const create = chrome?.create ?? null;
  const moreCount = split.more.reduce((sum, item) => sum + item.count, 0);

  useEffect(() => {
    if (!folds) setMoreOpen(false);
  }, [folds]);

  useEffect(() => {
    navRef.current
      ?.querySelector<HTMLElement>(".nav-item.is-current")
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [page]);

  return (
    <>
      <header className={`shell-top${back ? " has-back" : ""}`}>
        {back ? (
          <button
            type="button"
            className="top-back"
            aria-label={copy.back(back.label)}
            title={back.label}
            onClick={back.run}
          >
            <Icon id="chevron-left" size={20} />
            <span className="top-back-label" aria-hidden="true">
              {middleTruncate(back.label, backChars)}
            </span>
          </button>
        ) : null}
        <button
          ref={badgeRef}
          type="button"
          className="top-site"
          aria-label={copy.siteBadgeLabel(site.code, site.name)}
          aria-expanded={switcherOpen}
          aria-controls={switcherOpen ? switcherId : undefined}
          onClick={() => setSwitcherOpen((open) => !open)}
        >
          <span className="top-mark" aria-hidden="true" />
          <span className="top-site-text" aria-hidden="true">
            <span className="top-hum">{copy.hum}</span>
            <span className="top-site-name">{site.name}</span>
          </span>
          <span className="top-site-code" aria-hidden="true">
            {site.code}
          </span>
        </button>
        <span className="top-offline" role="status">
          {online ? null : (
            <span className="sync-pill tone-clear is-offline">
              <span className="sync-dot" aria-hidden="true" />
              {copy.noConnection}
            </span>
          )}
        </span>
        <nav
          className={`shell-nav${folds ? " is-folded" : ""}${create ? " has-create" : ""}`}
          aria-label={copy.modulesNav}
        >
          <ul ref={navRef} className="nav-plate">
            {items.map((item, i) => (
              <li
                key={item.key}
                className={`nav-cell${i >= split.shown.length ? " is-overflow" : ""}`}
                style={staggerAt(i)}
              >
                <NavButton item={item} />
              </li>
            ))}
            {split.more.length > 0 ? (
              <li className="nav-cell is-more" style={staggerAt(3)}>
                <button
                  ref={moreRef}
                  type="button"
                  className={`nav-item${split.moreCurrent ? " is-current" : ""}`}
                  aria-label={
                    moreCount > 0
                      ? `${copy.more}, ${syncPill({ kind: "needs_review", count: moreCount }).text}`
                      : undefined
                  }
                  aria-current={split.moreCurrent ? "true" : undefined}
                  aria-expanded={moreOpen}
                  aria-controls={moreOpen ? moreId : undefined}
                  onClick={() => setMoreOpen((open) => !open)}
                >
                  <NavIcon
                    item={{
                      key: "more",
                      label: copy.more,
                      icon: "grid",
                      current: split.moreCurrent,
                      later: null,
                      count: moreCount,
                      onPress: () => {},
                    }}
                  />
                  <span className="nav-label">{copy.more}</span>
                </button>
              </li>
            ) : null}
          </ul>
          {create ? (
            <button
              type="button"
              className="nav-create"
              aria-label={create.label}
              title={create.label}
              onClick={create.run}
            >
              <Icon id="plus" size={28} />
            </button>
          ) : null}
        </nav>
        <div className="shell-fade" aria-hidden="true" />
        <div className="top-actions">
          <button
            ref={commandRef}
            type="button"
            className="top-round top-search"
            aria-label={copy.commandMenu}
            title={`${copy.commandMenu} ${copy.commandKey}`}
            onClick={() => notify(laterVersionMessage("commandMenu"))}
          >
            <Icon id="search" size={20} />
          </button>
          <button
            ref={avatarRef}
            type="button"
            className="top-round top-avatar"
            aria-label={copy.accountLabel(person.name)}
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span aria-hidden="true">{person.initials}</span>
          </button>
        </div>
      </header>
      {moreOpen ? (
        <MoreSheet
          id={moreId}
          anchor={moreRef}
          items={split.more}
          onClose={closeMore}
        />
      ) : null}
      {switcherOpen ? (
        <SiteSwitcher
          id={switcherId}
          anchor={badgeRef}
          session={session}
          organisation={organisation}
          manage={admin ? () => onPage("sites") : null}
          onPick={onSwitchSite}
          onClose={closeSwitcher}
        />
      ) : null}
      {menuOpen ? (
        <AccountMenu
          id={menuId}
          anchor={avatarRef}
          name={person.name}
          email={email}
          line={copy.roleAtSite(role, site.name)}
          onSignOut={() => {
            setMenuOpen(false);
            onSignOut();
          }}
          onClose={closeMenu}
        />
      ) : null}
    </>
  );
}
