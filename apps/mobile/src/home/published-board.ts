import {
  type BacklogChangeAnswer,
  createMonitorSlot,
  type HomeDefault,
  type HomeDefaultWidget,
  type HomePinSize,
  MONITOR_REFRESH_MS,
  type MonitorLoss,
  type MonitorPin,
  type MonitorRead,
  type MonitorSlot,
  type PmComplianceAnswer,
  type PmComplianceViewSettings,
} from "@hum/session";
import { type WidgetFace, widgetFace } from "./figures.ts";

export interface PublishedBoardReads {
  layout(id: string): Promise<MonitorRead<HomeDefault>>;
  compliance(
    view: PmComplianceViewSettings,
  ): Promise<MonitorRead<PmComplianceAnswer>>;
}

export interface PublishedBoardState {
  layout: MonitorSlot<HomeDefault>;
  /** By `complianceKey`. */
  compliance: ReadonlyMap<string, MonitorSlot<PmComplianceAnswer>>;
}

type ComplianceSlot = ReturnType<typeof createMonitorSlot<PmComplianceAnswer>>;

const complianceKey = ({ range, filters }: PmComplianceViewSettings) =>
  JSON.stringify([range, filters]);

/** One published layout with this reader's own figures. Each read checks their access again. */
export function createPublishedBoard({
  id,
  reads,
  onLost,
}: {
  id: string;
  reads: PublishedBoardReads;
  /** `access`: the layout was withdrawn, or is no longer for this person. */
  onLost: (loss: MonitorLoss) => void;
}) {
  const listeners = new Set<() => void>();
  const compliance = new Map<string, ComplianceSlot>();
  let closed = false;
  const live = () => !closed;
  const layout = createMonitorSlot<HomeDefault>({
    read: () => reads.layout(id),
    live,
    changed,
    lost(loss) {
      dropCompliance();
      onLost(loss);
    },
    took: keepCompliance,
  });
  let standing = standings();
  let state = snapshot();

  function standings(): string {
    return [layout, ...compliance.values()]
      .map((slot) => slot.standing())
      .join();
  }

  function snapshot(): PublishedBoardState {
    return {
      layout: layout.current(),
      compliance: new Map(
        [...compliance].map(([key, slot]) => [key, slot.current()]),
      ),
    };
  }

  function show() {
    standing = standings();
    state = snapshot();
  }

  function changed() {
    if (closed) return;
    show();
    for (const listener of listeners) listener();
  }

  function dropCompliance() {
    for (const slot of compliance.values()) slot.clear();
    compliance.clear();
  }

  function keepCompliance({ widgets }: HomeDefault) {
    const views = new Map(
      widgets.flatMap((widget) =>
        widget.kind === "pm_compliance"
          ? [[complianceKey(widget.settings), widget.settings] as const]
          : [],
      ),
    );
    for (const [key, slot] of compliance)
      if (!views.has(key)) {
        slot.clear();
        compliance.delete(key);
      }
    for (const [key, view] of views) {
      if (compliance.has(key)) continue;
      const slot = createMonitorSlot<PmComplianceAnswer>({
        read: () => reads.compliance(view),
        live,
        changed,
        lost: onLost,
      });
      compliance.set(key, slot);
      void slot.refresh();
    }
  }

  async function refresh(): Promise<void> {
    await Promise.all(
      [layout, ...compliance.values()].map((slot) => slot.refresh()),
    );
  }

  const timer = setInterval(() => void refresh(), MONITOR_REFRESH_MS);
  void refresh();

  return {
    id,
    /** The same object until what it shows changes. Ages are checked on each call. */
    state(): PublishedBoardState {
      if (!closed && standings() !== standing) show();
      return state;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    close(): void {
      closed = true;
      clearInterval(timer);
      layout.clear();
      dropCompliance();
      show();
      listeners.clear();
    },
  };
}

export type PublishedBoard = ReturnType<typeof createPublishedBoard>;

const UNREAD: MonitorSlot<never> = {
  value: null,
  failure: null,
  refreshing: true,
  stale: false,
  expired: false,
};

const over = <T>(
  slot: MonitorSlot<T>,
  show: (data: T) => MonitorPin,
): MonitorSlot<MonitorPin> => ({
  ...slot,
  value: slot.value && { ...slot.value, data: show(slot.value.data) },
});

function widgetSlot(
  id: string,
  widget: HomeDefaultWidget,
  compliance: PublishedBoardState["compliance"],
  backlog: MonitorSlot<BacklogChangeAnswer>,
): MonitorSlot<MonitorPin> {
  const placed = {
    id,
    view_id: id,
    link: "copy",
    state: "available",
    name: widget.name,
  } as const;
  switch (widget.kind) {
    case "backlog": {
      const { kind, settings } = widget;
      return over(backlog, ({ after }) => ({
        pin: { ...placed, kind, settings },
        home: {},
        backlog: after,
        compliance: null,
      }));
    }
    case "pm_compliance": {
      const { kind, settings } = widget;
      return over(
        compliance.get(complianceKey(settings)) ?? UNREAD,
        (answer) => ({
          pin: { ...placed, kind, settings },
          home: {},
          backlog: null,
          compliance: answer,
        }),
      );
    }
  }
}

/** The layout's widgets as Home draws pinned ones, in the published order. */
export function publishedFaces(
  { layout, compliance }: PublishedBoardState,
  backlog: MonitorSlot<BacklogChangeAnswer>,
): { face: WidgetFace; size: HomePinSize }[] {
  return (layout.value?.data.widgets ?? []).map((widget, place) => {
    const id = String(place);
    const face = widgetFace(
      id,
      widgetSlot(id, widget, compliance, backlog),
      widget.name,
    );
    return {
      face: layout.stale ? { ...face, opens: null } : face,
      size: widget.size,
    };
  });
}
