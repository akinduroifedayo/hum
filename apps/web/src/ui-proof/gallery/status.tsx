import { t } from "@hum/i18n/web-ui";
import { type ReactNode, useState } from "react";
import type { Key } from "react-aria-components";
import { Badge } from "../../ui/badge.tsx";
import { Chip, ChipGroup } from "../../ui/chip.tsx";
import { Skeleton, SkeletonText } from "../../ui/skeleton.tsx";
import { StatusDot, type StatusDotColor } from "../../ui/status-dot.tsx";
import { Tag, TagGroup } from "../../ui/tag-group.tsx";
import type { GalleryGroup, StateName } from "../parts.ts";

/** A list-row width, so a truncating pill or tag shows its `…`. */
const ROW = { display: "inline-flex", maxWidth: 160, minWidth: 0 } as const;

/** Readiness filter chips for the work order tray, with mono counts. */
function ReadinessChips({ state }: { state: StateName }) {
  const isSelected = state === "selected";
  return (
    <ChipGroup
      aria-label={t("web-ui.gallery.status.readiness")}
      // Nothing on but in `selected`, so each state shows one look.
      disallowEmptySelection={false}
      defaultSelectedKeys={isSelected ? ["not-ready"] : []}
      isDisabled={state === "disabled"}
    >
      <Chip id="all" count={58}>
        {t("web-ui.gallery.status.all")}
      </Chip>
      <Chip id="ready" count={40}>
        {t("web-ui.gallery.status.ready")}
      </Chip>
      <Chip id="not-ready" count={18}>
        {t("web-ui.gallery.status.notReady")}
      </Chip>
      <Chip id="down" count={2}>
        {t("web-ui.gallery.status.down")}
      </Chip>
    </ChipGroup>
  );
}

function DotWord({
  color,
  children,
}: {
  color: StatusDotColor;
  children: ReactNode;
}) {
  return (
    <span className="proof-toggle">
      <StatusDot color={color} />
      {children}
    </span>
  );
}

const CREWS = [
  { id: "crew-a", name: t("web-ui.gallery.status.crewA") },
  { id: "crew-b", name: t("web-ui.gallery.status.crewB") },
  { id: "night", name: t("web-ui.gallery.status.nightShift") },
];

/** People on WO-1048; removing a tag drops them from the list. */
function PeopleTags({ state }: { state: StateName }) {
  const [people, setPeople] = useState([
    { id: "dana", name: t("web-ui.gallery.status.danaReyes") },
    { id: "marco", name: t("web-ui.gallery.status.marcoVLez") },
    {
      id: "third",
      name:
        state === "long"
          ? t("web-ui.gallery.status.oluwaseunAdeyemiWhitaker")
          : t("web-ui.gallery.status.ahmedSiddiqui"),
    },
  ]);
  const remove = (keys: Set<Key>) =>
    setPeople((list) => list.filter((person) => !keys.has(person.id)));
  return (
    <TagGroup
      label={t("web-ui.gallery.status.peopleOnWo1048")}
      size="small"
      items={people}
      onRemove={remove}
      disabledKeys={state === "disabled" ? people.map((p) => p.id) : []}
      emptyState={t("web-ui.gallery.status.noOneYet")}
    >
      {(person) => <Tag id={person.id}>{person.name}</Tag>}
    </TagGroup>
  );
}

export const status: GalleryGroup<
  "Badge" | "Chip" | "StatusDot" | "TagGroup" | "Skeleton"
> = {
  Badge: {
    states: ["rest", "long"],
    render: (state) =>
      state === "long" ? (
        <div className="proof-row">
          <span style={ROW}>
            <Badge color="amber" truncate>
              {t("web-ui.gallery.status.notReadyWaitingForMachine")}
            </Badge>
          </span>
          <Badge color="redline">
            {t("web-ui.gallery.status.needsReview")}
          </Badge>
        </div>
      ) : (
        <div className="proof-row">
          <Badge color="clear">{t("web-ui.gallery.status.ready")}</Badge>
          <Badge color="amber">{t("web-ui.gallery.status.notReady")}</Badge>
          <Badge color="redline">
            {t("web-ui.gallery.status.needsReview")}
          </Badge>
          <Badge color="focus">{t("web-ui.gallery.status.sent")}</Badge>
          <Badge icon="lock">{t("web-ui.gallery.status.locked")}</Badge>
          <Badge color="outline" icon="status-scheduled">
            {t("web-ui.gallery.status.scheduled")}
          </Badge>
          <Badge icon="history" count={12}>
            {t("web-ui.gallery.status.backlog")}
          </Badge>
          <Badge variant="agent">{t("web-ui.gallery.status.agent")}</Badge>
        </div>
      ),
  },
  Chip: {
    states: [
      "rest",
      "hover",
      "focus",
      "pressed",
      "selected",
      "disabled",
      "long",
    ],
    render: (state) =>
      state === "long" ? (
        <div className="proof-row">
          <span style={ROW}>
            <Chip icon="filter" count={7}>
              {t("web-ui.gallery.status.holdReasonWaitingForMachine")}
            </Chip>
          </span>
        </div>
      ) : (
        <div className="proof-row">
          <ReadinessChips state={state} />
          <Chip
            icon="filter"
            isSelected={state === "selected"}
            isDisabled={state === "disabled"}
          >
            {t("web-ui.gallery.status.statusPlannedScheduled")}
          </Chip>
        </div>
      ),
  },
  StatusDot: {
    states: ["rest"],
    render: () => (
      <div className="proof-row">
        <DotWord color="clear">{t("web-ui.gallery.status.synced")}</DotWord>
        <DotWord color="amber">{t("web-ui.gallery.status.queued")}</DotWord>
        <DotWord color="redline">{t("web-ui.gallery.status.stopped")}</DotWord>
        <DotWord color="focus">{t("web-ui.gallery.status.uploading")}</DotWord>
        <DotWord color="neutral">
          {t("web-ui.gallery.status.savedOnDevice")}
        </DotWord>
      </div>
    ),
  },
  TagGroup: {
    states: ["rest", "hover", "focus", "selected", "disabled", "error", "long"],
    render: (state) => (
      <div className="proof-row">
        <TagGroup
          label={t("web-ui.gallery.status.crews")}
          selectionMode="multiple"
          defaultSelectedKeys={state === "selected" ? ["crew-a"] : []}
          disabledKeys={state === "disabled" ? CREWS.map((c) => c.id) : []}
          isInvalid={state === "error"}
          errorMessage={t("web-ui.gallery.status.pickAtLeastOneCrew")}
          hint={t("web-ui.gallery.status.casePackerCp04Runs")}
        >
          {CREWS.map((crew) => (
            <Tag key={crew.id} id={crew.id}>
              {crew.id === "night" && state === "long"
                ? t("web-ui.gallery.status.nightShiftWeekendsAndHoliday")
                : crew.name}
            </Tag>
          ))}
        </TagGroup>
        <PeopleTags state={state} />
      </div>
    ),
  },
  Skeleton: {
    states: ["rest"],
    render: () => (
      <div className="proof-row" style={{ width: 220 }} aria-busy="true">
        <Skeleton shape="circle" style={{ width: 28, height: 28 }} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <SkeletonText lines={3} />
        </span>
        <Skeleton style={{ width: "100%", height: 64 }} />
      </div>
    ),
  },
};
