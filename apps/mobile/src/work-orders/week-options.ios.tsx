import { Button, Host, Image, Menu, Section } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  background,
  buttonStyle,
  contentShape,
  disabled,
  frame,
  menuIndicator,
  menuStyle,
  padding,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import type { ComponentProps } from "react";
import { frostedBack } from "../shell/layout.ts";
import { useShell } from "../shell/ui";
import type { WeekOption, WeekOptionsMenuProps } from "./WeekParts";

/**
 * The header's icons as SF Symbols (DESIGN.md › Planner's week: the items keep
 * `lock` for the lock actions and `history` for Schedule changes; #433).
 */
const symbol: Record<
  WeekOption["id"],
  NonNullable<ComponentProps<typeof Button>["systemImage"]>
> = {
  draft: "calendar",
  lock: "lock",
  unlock: "lock",
  changes: "clock.arrow.circlepath",
};

/** Hit area around the 40pt round, like MoreControl's hitSlop. */
const slop = (frostedBack.hit - frostedBack.height) / 2;

/**
 * iOS: the week options as a pull-down anchored to the bar's round More
 * (#175 batch 9 item 1). The round is the whole trigger, with no button
 * chrome or chevron. Drafting… shows disabled; offline, the note heads the
 * menu (DESIGN.md › Who sees what).
 */
export function WeekOptionsMenu({
  label,
  options,
  note,
  onPick,
}: WeekOptionsMenuProps) {
  const { colors, scheme } = useShell();
  const items = options.map((option) => (
    <Button
      key={option.id}
      label={option.label}
      systemImage={symbol[option.id]}
      onPress={() => onPick(option.id)}
      modifiers={[disabled(option.disabled === true)]}
    />
  ));
  return (
    <Host
      colorScheme={scheme}
      style={{
        width: frostedBack.hit,
        height: frostedBack.hit,
        margin: -slop,
      }}
    >
      <Menu
        label={
          <Image
            systemName="ellipsis"
            size={frostedBack.chevron}
            color={colors.textPrimary}
            modifiers={[
              frame({ width: frostedBack.height, height: frostedBack.height }),
              background(
                scheme === "dark" ? colors.surfaceElevated : colors.surface,
                shapes.circle(),
              ),
              padding({ all: slop }),
              contentShape(shapes.rectangle()),
            ]}
          />
        }
        modifiers={[
          menuStyle("button"),
          buttonStyle("plain"),
          menuIndicator("hidden"),
          accessibilityLabel(label),
        ]}
      >
        {note ? <Section title={note}>{items}</Section> : items}
      </Menu>
    </Host>
  );
}
