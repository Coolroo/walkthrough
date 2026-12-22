/**
 * Where the step card goes: beside the control with an arrow (style A), or
 * docked at an edge (style B, and always on a phone). Pure, so a test can
 * walk every case.
 */

export type Box = { top: number; left: number; width: number; height: number };
export type Side = "top" | "bottom" | "left" | "right";
export type CardStyle = "beside" | "docked";
export type Dock = "bottom" | "bottom-right" | "bottom-left" | "top";

export type Placement = {
  top: number;
  left: number;
  /** The card's width: a docked card on a phone spans the screen. */
  width: number;
  /** Which side of the control the card is on; `null` when docked. */
  side: Side | null;
  /** The arrow's offset along the card's edge facing the control. */
  arrow: number | null;
  docked: boolean;
};

export type PlaceInput = {
  target: Box | null;
  card: { width: number; height: number };
  viewport: { width: number; height: number };
  style?: CardStyle;
  dock?: Dock;
  /** A phone: the card docks, at the bottom unless the control is there. */
  phone?: boolean;
  /**
   * The control is in a sheet that rises from the bottom (a phone's
   * dialog): a docked card goes to the top, clear of the sheet.
   */
  sheet?: boolean;
  gap?: number;
  margin?: number;
  /** Right to left: sides and docking mirror. */
  dir?: "ltr" | "rtl";
};

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Math.max(lo, v)));

/** The card's place for one control. */
export function placeCard(input: PlaceInput): Placement {
  const { target, card, viewport } = input;
  const gap = input.gap ?? 12;
  const m = input.margin ?? 16;
  const docked = input.phone || input.style === "docked" || !target;

  if (docked) {
    if (!target && !input.phone && input.style !== "docked") {
      // No control: the middle of the screen.
      return {
        top: clamp((viewport.height - card.height) / 2, m, viewport.height),
        left: clamp((viewport.width - card.width) / 2, m, viewport.width),
        width: card.width,
        side: null,
        arrow: null,
        docked: false,
      };
    }
    const width = input.phone ? viewport.width - 2 * m : card.width;
    let dock: Dock = input.phone ? "bottom" : (input.dock ?? "bottom-right");
    if (input.dir === "rtl") {
      dock = dock === "bottom-right" ? "bottom-left" : dock === "bottom-left" ? "bottom-right" : dock;
    }
    // Clear of a sheet that rises from the bottom.
    if (target && input.sheet) dock = "top";
    // On a phone the card must not hide the control: up when it is low.
    if (target && dock !== "top") {
      const cardTop = viewport.height - m - card.height;
      if (target.top + target.height > cardTop - gap) dock = "top";
    }
    const top = dock === "top" ? m : viewport.height - m - card.height;
    const left =
      dock === "bottom-left" || input.phone
        ? m
        : dock === "bottom" || dock === "top"
          ? (viewport.width - width) / 2
          : viewport.width - m - width;
    return { top, left, width, side: null, arrow: null, docked: true };
  }

  const t = target!;
  const cx = t.left + t.width / 2;
  const cy = t.top + t.height / 2;
  const room: Record<Side, number> = {
    bottom: viewport.height - (t.top + t.height) - gap - m,
    top: t.top - gap - m,
    right: viewport.width - (t.left + t.width) - gap - m,
    left: t.left - gap - m,
  };
  const order: Side[] =
    input.dir === "rtl"
      ? ["bottom", "top", "left", "right"]
      : ["bottom", "top", "right", "left"];
  const need = (s: Side) =>
    s === "top" || s === "bottom" ? card.height : card.width;
  const side =
    order.find((s) => room[s] >= need(s)) ??
    order.reduce((a, b) => (room[b] > room[a] ? b : a));

  let top: number;
  let left: number;
  if (side === "top" || side === "bottom") {
    left = clamp(cx - card.width / 2, m, viewport.width - m - card.width);
    top = side === "bottom" ? t.top + t.height + gap : t.top - gap - card.height;
  } else {
    top = clamp(cy - card.height / 2, m, viewport.height - m - card.height);
    left = side === "right" ? t.left + t.width + gap : t.left - gap - card.width;
  }
  const edge = 16;
  const arrow =
    side === "top" || side === "bottom"
      ? clamp(cx - left, edge, card.width - edge)
      : clamp(cy - top, edge, card.height - edge);
  return { top, left, width: card.width, side, arrow, docked: false };
}
