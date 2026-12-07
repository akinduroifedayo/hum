import { currentRole, currentSite, mayHere, type Session } from "@hum/session";
import {
  type CSSProperties,
  type ReactNode,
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
  moduleMessage,
  modules,
  moduleTooltip,
  syncPill,
  type Tooltip,
} from "../shell-model.ts";
import { managesSites } from "../sites-model.ts";
import { Icon } from "./Icon.tsx";
import { SiteSwitcher } from "./SiteSwitcher.tsx";

const tipGap = 18;
const tipLift = 8;

/** The signed-in moment staggers dock items by this index (shell.css). */
const staggerAt = (order: number) => ({ "--i": order }) as CSSProperties;

function DockButton({
  tooltip,
  label,
  className,
  current,
  order,
  expanded,
  controls,
  tipOpen,
  onTip,
  onPress,
  buttonRef: outerRef,
  children,
}: {
  tooltip: Tooltip;
  label: string;
  className: string;
  current?: boolean;
  order: number;
  expanded?: boolean;
  controls?: string;
  tipOpen: boolean;
  onTip: (show: boolean) => void;
  onPress: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const tipId = useId();
  const ownRef = useRef<HTMLButtonElement>(null);
  const buttonRef = outerRef ?? ownRef;
  const tipRef = useRef<HTMLSpanElement>(null);

  // Fixed, so the scrolling module group can't clip it, and kept above the status bar.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const tip = tipRef.current;
    if (!tipOpen || !button || !tip) return;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const floor =
        button.closest(".shell-dock")?.getBoundingClientRect().bottom ??
        window.innerHeight;
      tip.style.left = `${anchor.right + tipGap}px`;
      tip.style.top = `${Math.max(0, Math.min(anchor.top - tipLift, floor - tip.offsetHeight))}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [tipOpen, buttonRef]);

  return (
    <div className="dock-item" style={staggerAt(order)}>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={label}
        aria-current={current ? "page" : undefined}
        aria-expanded={expanded}
        aria-controls={controls}
        aria-describedby={tooltip.body ? tipId : undefined}
        onClick={onPress}
        onPointerEnter={() => onTip(true)}
        onPointerLeave={() => onTip(false)}
        onFocus={() => onTip(true)}
        onBlur={() => onTip(false)}
      >
        {children}
      </button>
      <span
        ref={tipRef}
        className={`dock-tip${tipOpen ? " is-open" : ""}`}
        role="tooltip"
        id={tipId}
      >
        <span className="dock-tip-head">
          <span className="dock-tip-title">{tooltip.title}</span>
          {tooltip.badge ? (
            <span className="dock-tip-badge">{tooltip.badge}</span>
          ) : null}
        </span>
        {tooltip.body ? (
          <span className="dock-tip-body">{tooltip.body}</span>
        ) : null}
      </span>
    </div>
  );
}

const within = (
  node: EventTarget | null,
  ...boxes: Array<HTMLElement | null>
) => node instanceof Node && boxes.some((box) => box?.contains(node));

/**
 * Outside the dark dock, so it takes the page's own light or dark tokens:
 * fixed beside the dock, its bottom level with the avatar's.
 */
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
      menu.style.bottom = `${window.innerHeight - at.getBoundingClientRect().bottom}px`;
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
  | "hold-reasons"
  | "request-links"
  | "crews"
  | "conflicts";

export function Dock({
  session,
  organisation,
  email,
  page,
  notify,
  onPage,
  onSwitchSite,
  onSignOut,
  inbox,
}: {
  /** The Conflict Inbox destination, for roles that have one (Foundation rule 14). */
  inbox?: { count: number };
  session: Session;
  organisation: string;
  email?: string;
  page: ShellPage;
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
  const [tip, setTip] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherId = useId();
  const badgeRef = useRef<HTMLButtonElement>(null);
  const closeSwitcher = useCallback((refocus: boolean) => {
    setSwitcherOpen(false);
    if (refocus) badgeRef.current?.focus();
  }, []);
  const menuId = useId();
  const avatarRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) avatarRef.current?.querySelector("button")?.focus();
  }, []);
  const tipFor = (key: string) => ({
    tipOpen: tip === key,
    onTip: (show: boolean) =>
      setTip((open) => (show ? key : open === key ? null : open)),
  });

  useEffect(() => {
    if (tip === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTip(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tip]);

  return (
    <>
      <nav
        className="shell-dock"
        data-theme="dark"
        aria-label={copy.modulesNav}
      >
        <div className="dock-brand" role="img" aria-label={copy.hum}>
          <Icon id="brand" size={20} />
        </div>
        <DockButton
          tooltip={{ title: site.name }}
          label={copy.siteBadgeLabel(site.code, site.name)}
          className="dock-badge"
          order={0}
          buttonRef={badgeRef}
          expanded={switcherOpen}
          controls={switcherOpen ? switcherId : undefined}
          {...tipFor("site")}
          tipOpen={tip === "site" && !switcherOpen}
          onPress={() => setSwitcherOpen((open) => !open)}
        >
          {site.code}
        </DockButton>
        <hr className="dock-divider" style={staggerAt(1)} />
        <ul className="dock-modules">
          {modules.map((m, i) => (
            <li key={m.id}>
              <DockButton
                tooltip={moduleTooltip(m)}
                label={m.label}
                className={`dock-tile${m.built ? (page === m.id ? " is-active" : "") : " is-unbuilt"}`}
                current={m.built && page === m.id}
                order={i + 2}
                {...tipFor(m.id)}
                onPress={() => {
                  const message = moduleMessage(m);
                  if (message) notify(message);
                  else if (m.id === "work-orders" || m.id === "assets")
                    onPage(m.id);
                }}
              >
                <Icon id={m.icon} size={20} />
              </DockButton>
            </li>
          ))}
        </ul>
        {inbox ? (
          <>
            <hr
              className="dock-divider"
              style={staggerAt(modules.length + 2)}
            />
            <DockButton
              tooltip={{ title: copy.conflictInbox }}
              label={
                inbox.count > 0
                  ? `${copy.conflictInbox}, ${syncPill({ kind: "needs_review", count: inbox.count }).text}`
                  : copy.conflictInbox
              }
              className={`dock-tile${page === "conflicts" ? " is-active" : ""}`}
              current={page === "conflicts"}
              order={modules.length + 2}
              {...tipFor("conflicts")}
              onPress={() => onPage("conflicts")}
            >
              <Icon id="alert" size={20} />
              {inbox.count > 0 ? (
                <span className="dock-count" aria-hidden="true">
                  {inbox.count.toLocaleString("en-GB")}
                </span>
              ) : null}
            </DockButton>
          </>
        ) : null}
        <div className="dock-bottom">
          {admin ? (
            <DockButton
              tooltip={{ title: copy.settings }}
              label={copy.settings}
              className={`dock-tile${managing ? " is-active" : ""}`}
              current={managing}
              order={modules.length + 2}
              {...tipFor("manage")}
              onPress={() => onPage("sites")}
            >
              <Icon id="gear" size={20} />
            </DockButton>
          ) : mayHere(session, "readSiteRecords") ? (
            <DockButton
              tooltip={{ title: copy.manage }}
              label={copy.manage}
              className={`dock-tile${managing ? " is-active" : ""}`}
              current={managing}
              order={modules.length + 2}
              {...tipFor("manage")}
              onPress={() => onPage("asset-types")}
            >
              <Icon id="gear" size={20} />
            </DockButton>
          ) : null}
          <div ref={avatarRef} className="dock-account">
            <DockButton
              tooltip={{ title: person.name }}
              label={copy.accountLabel(person.name)}
              className="dock-avatar"
              order={modules.length + 3}
              expanded={menuOpen}
              controls={menuOpen ? menuId : undefined}
              {...tipFor("account")}
              tipOpen={tip === "account" && !menuOpen}
              onPress={() => setMenuOpen((open) => !open)}
            >
              <span aria-hidden="true">{person.initials}</span>
            </DockButton>
          </div>
        </div>
      </nav>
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
