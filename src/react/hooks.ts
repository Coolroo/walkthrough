"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { Current } from "../core/machine.js";
import {
  doneCount,
  forPage,
  rowOf,
  rowState,
  searchTours,
  type RowState,
} from "../core/tour.js";
import type { Tour } from "../core/types.js";
import {
  usePath,
  useWalkthrough,
  useWalkthroughContext,
  useWalkthroughState,
} from "./context.js";
import { plainText } from "./rich.js";

/**
 * The step on screen, with its words: for a custom UI. `null` when no tour
 * runs or the done card shows.
 */
export function useStep(): (Current & {
  title: string;
  body: string;
  total: number;
  manual: boolean;
}) | null {
  const { wt, options } = useWalkthroughContext();
  const state = useWalkthroughState();
  if (!state.run || state.card === "done") return null;
  const cur = wt.current();
  if (!cur) return null;
  const values = options.stepValues?.(cur) ?? {};
  return {
    ...cur,
    title: plainText(wt.text(cur.step.title, values, cur.tour)),
    body: wt.text(cur.step.body, values, cur.tour),
    total: cur.tour.steps.length,
    manual: wt.registry.kind(cur.step.kind)?.advance !== "auto",
  };
}

/**
 * One tour and where the person is in it, with its moves. `canMark` is the
 * option `markDone`: whether a UI offers "Mark as completed" (on a tour
 * that is not done) and "Mark as not completed" (on a done one).
 */
export function useTour(id: string): {
  tour: Tour | undefined;
  state: RowState;
  start: () => boolean;
  resume: () => boolean;
  restart: () => boolean;
  canMark: boolean;
  markDone: () => boolean;
  unmark: () => boolean;
} {
  const { wt, options } = useWalkthroughContext();
  const s = useWalkthroughState();
  const tour = wt.tour(id);
  const rows = s.progress?.tours ?? [];
  return {
    tour,
    state: tour ? rowState(tour, rows) : { at: "new" },
    start: () => wt.start(id),
    resume: () => wt.resume(id),
    restart: () => wt.restart(id),
    canMark: options.markDone,
    markDone: () => wt.markDone(id),
    unmark: () => wt.unmark(id),
  };
}

/** The tours this person may see, searched, with "for this page" and counts. */
export function useTutorials(query = ""): {
  tours: Tour[];
  matches: Tour[];
  forThisPage: Tour[];
  done: { done: number; total: number };
  rows: ReturnType<typeof rowOf>[];
  anyNew: boolean;
} {
  const wt = useWalkthrough();
  const s = useWalkthroughState();
  const path = usePath();
  const tours = wt.tours();
  const rows = s.progress?.tours ?? [];
  const matches = searchTours(
    tours,
    query,
    (t) => plainText([wt.text(t.title, undefined, t), wt.text(t.summary, undefined, t)].join(" ")),
    wt.messages.locale?.() ?? "en",
  );
  return {
    tours,
    matches,
    forThisPage: forPage(matches, path, wt.patterns),
    done: doneCount(tours, rows),
    rows: tours.map((t) => rowOf(t, rows)),
    anyNew: s.progress !== null && tours.some((t) => rowOf(t, rows) === null),
  };
}

/** Whether the screen is narrower than `breakpoint` px. */
export function usePhone(breakpoint: number): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [breakpoint]);
  return phone;
}

export type AnchorFound = {
  el: HTMLElement | null;
  rect: { top: number; left: number; width: number; height: number } | null;
  /** The element lit is the anchor's holder (a closed menu's trigger). */
  held: boolean;
  /** Looked for longer than `missingAfter` and not found. */
  missing: boolean;
  /**
   * The last move came from a scroll or a resize: draw it at once, not
   * with a slide, or the card trails the control. `false` again when the
   * step changes.
   */
  scrolled: boolean;
};

const sameRect = (a: AnchorFound["rect"], b: AnchorFound["rect"]) =>
  a === b ||
  (!!a && !!b && a.top === b.top && a.left === b.left &&
    a.width === b.width && a.height === b.height);

/**
 * The open step's control on the page, followed as it moves: found again
 * every `pollEvery` ms, through the host's anchor resolver, and in the
 * frame of each scroll or resize. When it is in a closed menu, the menu's
 * trigger stands in (and a show step asks the host to open it).
 */
export function useAnchor(
  anchor: string | undefined,
  key: string | undefined,
  opts: { stepKey: string; reveal: boolean },
): AnchorFound {
  const { wt, options } = useWalkthroughContext();
  const [found, setFound] = useState<AnchorFound>({
    el: null,
    rect: null,
    held: false,
    missing: false,
    scrolled: false,
  });
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (!anchor) {
      setFound({ el: null, rect: null, held: false, missing: false, scrolled: false });
      return;
    }
    const began = Date.now();
    let counted = false;
    // "start" is a new step, "poll" the timer, "scroll" a scroll or a resize.
    const look = (why: "start" | "poll" | "scroll") => {
      let el = wt.anchors.find(anchor, key);
      let held = false;
      if (!el) {
        const holder = wt.anchors.holder?.(anchor, key) ?? null;
        if (holder && opts.reveal && wt.anchors.reveal &&
            revealed.current !== opts.stepKey) {
          revealed.current = opts.stepKey;
          void wt.anchors.reveal(anchor, key);
        }
        el = holder;
        held = holder !== null;
      }
      const r = el?.getBoundingClientRect();
      const rect = r
        ? { top: r.top, left: r.left, width: r.width, height: r.height }
        : null;
      const missing = !el && Date.now() - began > options.missingAfter;
      if (missing && !counted) {
        counted = true;
        wt.anchorMissing();
      }
      setFound((f) => {
        const scrolled = why === "scroll" || (why === "poll" && f.scrolled);
        return f.el === el && sameRect(f.rect, rect) && f.held === held &&
          f.missing === missing && f.scrolled === scrolled
          ? f
          : { el, rect, held, missing, scrolled };
      });
    };
    look("start");
    const timer = setInterval(() => look("poll"), Math.min(options.pollEvery, 150));
    // One look per frame, drawn in that frame before the paint: an update
    // left to React would land a frame later, behind the control.
    let frame = 0;
    const follow = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        flushSync(() => look("scroll"));
      });
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [wt, anchor, key, opts.stepKey, opts.reveal, options.missingAfter, options.pollEvery]);
  return found;
}
