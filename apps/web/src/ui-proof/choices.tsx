import { t } from "@hum/i18n/web-ui";
import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";
import { useState } from "react";
import { Badge } from "../ui/badge.tsx";
import { Chip, ChipGroup } from "../ui/chip.tsx";
import { Skeleton } from "../ui/skeleton.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";
import { ChoicePair, Grounds, Pick } from "./frame.tsx";
import { ProofSection } from "./sections.tsx";
import { BoardSegments, counted, Segmented } from "./segments.tsx";
import {
  ShippedViews,
  WorkOrderScreen,
  WorkOrdersScreen,
  WorkOrderTable,
  WorkOrderTableEmpty,
  WorkOrderTableFailed,
  WorkOrderTableLoading,
} from "./wrappers.tsx";

/**
 * The open choices (#881, the design lead's targets, section 5): where the
 * record header's status pill sits (board 05, A and B; C is ruled out and
 * left off), and the Work orders filter as a second tray or as chips
 * (board 08). Neither side is Hum's default yet, so both are marked as
 * proposals. Shipped screens stay as built in #821.
 */

type Variant = "A" | "B";

interface Header {
  code: string;
  title: string;
  facts: string;
  pills: readonly ("in_progress" | "on_hold" | "overdue")[];
}

const SHORT: Header = {
  // i18n-ignore: a record code, not words
  code: "WO-2418",
  title: t("web-ui.choices.shortTitle"),
  facts: t("web-ui.choices.shortFacts"),
  pills: ["in_progress"],
};
const LONG: Header = {
  // i18n-ignore: a record code, not words
  code: "PM-NGVI-2026-000418",
  title: t("web-ui.choices.longTitle"),
  facts: t("web-ui.choices.longFacts"),
  pills: ["on_hold", "overdue"],
};

function Pills({ pills }: { pills: Header["pills"] }) {
  return pills.map((p) =>
    p === "overdue" ? (
      <Badge key={p} color="redline">
        {t("web-ui.choices.overdue")}
      </Badge>
    ) : (
      <StatusPill key={p} status={p satisfies WorkOrderStatus} />
    ),
  );
}

/**
 * The #821 title block, with the shipped classes: ID line, title, facts
 * line. A puts the pills on the ID line; B gives them a line under the facts.
 */
function TitleBlock({
  variant,
  header,
  page = false,
}: {
  variant: Variant;
  header: Header;
  page?: boolean;
}) {
  const Title = page ? "h1" : "h3";
  return (
    <div className="wo-title-block">
      <p className="wo-meta">
        <span className="hum-tag-id">{header.code}</span>
        {variant === "A" ? <Pills pills={header.pills} /> : null}
      </p>
      <Title className="wo-title">{header.title}</Title>
      <p className="hum-type-meta wo-meta">{header.facts}</p>
      {variant === "B" ? (
        <p className="wo-meta">
          <Pills pills={header.pills} />
        </p>
      ) : null}
    </div>
  );
}

/**
 * The title block while the record loads: flat bars in its own lines. A's
 * pill bar sits on the ID line; B's takes a fourth line under the facts.
 */
function TitleBlockLoading({ variant }: { variant: Variant }) {
  const pill = <Skeleton shape="text" style={{ width: 88, height: 22 }} />;
  return (
    <div
      className="proof-header-loading"
      role="status"
      aria-busy="true"
      aria-label={t("web-ui.choices.loading")}
    >
      <span className="proof-row">
        <Skeleton shape="text" style={{ width: 64, height: 12 }} />
        {variant === "A" ? pill : null}
      </span>
      <Skeleton shape="text" style={{ width: "70%", height: 22 }} />
      <Skeleton shape="text" style={{ width: "50%", height: 12 }} />
      {variant === "B" ? pill : null}
    </div>
  );
}

function RailTabs() {
  return (
    <Segmented
      label={t("web-ui.choices.view")}
      items={[
        ["details", t("web-ui.choices.details")],
        ["activity", counted(t("web-ui.choices.activity"), 3)],
      ]}
    />
  );
}

function RecordHeader() {
  const bare = (variant: Variant) => (
    <Grounds>
      <TitleBlock variant={variant} header={SHORT} />
      <TitleBlock variant={variant} header={LONG} />
      <TitleBlockLoading variant={variant} />
    </Grounds>
  );
  const screen = (variant: Variant) => (
    <WorkOrderScreen
      titleBlock={<TitleBlock variant={variant} header={SHORT} page />}
      rail={<RailTabs />}
    />
  );
  const a = t("web-ui.choices.variantA");
  const b = t("web-ui.choices.variantB");
  return (
    <Pick
      id="choice-header"
      title={t("web-ui.choices.recordHeader")}
      advice={t("web-ui.choices.recordHeaderAdvice")}
      bare={
        <ChoicePair
          sides={[
            [a, bare("A")],
            [b, bare("B")],
          ]}
        />
      }
      wrapped={
        <ChoicePair
          stacked
          sides={[
            [a, screen("A")],
            [b, screen("B")],
          ]}
        />
      }
    />
  );
}

/* ------------------------------------------------------- the filter, B */

type ChipState = "none" | "some" | "loading" | "empty" | "failed";

/** Board 08, B: `Open | Closed and cancelled` as chips. */
function ViewChips({ state = "some" }: { state?: ChipState }) {
  const [picked, setPicked] = useState<string[]>(
    state === "none" ? [] : state === "empty" ? ["closed"] : ["open"],
  );
  const counts = state !== "loading" && state !== "failed";
  return (
    <ChipGroup
      aria-label={workOrdersCopy.views}
      disallowEmptySelection={state !== "none"}
      selectedKeys={picked}
      onSelectionChange={(keys) => setPicked([...keys].map(String))}
    >
      <Chip
        id="open"
        shape="round"
        count={counts ? (state === "empty" ? 0 : 4) : undefined}
      >
        {workOrdersCopy.open}
      </Chip>
      <Chip id="closed" shape="round" count={counts ? 0 : undefined}>
        {workOrdersCopy.closedAndCancelled}
      </Chip>
    </ChipGroup>
  );
}

const STATUSES = [
  "requested",
  "approved",
  "planned",
  "scheduled",
  "in_progress",
  "on_hold",
  "complete",
  "closed",
  "cancelled",
] as const satisfies readonly WorkOrderStatus[];

/** Many chips in a narrow place: they wrap, nothing shrinks. */
function ManyChips() {
  const [picked, setPicked] = useState<string[]>(["scheduled", "on_hold"]);
  return (
    <ChipGroup
      aria-label={t("web-ui.choices.statuses")}
      selectionMode="multiple"
      selectedKeys={picked}
      onSelectionChange={(keys) => setPicked([...keys].map(String))}
    >
      {STATUSES.map((s, i) => (
        <Chip key={s} id={s} shape="round" count={(i * 7 + 3) % 40}>
          {workOrderStatusLabels[s]}
        </Chip>
      ))}
    </ChipGroup>
  );
}

function FilterTest() {
  const bare = (
    <Grounds>
      <div className="proof-chip-rows">
        <span className="proof-note">{t("web-ui.choices.nonePicked")}</span>
        <ViewChips state="none" />
        <span className="proof-note">{t("web-ui.choices.onePicked")}</span>
        <ViewChips />
        <span className="proof-note">{t("web-ui.choices.wrapping")}</span>
        <div className="is-narrow">
          <ManyChips />
        </div>
      </div>
    </Grounds>
  );
  const tray = (
    <WorkOrdersScreen
      switcher={<BoardSegments />}
      filter={<ShippedViews />}
      body={<WorkOrderTable />}
    />
  );
  const chips = (state: ChipState) => (
    <WorkOrdersScreen
      switcher={<BoardSegments />}
      filter={<ViewChips state={state} />}
      body={
        state === "loading" ? (
          <WorkOrderTableLoading />
        ) : state === "empty" ? (
          <WorkOrderTableEmpty />
        ) : state === "failed" ? (
          <WorkOrderTableFailed />
        ) : (
          <WorkOrderTable />
        )
      }
    />
  );
  return (
    <Pick
      id="choice-filter"
      title={t("web-ui.choices.filter")}
      advice={t("web-ui.choices.filterAdvice")}
      bare={
        <ChoicePair
          sides={[
            [
              t("web-ui.choices.trayA"),
              <Grounds key="a">
                <ShippedViews />
              </Grounds>,
              true,
            ],
            [t("web-ui.choices.roundChipsB"), bare],
          ]}
        />
      }
      wrapped={
        <ChoicePair
          stacked
          sides={[
            [t("web-ui.choices.trayA"), tray, true],
            [t("web-ui.choices.roundChipsB"), chips("some")],
            [t("web-ui.choices.chipsLoading"), chips("loading")],
            [t("web-ui.choices.chipsEmpty"), chips("empty")],
            [t("web-ui.choices.chipsFailed"), chips("failed")],
          ]}
        />
      }
    />
  );
}

export function OpenChoices() {
  return (
    <ProofSection
      id="proof-choices"
      title={t("web-ui.choices.title")}
      note={t("web-ui.choices.note")}
    >
      <RecordHeader />
      <FilterTest />
    </ProofSection>
  );
}
