import { manageGroup, type Person, type Role, type Site } from "@hum/session";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  copy,
  laterVersionMessage,
  moduleMessage,
  modules,
  moduleTooltip,
  type Tooltip,
} from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

function DockButton({
  tooltip,
  label,
  className,
  current,
  tipOpen,
  onTip,
  onPress,
  children,
}: {
  tooltip: Tooltip;
  label: string;
  className: string;
  current?: boolean;
  tipOpen: boolean;
  onTip: (show: boolean) => void;
  onPress: () => void;
  children: ReactNode;
}) {
  const tipId = useId();
  return (
    <div className="dock-item">
      <button
        type="button"
        className={className}
        aria-label={label}
        aria-current={current ? "page" : undefined}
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

export function Dock({
  person,
  site,
  role,
  notify,
}: {
  person: Person;
  site: Site;
  role: Role;
  notify: (message: string) => void;
}) {
  const [tip, setTip] = useState<string | null>(null);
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
    <nav className="shell-dock" aria-label={copy.modulesNav}>
      <div className="dock-brand" role="img" aria-label={copy.hum}>
        <Icon id="brand" size={20} />
      </div>
      <DockButton
        tooltip={{ title: site.name }}
        label={copy.siteBadgeLabel(site.code, site.name)}
        className="dock-badge"
        {...tipFor("site")}
        onPress={() => notify(laterVersionMessage("siteSwitcher"))}
      >
        {site.code}
      </DockButton>
      <hr className="dock-divider" />
      <ul className="dock-modules">
        {modules.map((m) => (
          <li key={m.id}>
            <DockButton
              tooltip={moduleTooltip(m)}
              label={m.label}
              className={`dock-tile${m.built ? " is-active" : " is-unbuilt"}`}
              current={m.built}
              {...tipFor(m.id)}
              onPress={() => {
                const message = moduleMessage(m);
                if (message) notify(message);
              }}
            >
              <Icon id={m.icon} size={20} />
            </DockButton>
          </li>
        ))}
      </ul>
      <div className="dock-bottom">
        {manageGroup(role).length > 0 ? (
          <DockButton
            tooltip={{ title: copy.manage }}
            label={copy.manage}
            className="dock-tile"
            {...tipFor("manage")}
            onPress={() => notify(laterVersionMessage("manage"))}
          >
            <Icon id="gear" size={20} />
          </DockButton>
        ) : null}
        <DockButton
          tooltip={{ title: person.name }}
          label={copy.accountLabel(person.name)}
          className="dock-avatar"
          {...tipFor("account")}
          onPress={() => notify(laterVersionMessage("account"))}
        >
          <span aria-hidden="true">{person.initials}</span>
        </DockButton>
      </div>
    </nav>
  );
}
