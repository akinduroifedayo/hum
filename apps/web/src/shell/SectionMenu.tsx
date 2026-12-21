import { t } from "@hum/i18n/web";
import { useEffect, useRef, useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { Icon } from "./Icon.tsx";

function sections(root: Element, selector: string) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (node) =>
      !node.closest("[hidden],[inert],dialog,[popover],[aria-hidden=true]") &&
      node.textContent?.trim(),
  );
}

export function SectionMenu({
  scope,
  headings = "h2",
}: {
  scope: string;
  headings?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [entries, setEntries] = useState<HTMLElement[]>([]);
  useEffect(() => {
    const root = ref.current?.closest(scope);
    if (!root) return;
    const read = () => {
      const next = sections(root, headings);
      setEntries((old) =>
        old.length === next.length && old.every((el, i) => next[i] === el)
          ? old
          : next,
      );
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "inert", "aria-hidden"],
    });
    return () => observer.disconnect();
  }, [scope, headings]);
  const title = t("web.record.sections");
  const [links, setLinks] = useState<{ heading: HTMLElement; label: string }[]>(
    [],
  );
  function collect() {
    const targets = entries.filter(
      (el) => el.isConnected && el.getClientRects().length,
    );
    setLinks(
      targets
        .map((heading) => {
          const copy = heading.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll(
              ".sr-only,.row-quantity,.at-count,button,svg,[aria-hidden=true]",
            )
            .forEach((node) => {
              node.remove();
            });
          return {
            heading,
            label: copy.textContent?.trim() || heading.innerText.trim(),
          };
        })
        .filter((link) => link.label),
    );
  }
  function jump(heading: HTMLElement) {
    if (!ref.current?.closest(scope)?.contains(heading)) return;
    if (!heading.hasAttribute("tabindex")) {
      heading.tabIndex = -1;
      heading.addEventListener(
        "blur",
        () => heading.removeAttribute("tabindex"),
        { once: true },
      );
    }
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start", behavior: "instant" });
  }
  return (
    <div className="record-index" ref={ref} hidden={entries.length < 2}>
      <MenuTrigger
        onOpenChange={(open) => {
          if (open) collect();
        }}
      >
        <button
          type="button"
          className="hum-btn hum-btn--secondary index-trigger"
          aria-label={title}
          title={title}
        >
          <Icon id="menu" size={15} />
          <span>{title}</span>
          <Icon id="chevron-down" size={13} />
        </button>
        <Menu
          aria-label={title}
          placement="bottom end"
          popoverClassName="wo-section-links"
        >
          {links.map(({ heading, label }, i) => (
            <MenuItem
              key={heading.id || i}
              id={i}
              textValue={label}
              onAction={() => jump(heading)}
            >
              {label}
            </MenuItem>
          ))}
        </Menu>
      </MenuTrigger>
    </div>
  );
}
