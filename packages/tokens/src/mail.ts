// What Hum's emails look like. They keep their own small set of values, apart
// from the web's and the phone's, so a change to those never changes an email.

export const mailColors = {
  light: {
    "bg-ground": "#F4F6FA",
    "bg-sheet": "#FFFFFF",
    "bg-tray": "#F4F6FA",
    "text-primary": "#192239",
    "text-secondary": "#606D83",
    "text-muted": "#606D83",
    "border-hairline": "#E3E7ED",
    "btn-primary-bg": "#304FD3",
    "btn-primary-fg": "#FFFFFF",
    "signal-focus": "#304FD3",
    "signal-focus-bg": "#E9EEFF",
    "signal-clear-text": "#03734A",
    "signal-clear-bg": "#E6F9EE",
  },
  dark: {
    "bg-ground": "#10151F",
    "bg-sheet": "#161D2A",
    "bg-tray": "#10151F",
    "text-primary": "#EFF4FF",
    "text-secondary": "#ADBBD2",
    "text-muted": "#ADBBD2",
    "border-hairline": "#2D3749",
    "btn-primary-bg": "#304FD3",
    "btn-primary-fg": "#FFFFFF",
    "signal-focus": "#9CB6FF",
    "signal-focus-bg": "#24365F",
    "signal-clear-text": "#5ED99E",
    "signal-clear-bg": "#0D2B1C",
  },
} as const;

export type MailColorName = keyof typeof mailColors.light;

export const mailFonts = {
  display:
    "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  sans: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

/** px */
export const mailRadius = { md: 8, action: 12, sheet: 14, pill: 9999 } as const;
