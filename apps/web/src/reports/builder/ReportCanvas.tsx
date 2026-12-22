import { t } from "@hum/i18n/web";
import {
  isUnresolvedReportChart,
  MAX_REPORT_BLOCK_ROWS,
  MAX_REPORT_NAME,
  MAX_REPORT_TEXT,
  REPORT_MEASURES,
  REPORT_PAGE_COLUMNS,
  type ReportBlock,
  type ReportBlockGroup,
  type ReportContent,
  type ReportMeasure,
  type ReportPages,
  type ReportTab,
  reportMeasureLabel,
  type UnresolvedReportChart,
} from "@hum/session";
import {
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "../../shell/Icon.tsx";
import type { IconId } from "../../shell-model.ts";
import {
  addGroup,
  blockId,
  changeWords,
  dropPlace,
  duplicateChart,
  findChart,
  placeBlock,
  placeOf,
  type ReportEdit,
  removeChart,
  removeGroup,
  removeWords,
  renameGroup,
  resizeBlock,
  resolveChart,
  sendBlockToTab,
  stepBlock,
} from "./builder-edits.ts";
import { chartName } from "./builder-words.ts";
import { ChartPreview } from "./ChartPreview.tsx";
import { StepButtons } from "./ChartSettings.tsx";
import { SelectField, TextField } from "./fields.tsx";
import type { ReportPreview } from "./report-author.ts";

export const tabName = (
  { title }: Pick<ReportTab, "title">,
  at: number,
): string => title ?? t("web.report-builder.page.name", { place: at + 1 });

const WIDTHS = [3, 4, 6, 8, 9, 12] as const;
const NEW_CHART = "none";

interface CanvasProps {
  content: ReportContent;
  /** The pages on screen, which a report without pages of its own doesn't hold. */
  pages: ReportPages;
  tab: ReportTab;
  preview: ReportPreview;
  selected: string | null;
  timeZone: string;
  disabled: boolean;
  /** Edits made over `pages`. */
  edit: ReportEdit;
  newId: () => string;
  onSelect: (chart: string) => void;
}

function BlockTool({
  icon,
  label,
  disabled,
  pressed,
  onClick,
}: {
  icon: IconId;
  label: string;
  disabled: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="rb-icon-btn"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon id={icon} size={16} />
    </button>
  );
}

function SizeFields({
  block,
  name,
  disabled,
  edit,
  newId,
}: Pick<CanvasProps, "disabled" | "edit" | "newId"> & {
  block: ReportBlock;
  name: string;
}) {
  const { columns, rows } = block.size;
  const widths = [...new Set([...WIDTHS, columns])].sort((a, b) => a - b);
  const heights = Array.from(
    { length: MAX_REPORT_BLOCK_ROWS },
    (_, at) => at + 1,
  );
  const resize = (size: Partial<typeof block.size>) =>
    edit((now) =>
      resizeBlock(now, blockId(block), { columns, rows, ...size }, newId),
    );
  return (
    <>
      <SelectField
        label={t("web.report-builder.block.width", { name })}
        hideLabel
        value={String(columns)}
        disabled={disabled}
        choices={widths.map((width) => ({
          value: String(width),
          label: t("web.report-builder.block.columns", {
            width,
            all: REPORT_PAGE_COLUMNS,
          }),
        }))}
        onChange={(width) => resize({ columns: Number(width) })}
      />
      <SelectField
        label={t("web.report-builder.block.height", { name })}
        hideLabel
        value={String(rows)}
        disabled={disabled}
        choices={heights.map((count) => ({
          value: String(count),
          label: t("web.report-builder.block.rows", { count }),
        }))}
        onChange={(height) => resize({ rows: Number(height) })}
      />
    </>
  );
}

function Unresolved({
  chart,
  disabled,
  edit,
}: Pick<CanvasProps, "disabled" | "edit"> & { chart: UnresolvedReportChart }) {
  const measures = Object.keys(REPORT_MEASURES) as ReportMeasure[];
  return (
    <div className="rb-unresolved">
      <p>
        {t("web.report-builder.unresolved.body", {
          measure: chart.unresolved.measure,
        })}
      </p>
      <SelectField<ReportMeasure | typeof NEW_CHART>
        label={t("web.report-builder.unresolved.label")}
        value={NEW_CHART}
        disabled={disabled}
        choices={[
          {
            value: NEW_CHART,
            label: t("web.report-builder.unresolved.choose"),
            disabled: true,
          },
          ...measures.map((measure) => ({
            value: measure,
            label: reportMeasureLabel(measure),
          })),
        ]}
        onChange={(measure) => {
          if (measure !== NEW_CHART)
            edit((now) => resolveChart(now, chart.id, measure));
        }}
      />
    </div>
  );
}

function ChartBody({
  id,
  content,
  preview,
  timeZone,
  disabled,
  edit,
}: Pick<
  CanvasProps,
  "content" | "preview" | "timeZone" | "disabled" | "edit"
> & { id: string }) {
  const given = content.definition.charts.find((chart) => chart.id === id);
  if (!given) return null;
  if (isUnresolvedReportChart(given))
    return <Unresolved chart={given} disabled={disabled} edit={edit} />;
  const result = preview.results?.find(({ chart }) => chart.id === id);
  if (result?.chart.measure === given.measure)
    return (
      <ChartPreview
        result={result}
        name={chartName(given)}
        timeZone={timeZone}
      />
    );
  return preview.running ? (
    <div className="rb-chart rb-chart-wait" aria-hidden="true" />
  ) : (
    <p className="rb-note">{t("web.report-builder.preview.waiting")}</p>
  );
}

function blockName(content: ReportContent, block: ReportBlock): string {
  if (block.kind !== "chart") return block.text;
  const chart = findChart(content, block.chart);
  if (chart) return chartName(chart);
  const given = content.definition.charts.find(({ id }) => id === block.chart);
  return given?.title ?? t("web.report-builder.unresolved.name");
}

/** One page of the report as readers will see it, with the controls to change it. */
export function ReportCanvas({
  content,
  pages,
  tab,
  preview,
  selected,
  timeZone,
  disabled,
  edit,
  newId,
  onSelect,
}: CanvasProps) {
  const root = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const moved = useRef<{ id: string; name: string } | null>(null);
  const context = { disabled, edit, newId };

  useEffect(() => {
    const last = moved.current;
    const place = last && placeOf(pages, last.id);
    if (!last || !place) return;
    moved.current = null;
    setSaid(
      t("web.report-builder.block.moved", {
        name: last.name,
        place: place.at + 1,
        all: place.count,
      }),
    );
    if (document.activeElement && document.activeElement !== document.body)
      return;
    root.current
      ?.querySelector<HTMLElement>(`[data-rb-block="${last.id}"]`)
      ?.focus();
  }, [pages]);

  const move = (block: ReportBlock, change: Parameters<ReportEdit>[0]) => {
    moved.current = { id: blockId(block), name: blockName(content, block) };
    edit(change);
  };

  const drop = (event: DragEvent, group: ReportBlockGroup) => {
    event.preventDefault();
    const id = dragging;
    setDragging(null);
    setOver(null);
    if (!id) return;
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-rb-block]")
        : null;
    const box = target?.getBoundingClientRect();
    const at = dropPlace(
      group.blocks,
      id,
      target?.dataset.rbBlock ?? null,
      box !== undefined && event.clientX > box.left + box.width / 2,
    );
    const block = tab.groups
      .flatMap(({ blocks }) => blocks)
      .find((each) => blockId(each) === id);
    const from = placeOf(pages, id);
    const stays = from?.group === group.id && from.at === at;
    if (at !== null && block && !stays)
      move(block, (now) => placeBlock(now, id, group.id, at, newId));
  };

  const blockView = (
    block: ReportBlock,
    at: number,
    group: ReportBlockGroup,
    groupAt: number,
  ): ReactNode => {
    const id = blockId(block);
    const name = blockName(content, block);
    const editing = writing === id;
    const chart = block.kind === "chart" ? findChart(content, id) : null;
    const style: CSSProperties & Record<`--${string}`, number> = {
      "--rb-columns": block.size.columns,
      "--rb-rows": block.size.rows,
    };
    return (
      <article
        key={id}
        data-rb-block={id}
        tabIndex={-1}
        aria-label={name}
        className={`rb-block is-${block.kind}${selected === id ? " is-selected" : ""}${dragging === id ? " is-dragging" : ""}`}
        style={style}
        draggable={!disabled && !editing}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", name);
          setDragging(id);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOver(null);
        }}
      >
        <header className="rb-block-head">
          <span className="rb-grip" aria-hidden="true">
            <Icon id="grip" size={16} />
          </span>
          {block.kind === "chart" ? <h3>{name}</h3> : <span />}
          <StepButtons
            name={name}
            first={groupAt === 0 && at === 0}
            last={
              groupAt === tab.groups.length - 1 &&
              at === group.blocks.length - 1
            }
            disabled={disabled}
            onStep={(by) => move(block, (now) => stepBlock(now, id, by, newId))}
          >
            {block.kind === "chart" ? (
              <>
                {chart ? (
                  <>
                    <BlockTool
                      icon="pencil"
                      label={t("web.report-builder.block.edit", { name })}
                      pressed={selected === id}
                      disabled={false}
                      onClick={() => onSelect(id)}
                    />
                    <BlockTool
                      icon="copy"
                      label={t("web.report-builder.block.duplicate", { name })}
                      disabled={disabled}
                      onClick={() =>
                        edit(
                          (now) =>
                            duplicateChart(now, id, newId)?.content ?? null,
                        )
                      }
                    />
                  </>
                ) : null}
                <BlockTool
                  icon="close"
                  label={t("web.report-builder.block.remove", { name })}
                  disabled={disabled}
                  onClick={() => edit((now) => removeChart(now, id))}
                />
              </>
            ) : (
              <>
                <BlockTool
                  icon={editing ? "check" : "pencil"}
                  label={
                    editing
                      ? t("web.report-builder.block.done")
                      : t("web.report-builder.block.edit", { name })
                  }
                  disabled={disabled}
                  onClick={() => setWriting(editing ? null : id)}
                />
                <BlockTool
                  icon="close"
                  label={t("web.report-builder.block.remove", { name })}
                  disabled={disabled}
                  onClick={() => edit((now) => removeWords(now, id, newId))}
                />
              </>
            )}
          </StepButtons>
        </header>
        {block.kind === "chart" ? (
          <ChartBody
            id={id}
            content={content}
            preview={preview}
            timeZone={timeZone}
            disabled={disabled}
            edit={edit}
          />
        ) : editing ? (
          <TextField
            label={t(`web.report-builder.words.${block.kind}`)}
            value={block.text}
            maxLength={
              block.kind === "heading" ? MAX_REPORT_NAME : MAX_REPORT_TEXT
            }
            rows={block.kind === "text" ? 4 : undefined}
            disabled={disabled}
            onCommit={(text) => {
              if (text) edit((now) => changeWords(now, id, text, newId));
            }}
          />
        ) : block.kind === "heading" ? (
          <h3 className="rb-heading">{block.text}</h3>
        ) : (
          <p className="rb-words">{block.text}</p>
        )}
        <footer className="rb-block-foot">
          <SizeFields block={block} name={name} {...context} />
          {pages.tabs.length > 1 ? (
            <SelectField
              label={t("web.report-builder.block.page", { name })}
              hideLabel
              value={tab.id}
              disabled={disabled}
              choices={pages.tabs.map((each, place) => ({
                value: each.id,
                label: tabName(each, place),
              }))}
              onChange={(to) => {
                if (to !== tab.id)
                  move(block, (now) => sendBlockToTab(now, id, to, newId));
              }}
            />
          ) : null}
        </footer>
      </article>
    );
  };

  return (
    <div ref={root} className="rb-canvas">
      <p className="sr-only" role="status">
        {said}
      </p>
      {tab.groups.map((group, groupAt) => (
        <section
          key={group.id}
          className={`rb-block-group${dragging && over === group.id ? " is-over" : ""}`}
          aria-label={
            group.title ??
            t("web.report-builder.group.name", { place: groupAt + 1 })
          }
          onDragOver={(event) => {
            if (!dragging) return;
            event.preventDefault();
            setOver(group.id);
          }}
          onDrop={(event) => drop(event, group)}
        >
          {tab.groups.length > 1 || group.title !== null ? (
            <div className="rb-group-head">
              <TextField
                label={t("web.report-builder.group.title")}
                hideLabel
                placeholder={t("web.report-builder.group.title")}
                value={group.title ?? ""}
                maxLength={MAX_REPORT_NAME}
                disabled={disabled}
                onCommit={(title) =>
                  edit((now) =>
                    renameGroup(now, group.id, title || null, newId),
                  )
                }
              />
              {tab.groups.length > 1 ? (
                <button
                  type="button"
                  className="rb-text-btn"
                  disabled={disabled}
                  onClick={() =>
                    edit((now) => removeGroup(now, group.id, newId))
                  }
                >
                  {t("web.report-builder.group.remove")}
                </button>
              ) : null}
            </div>
          ) : null}
          {group.blocks.length === 0 ? (
            <p className="rb-note">{t("web.report-builder.group.empty")}</p>
          ) : (
            <div className="rb-grid">
              {group.blocks.map((block, at) =>
                blockView(block, at, group, groupAt),
              )}
            </div>
          )}
        </section>
      ))}
      <button
        type="button"
        className="rb-text-btn"
        disabled={disabled}
        onClick={() => edit((now) => addGroup(now, tab.id, newId))}
      >
        {t("web.report-builder.group.add")}
      </button>
    </div>
  );
}
