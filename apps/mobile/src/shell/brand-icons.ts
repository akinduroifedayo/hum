// Icons drawn from their files in brand/icons (#175), shaped like the
// glyphs in icons.tsx. test/brand-icons.test.ts fails when one differs from
// its file.
export const brandGlyphs = {
  "break-in": {
    strokeWidth: 1.75,
    shapes: [
      { d: "M10 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5" },
      { d: "M4 4l9 9" },
      { d: "M13 7v6H7" },
    ],
  },
  site: {
    strokeWidth: 1.75,
    shapes: [
      { d: "M3 20.5V11l5 3v-3l5 3V4h5.5v16.5Z" },
      { d: "M2.5 20.5h19M7 17.5h2M11.5 17.5h2" },
    ],
  },
  crew: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [9, 8, 3] },
      { d: "M3.5 20a5.5 5.5 0 0 1 11 0" },
      { circle: [17, 9, 2.5] },
      { d: "M16 14.6a4.6 4.6 0 0 1 4.5 4.6" },
    ],
  },
  "planner-week": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [3, 5, 18, 16, 2] },
      { d: "M3 9.5h18M8 3v4M16 3v4M9 9.5V21M15 9.5V21" },
    ],
  },
  "work-order": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [5, 4, 14, 17, 2] },
      { d: "M9 2.75h6v2.5H9z" },
      { d: "M8.5 10.5h7M8.5 14h7M8.5 17.5h4" },
    ],
  },
  // A notification's on-the-spot Breakdown or Safety lane (#409).
  downtime: {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M10 9v6M14 9v6" }],
  },
  // A static spinner: Draft week's preparing row never loops it.
  sync: {
    strokeWidth: 1.75,
    shapes: [
      { d: "M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1" },
      { d: "M17.8 3.5v3.6h-3.6M6.2 20.5v-3.6h3.6" },
    ],
  },
  // The tab bar's icons (#678); Ink's board 02 "After · 1.75".
  today: {
    strokeWidth: 1.75,
    shapes: [
      { rect: [3, 5, 18, 16, 2] },
      { d: "M3 9.5h18M8 3v4M16 3v4" },
      { rect: [7, 12.75, 4.5, 4.5, 1] },
    ],
  },
  asset: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [8, 11.5, 5.5] },
      { circle: [8, 11.5, 1.6] },
      {
        d: "M13.5 7.5h6.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-6.5M16.5 7.5v9",
      },
      { d: "M2.5 20.5h19M5 17v3.5M19 17v3.5" },
    ],
  },
  part: {
    strokeWidth: 1.75,
    shapes: [
      { d: "M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9Z" },
      { circle: [12, 12, 3] },
    ],
  },
  inbox: {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M3.5 13.5 5.9 5.6A1.5 1.5 0 0 1 7.3 4.5h9.4a1.5 1.5 0 0 1 1.4 1.1l2.4 7.9",
      },
      {
        d: "M3.5 13.5v5a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5h-5a3.5 3.5 0 0 1-7 0Z",
      },
    ],
  },
  "scan-qr": {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3",
      },
      {
        d: "M9 9h2.2v2.2H9zM12.8 9H15v2.2h-2.2zM9 12.8h2.2V15H9zM12.8 12.8H15V15h-2.2z",
      },
    ],
  },
  reports: {
    strokeWidth: 1.75,
    shapes: [{ d: "M3.5 20.5h17M7 17v-5M12 17V6.5M17 17v-7.5" }],
  },
  more: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [5, 12, 0.9] },
      { circle: [12, 12, 0.9] },
      { circle: [19, 12, 0.9] },
    ],
  },
  request: {
    strokeWidth: 1.75,
    shapes: [{ d: "M5.5 21V3.5" }, { d: "M5.5 4h12l-2.5 4.5 2.5 4.5h-12" }],
  },
  early: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [12, 12, 8.5] },
      { d: "M16 12H8.5M11.5 8.75 8.25 12l3.25 3.25" },
    ],
  },
  late: {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M12 7.5V12l3 2" }],
  },
  "no-forecast": {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M8 12h8" }],
  },
  "pm-schedule": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [3, 5, 18, 16, 2] },
      { d: "M3 9.5h18M8 3v4M16 3v4" },
      { d: "M15.2 15.6a3.2 3.2 0 1 1-.9-2.6" },
      { d: "M14.6 11.6v1.8h1.8" },
    ],
  },
} as const;
