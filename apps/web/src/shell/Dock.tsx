import { t } from "@hum/i18n/web";
import {
  currentRole,
  currentSite,
  mayHere,
  notificationSettingsCopy,
  purchaseCopy,
  roleName,
  type Session,
} from "@hum/session";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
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
  Menu,
  MenuItem,
  MenuSection,
  MenuSeparator,
  MenuTrigger,
} from "@/menu.tsx";
import { notificationsCopy } from "../notifications-copy.ts";
import {
  barModules,
  copy,
  type IconId,
  moduleMessage,
  modules,
  moduleTooltip,
  moreModules,
  narrowTitleIsOwn,
  type OwnTitlePage,
  pageSection,
  type ShellModule,
  type ShellNav,
  type ShellPage,
  type Tooltip,
} from "../shell-model.ts";
import { managesSites } from "../sites-model.ts";
import { HumMark } from "./HumMark.tsx";
import { Icon, NAV_STROKE } from "./Icon.tsx";
import { SiteSwitcher } from "./SiteSwitcher.tsx";

const tipGap = 18;
const tipLift = 8;

/** The signed-in moment staggers dock items by this index (shell.css). */
const staggerAt = (order: number) => ({ "--i": order }) as CSSProperties;

const arrowSteps: Record<string, number> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

function moveBetween(e: KeyboardEvent<HTMLElement>) {
  const items = [
    ...e.currentTarget.querySelectorAll<HTMLElement>("[data-nav-item]"),
  ];
  const active = document.activeElement;
  const at = active instanceof HTMLElement ? items.indexOf(active) : -1;
  const step = arrowSteps[e.key];
  if (at < 0) return;
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? items.length - 1
        : step === undefined
          ? null
          : (at + step + items.length) % items.length;
  if (next === null) return;
  e.preventDefault();
  items[next]?.focus();
}

interface Destination {
  key: string;
  label: string;
  icon: IconId;
  current: boolean;
  unbuilt: boolean;
  tooltip: Tooltip;
  go: () => void;
}

function DockButton({
  tooltip,
  label,
  className,
  current,
  order,
  navItem,
  expanded,
  controls,
  tipOpen,
  onTip,
  onPress,
  menu,
  buttonRef: outerRef,
  children,
}: {
  tooltip: Tooltip;
  label?: string;
  className: string;
  current?: boolean;
  order: number;
  navItem?: boolean;
  expanded?: boolean;
  controls?: string;
  tipOpen: boolean;
  onTip: (show: boolean) => void;
  onPress?: () => void;
  /** A menu the button opens, which names the button's state and keys. */
  menu?: {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    content: ReactNode;
  };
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

  const button = (
    <button
      ref={buttonRef}
      type="button"
      className={className}
      data-nav-item={navItem ? "" : undefined}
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
  );

  return (
    <div className="dock-item" style={staggerAt(order)}>
      {menu ? (
        <MenuTrigger isOpen={menu.isOpen} onOpenChange={menu.onOpenChange}>
          {button}
          {menu.content}
        </MenuTrigger>
      ) : (
        button
      )}
      <span
        ref={tipRef}
        className={`dock-tip${tipOpen ? " is-open" : ""}`}
        data-theme="dark"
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

/**
 * The account menu (DESIGN.md › Menus and action pop-ups (web) (#870)):
 * beside the dock avatar, or above the narrow bar's More with the bar's other
 * destinations first. Render it after its trigger in a MenuTrigger; the part
 * places it, keys it, closes it and gives focus back to the trigger.
 */
function AccountMenu({
  label,
  placement,
  name,
  email,
  line,
  destinations = [],
  onSignOut,
  onNotificationSettings,
}: {
  label: string;
  placement: "beside" | "above";
  name: string;
  email?: string;
  line: string;
  /** The narrow bar's More: the destinations the bar has no room for. */
  destinations?: Destination[];
  onSignOut: () => void;
  onNotificationSettings?: () => void;
}) {
  return (
    <Menu
      aria-label={label}
      // i18n-ignore: React Aria placement, not words
      placement={placement === "above" ? "top end" : "end bottom"}
      popoverClassName="account-menu"
    >
      {destinations.map((d) => (
        <MenuItem
          key={d.key}
          id={d.key}
          textValue={d.label}
          className={`account-item${d.current ? " is-current" : ""}${d.unbuilt ? " is-unbuilt" : ""}`}
          onAction={d.go}
        >
          <span className="account-row">
            <Icon id={d.icon} size={16} stroke={NAV_STROKE} />
            <span className="account-item-label">{d.label}</span>
            {d.tooltip.badge ? (
              <span className="account-item-note">{d.tooltip.badge}</span>
            ) : null}
          </span>
        </MenuItem>
      ))}
      {destinations.length > 0 ? <MenuSeparator /> : null}
      <MenuSection
        title={
          <>
            <p className="account-name">{name}</p>
            {email ? <p className="account-email">{email}</p> : null}
            <p className="account-line">{line}</p>
          </>
        }
      >
        {onNotificationSettings ? (
          <>
            <MenuSeparator />
            <MenuItem
              id="notification-settings"
              textValue={notificationSettingsCopy.title}
              className="account-action"
              onAction={onNotificationSettings}
            >
              <span className="account-row">
                <Icon id="notifications" size={16} />
                {notificationSettingsCopy.title}
              </span>
            </MenuItem>
          </>
        ) : null}
        <MenuSeparator />
        <MenuItem
          id="sign-out"
          textValue={copy.signOut}
          className="account-action"
          onAction={onSignOut}
        >
          <span className="account-row">
            <Icon id="sign-out" size={16} />
            {copy.signOut}
          </span>
        </MenuItem>
      </MenuSection>
    </Menu>
  );
}

/** A contractor guest's two destinations (#152, #176). */
export type GuestPage = "today" | "account";

/**
 * The dock for a contractor guest (#152 board 09): the Hum mark, their one
 * site's code (no switcher: a guest belongs to one site), and only Today
 * and Your account. Narrow screens get the same two as a bottom bar.
 */
export function GuestDock({
  session,
  nav,
  page,
  labels,
  narrowStatus,
  onPage,
}: {
  session: Session;
  nav: ShellNav;
  page: GuestPage;
  labels: Record<GuestPage, string>;
  narrowStatus?: ReactNode;
  onNotificationSettings?: () => void;
  onPage: (page: GuestPage) => void;
}) {
  const site = currentSite(session);
  const [tip, setTip] = useState<string | null>(null);
  const destinations: { key: GuestPage; icon: IconId }[] = [
    { key: "today", icon: "today" },
    { key: "account", icon: "person" },
  ];
  if (nav === "bar")
    return (
      <>
        <header className="shell-narrow-head">
          <div className="dock-brand" role="img" aria-label={copy.hum}>
            <HumMark height={20} />
          </div>
          <span className="narrow-title">{labels[page]}</span>
          {narrowStatus}
          <span className="dock-badge" title={site.name}>
            {site.code}
          </span>
        </header>
        <nav
          className="shell-bar"
          aria-label={copy.modulesNav}
          onKeyDown={moveBetween}
        >
          {destinations.map((d) => (
            <button
              key={d.key}
              type="button"
              data-nav-item=""
              className={`bar-tab${page === d.key ? " is-active" : ""}`}
              aria-current={page === d.key ? "page" : undefined}
              onClick={() => onPage(d.key)}
            >
              <Icon id={d.icon} size={20} stroke={NAV_STROKE} />
              <span>{labels[d.key]}</span>
            </button>
          ))}
        </nav>
      </>
    );
  return (
    <nav
      className="shell-dock"
      aria-label={copy.modulesNav}
      onKeyDown={moveBetween}
    >
      <div className="dock-brand" role="img" aria-label={copy.hum}>
        <HumMark height={20} />
      </div>
      <span
        className="dock-badge"
        role="img"
        aria-label={copy.siteBadgeLabel(site.code, site.name)}
      >
        {site.code}
      </span>
      <ul className="dock-modules">
        {destinations.map((d, i) => (
          <li key={d.key}>
            <DockButton
              tooltip={{ title: labels[d.key] }}
              className={`dock-tile${page === d.key ? " is-active" : ""}`}
              current={page === d.key}
              order={i + 1}
              navItem
              tipOpen={tip === d.key}
              onTip={(show) =>
                setTip((open) => (show ? d.key : open === d.key ? null : open))
              }
              onPress={() => onPage(d.key)}
            >
              <Icon id={d.icon} size={20} stroke={NAV_STROKE} />
              <span className="dock-label">{labels[d.key]}</span>
            </DockButton>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export type { ShellPage };

/** The sidebar's `Notifications` item (#413): every signed-in person except a Requester. */
export interface DockBell {
  /** `3`, `50+`, or null at 0. */
  badge: string | null;
  /** The panel is open beside the sidebar. */
  open: boolean;
  /** The panel's id while it is open. */
  controls: string;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onPress: () => void;
}

export function Dock({
  session,
  organisation,
  email,
  page,
  nav,
  notify,
  onPage,
  onSwitchSite,
  onSignOut,
  inbox,
  inboxBadge = null,
  bell = null,
  onNotificationSettings,
  narrowStatus,
  fixture,
}: {
  /** The standalone purchase fixture only has its two local destinations. */
  fixture?: { purchases: boolean; onPurchases: () => void };
  /** The Conflict Inbox destination, for roles that have one (Foundation rule 14). */
  inbox: boolean;
  /** Crimson Needs review, else the neutral count of agent proposals (#554). */
  inboxBadge?: { count: number; alert: boolean } | null;
  bell?: DockBell | null;
  narrowStatus?: ReactNode;
  onNotificationSettings?: () => void;
  session: Session;
  organisation: string;
  email?: string;
  page: ShellPage;
  nav: ShellNav;
  notify: (message: string) => void;
  onPage: (page: ShellPage) => void;
  onSwitchSite: (siteId: string) => void;
  onSignOut: () => void;
}) {
  const { person } = session;
  const site = currentSite(session);
  const role = currentRole(session);
  const admin = managesSites(session);
  const section = pageSection[page];
  const [tip, setTip] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherId = useId();
  const badgeRef = useRef<HTMLButtonElement>(null);
  const closeSwitcher = useCallback((refocus: boolean) => {
    setSwitcherOpen(false);
    if (refocus) badgeRef.current?.focus();
  }, []);
  const tipFor = (key: string) => ({
    tipOpen: tip === key,
    onTip: (show: boolean) =>
      setTip((open) => (show ? key : open === key ? null : open)),
  });

  useEffect(() => {
    if (tip === null) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setTip(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tip]);

  const moduleAt = (m: ShellModule): Destination => ({
    key: m.id,
    label: m.label,
    icon: m.icon,
    current: m.built && section === m.id && !fixture?.purchases,
    unbuilt: !m.built,
    tooltip: moduleTooltip(m),
    go: () => {
      const message = moduleMessage(m);
      if (message) notify(message);
      else if (
        m.id === "work-orders" ||
        m.id === "assets" ||
        m.id === "parts" ||
        m.id === "pms" ||
        m.id === "reports"
      )
        onPage(m.id);
    },
  });
  const inboxAt: Destination | null = inbox
    ? {
        key: "conflicts",
        label: copy.conflictInbox,
        icon: "inbox",
        current: section === "conflicts",
        unbuilt: false,
        tooltip: { title: copy.conflictInbox },
        go: () => onPage("conflicts"),
      }
    : null;
  const manageLabel = copy.manage;
  const manageAt: Destination | null =
    admin || mayHere(session, "readSiteRecords")
      ? {
          key: "manage",
          label: manageLabel,
          icon: "manage",
          current: section === "manage",
          unbuilt: false,
          tooltip: { title: manageLabel },
          go: () =>
            onPage(
              admin
                ? "sites"
                : mayHere(session, "seeLabourCost")
                  ? "labour"
                  : "asset-types",
            ),
        }
      : null;
  const below = fixture ? [] : [inboxAt, manageAt].filter((d) => d !== null);
  const purchaseAt: Destination | null = fixture
    ? {
        key: "purchase-fixture",
        label: purchaseCopy.title,
        icon: "part",
        current: fixture.purchases,
        unbuilt: false,
        tooltip: { title: purchaseCopy.title, badge: purchaseCopy.fixture },
        go: fixture.onPurchases,
      }
    : mayHere(session, "readPurchases")
      ? {
          key: "purchases",
          label: purchaseCopy.title,
          icon: "part",
          current: section === "purchases",
          unbuilt: false,
          tooltip: { title: purchaseCopy.title },
          go: () => onPage("purchases"),
        }
      : null;
  const destinations = [
    ...modules.filter((m) => !fixture || m.id === "parts").map(moduleAt),
    ...(purchaseAt ? [purchaseAt] : []),
  ];

  const switcher =
    !fixture && switcherOpen ? (
      <SiteSwitcher
        id={switcherId}
        anchor={badgeRef}
        session={session}
        organisation={organisation}
        manage={admin ? () => onPage("sites") : null}
        onPick={onSwitchSite}
        onClose={closeSwitcher}
      />
    ) : null;
  const account = (
    placement: "beside" | "above",
    destinations?: Destination[],
  ) => (
    <AccountMenu
      label={placement === "above" ? copy.more : copy.accountLabel(person.name)}
      placement={placement}
      name={person.name}
      email={email}
      line={copy.roleAtSite(roleName(role), site.name)}
      destinations={destinations}
      onSignOut={onSignOut}
      onNotificationSettings={onNotificationSettings}
    />
  );

  if (nav === "bar") {
    const more = [
      ...moreModules.map(moduleAt),
      ...(purchaseAt && !fixture ? [purchaseAt] : []),
      ...below,
    ];
    const ownTitles: Record<OwnTitlePage, string> = {
      "delivery-log": t("web.deliveryLog.title"),
      notifications: notificationsCopy.title,
      "notification-settings": notificationsCopy.title,
      request: t("web.requestView.request"),
    };
    const title =
      fixture?.purchases || page === "purchases"
        ? purchaseCopy.title
        : narrowTitleIsOwn(page)
          ? ownTitles[page]
          : ([...modules.map(moduleAt), ...below].find((d) => d.current)
              ?.label ?? manageLabel);
    return (
      <>
        <header className="shell-narrow-head">
          <div className="dock-brand" role="img" aria-label={copy.hum}>
            <HumMark height={20} />
          </div>
          <span className="narrow-title">{title}</span>
          {narrowStatus}
          {bell ? (
            <button
              ref={bell.buttonRef}
              type="button"
              className={`notif-head-bell${section === "notifications" ? " is-active" : ""}`}
              aria-label={
                bell.badge
                  ? notificationsCopy.bellLabel(bell.badge)
                  : notificationsCopy.title
              }
              aria-current={section === "notifications" ? "page" : undefined}
              onClick={bell.onPress}
            >
              <Icon id="notifications" size={20} stroke={NAV_STROKE} />
              {bell.badge ? (
                <span className="notif-badge" aria-hidden="true">
                  {bell.badge}
                </span>
              ) : null}
            </button>
          ) : null}
          {fixture ? (
            <span className="dock-badge">{site.name}</span>
          ) : (
            <button
              ref={badgeRef}
              type="button"
              className="dock-badge"
              aria-label={copy.siteBadgeLabel(site.code, site.name)}
              aria-expanded={switcherOpen}
              aria-controls={switcherOpen ? switcherId : undefined}
              onClick={() => setSwitcherOpen((open) => !open)}
            >
              {site.code}
            </button>
          )}
        </header>
        <nav
          className="shell-bar"
          aria-label={copy.modulesNav}
          onKeyDown={moveBetween}
        >
          {(fixture ? destinations : barModules.map(moduleAt)).map((d) => (
            <button
              key={d.key}
              type="button"
              data-nav-item=""
              className={`bar-tab${d.current ? " is-active" : ""}${d.unbuilt ? " is-unbuilt" : ""}`}
              aria-current={d.current ? "page" : undefined}
              onClick={d.go}
            >
              <Icon id={d.icon} size={20} stroke={NAV_STROKE} />
              <span>{d.label}</span>
            </button>
          ))}
          {!fixture && (
            <div className="bar-more">
              <MenuTrigger isOpen={menuOpen} onOpenChange={setMenuOpen}>
                <button
                  type="button"
                  data-nav-item=""
                  className={`bar-tab${more.some((d) => d.current) ? " is-active" : ""}`}
                >
                  <Icon id="more" size={20} stroke={NAV_STROKE} />
                  <span>{copy.more}</span>
                </button>
                {account("above", more)}
              </MenuTrigger>
            </div>
          )}
        </nav>
        {switcher}
      </>
    );
  }

  const tile = (d: Destination, order: number) => (
    <DockButton
      key={d.key}
      tooltip={d.tooltip}
      className={`dock-tile${d.current ? " is-active" : ""}${d.unbuilt ? " is-unbuilt" : ""}`}
      current={d.current}
      order={order}
      navItem
      {...tipFor(d.key)}
      onPress={d.go}
    >
      <Icon id={d.icon} size={20} stroke={NAV_STROKE} />
      <span className="dock-label">{d.label}</span>
      {d.key === "conflicts" && inboxBadge ? (
        <span
          className={`notif-badge${inboxBadge.alert ? " is-alert" : ""}`}
          aria-hidden="true"
        >
          {inboxBadge.count.toLocaleString("en-GB")}
        </span>
      ) : null}
    </DockButton>
  );

  return (
    <>
      <nav
        className="shell-dock"
        aria-label={copy.modulesNav}
        onKeyDown={moveBetween}
      >
        <div className="dock-brand" role="img" aria-label={copy.hum}>
          <HumMark height={20} />
        </div>
        {fixture ? (
          <span className="dock-badge" title={site.name}>
            {site.code}
          </span>
        ) : (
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
        )}
        <ul className="dock-modules">
          {fixture
            ? destinations.map((d, i) => <li key={d.key}>{tile(d, i + 1)}</li>)
            : modules.map((m, i) => (
                <Fragment key={m.id}>
                  <li>{tile(moduleAt(m), i + 1)}</li>
                  {m.id === "parts" && purchaseAt && (
                    <li>{tile(purchaseAt, i + 2)}</li>
                  )}
                  {import.meta.env.DEV &&
                    m.id === "parts" &&
                    typeof window !== "undefined" &&
                    new URLSearchParams(window.location.search).get(
                      "purchases",
                    ) === "fixture" && (
                      <li>
                        {tile(
                          {
                            key: "purchase-fixture",
                            label: purchaseCopy.title,
                            icon: "part",
                            current: false,
                            unbuilt: false,
                            tooltip: {
                              title: purchaseCopy.title,
                              badge: purchaseCopy.fixture,
                            },
                            go: () => window.location.assign("/purchases.html"),
                          },
                          i + 2,
                        )}
                      </li>
                    )}
                </Fragment>
              ))}
        </ul>
        <div className="dock-bottom">
          {bell ? (
            <DockButton
              tooltip={{ title: notificationsCopy.title }}
              label={
                bell.badge ? notificationsCopy.bellLabel(bell.badge) : undefined
              }
              className={`dock-tile${section === "notifications" ? " is-active" : ""}`}
              current={section === "notifications"}
              order={modules.length + 1}
              navItem
              buttonRef={bell.buttonRef}
              expanded={bell.open}
              controls={bell.open ? bell.controls : undefined}
              {...tipFor("notifications")}
              tipOpen={tip === "notifications" && !bell.open}
              onPress={bell.onPress}
            >
              <Icon id="notifications" size={20} stroke={NAV_STROKE} />
              <span className="dock-label">{notificationsCopy.title}</span>
              {bell.badge ? (
                <span className="notif-badge" aria-hidden="true">
                  {bell.badge}
                </span>
              ) : null}
            </DockButton>
          ) : null}
          {below.map((d, i) =>
            tile(d, modules.length + 1 + (bell ? 1 : 0) + i),
          )}
          <div className="dock-account">
            {fixture ? (
              <span
                className="dock-avatar"
                role="img"
                title={person.name}
                aria-label={person.name}
              >
                {person.initials}
              </span>
            ) : (
              <DockButton
                tooltip={{ title: person.name }}
                label={copy.accountLabel(person.name)}
                className="dock-avatar"
                order={modules.length + 1 + (bell ? 1 : 0) + below.length}
                menu={{
                  isOpen: menuOpen,
                  onOpenChange: setMenuOpen,
                  content: account("beside"),
                }}
                {...tipFor("account")}
                tipOpen={tip === "account" && !menuOpen}
              >
                <span aria-hidden="true">{person.initials}</span>
              </DockButton>
            )}
          </div>
        </div>
      </nav>
      {switcher}
    </>
  );
}
