/**
 * Theming: every colour, size and timing the default UI uses is a CSS
 * custom property, `--wt-<token>`. Set them in your own CSS, or pass a
 * `theme` to the provider (any CSS value, such as `var(--brand)`), or
 * turn the default styles off with `unstyled` and style the `wt-*`
 * classes yourself.
 */

/** Every token, with what it sets. */
export const TOKENS = {
  bg: "Card and panel background",
  fg: "Text",
  muted: "Secondary text",
  border: "Borders and dividers",
  accent: "Primary buttons, progress, the launcher's dot",
  "accent-fg": "Text on the accent",
  success: "The done tick",
  radius: "Corner radius of cards and buttons",
  shadow: "Card shadow",
  "spotlight-color": "The dimmed page around the control",
  "spotlight-opacity": "How dim the page is, 0 to 1",
  ring: "The ring around the control",
  "ring-width": "The ring's width",
  "card-width": "The step card's width",
  "panel-width": "The panel's width beside the page",
  z: "The layer's z-index",
  font: "Font family",
  motion: "Transition time; 0s under reduced motion",
} as const;

export type Token = keyof typeof TOKENS;
export type Theme = Partial<Record<Token, string>>;

/** The CSS custom properties `theme` sets, for a `style` attribute. */
export function themeStyle(theme: Theme | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(theme ?? {})) {
    if (v !== undefined && k in TOKENS) out[`--wt-${k}`] = v;
  }
  return out;
}
