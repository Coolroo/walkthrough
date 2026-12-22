"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { defaultOverlay } from "../core/adapters.js";
import { placeCard, type Placement } from "../core/placement.js";
import { routeFor } from "../core/routes.js";
import { rowOf } from "../core/tour.js";
import {
  useT,
  useWalkthroughContext,
  useWalkthroughState,
} from "./context.js";
import { useAnchor, usePhone } from "./hooks.js";
import { plainText, renderRich } from "./rich.js";
import type { StepStatus } from "./types.js";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Whether the host's overlay says to hide now (a report is open, say). */
function useOverlayHidden(): boolean {
  const { wt } = useWalkthroughContext();
  const ov = wt.overlay;
  return useSyncExternalStore(
    (l) => ov.subscribe?.(l) ?? (() => {}),
    () => ov.hidden?.() ?? false,
    () => false,
  );
}

/** The card's frame: placed, labelled, with its arrow. */
function Frame(props: {
  placement: Placement;
  titleId: string;
  focus: boolean;
  onMeasure: (size: { width: number; height: number }) => void;
  onEscape: () => void;
  /**
   * The card is inside a dialog of the page: Esc is the dialog's, which
   * closes first (the design's rule), so the card leaves it alone.
   */
  inDialog?: boolean;
  /** Arrow keys: the next and the previous step, mirrored right to left. */
  onForward?: () => void;
  onBackward?: () => void;
  children: ReactNode;
}) {
  const { components, root } = useWalkthroughContext();
  const ref = useRef<HTMLDivElement>(null);
  const { onMeasure } = props;
  useIso(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      onMeasure({ width: el.offsetWidth, height: el.offsetHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onMeasure]);
  useEffect(() => {
    if (props.focus) ref.current?.focus({ preventScroll: true });
  }, [props.focus, props.titleId]);
  const { placement } = props;
  return (
    <div
      ref={ref}
      className={placement.docked ? "wt-card wt-docked" : "wt-card"}
      role="dialog"
      aria-modal="false"
      aria-labelledby={props.titleId}
      tabIndex={-1}
      data-side={placement.side ?? undefined}
      style={{ top: placement.top, left: placement.left, width: placement.width }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (props.inDialog) return;
          e.stopPropagation();
          props.onEscape();
          return;
        }
        if (e.target !== e.currentTarget) return;
        const rtl = root.dir === "rtl";
        if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) props.onForward?.();
        if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) props.onBackward?.();
      }}
    >
      <components.Arrow placement={placement} />
      {props.children}
    </div>
  );
}

/** The layer's origin on screen: not 0,0 inside a dialog that is a containing block. */
type Origin = { top: number; left: number };

/**
 * Where the layer draws: inside the modal the control is in, so its focus
 * trap and outside-click rule keep the card; with no control to stand
 * beside (none named, or one missing), inside the modal open now, so its
 * buttons can still be pressed; else the overlay's container.
 */
function layerTarget(
  overlay: ReturnType<typeof useWalkthroughContext>["wt"]["overlay"],
  el: HTMLElement | null,
  pointsAtNothing: boolean,
): { target: HTMLElement | null; dialog: HTMLElement | null } {
  const dialogOf = overlay.dialogOf ?? defaultOverlay.dialogOf;
  const openDialog = overlay.openDialog ?? defaultOverlay.openDialog;
  const dialog = el ? dialogOf(el) : pointsAtNothing ? openDialog() : null;
  const container =
    overlay.container?.() ?? (typeof document === "undefined" ? null : document.body);
  return { target: dialog ?? container, dialog };
}

/**
 * Draws the tour on screen: the dimmed page with the control lit, the step
 * card beside it (docked on a phone), the skip question and the done card.
 * Mount it once, high in the app.
 */
export function TourHost() {
  const { wt, components: C, options, root } = useWalkthroughContext();
  const state = useWalkthroughState();
  const t = useT();
  const hidden = useOverlayHidden();
  const phone = usePhone(options.phoneBreakpoint);
  const titleId = useId();
  const [size, setSize] = useState({ width: 320, height: 180 });
  const [origin, setOrigin] = useState<Origin>({ top: 0, left: 0 });
  const probe = useRef<HTMLSpanElement>(null);
  const cur = state.run ? wt.current() : null;
  const stepKey = cur ? `${cur.tour.id}:${cur.index}` : "";
  const found = useAnchor(
    state.card === "step" ? cur?.step.anchor : undefined,
    cur?.step.key,
    { stepKey, reveal: cur?.step.kind === "show" },
  );

  // Check the step against the page: on a timer, and when the path or the
  // context changes.
  useEffect(() => {
    if (!state.run) return;
    const tick = () => wt.evaluate();
    const timer = setInterval(tick, options.pollEvery);
    const off = wt.router.subscribe(tick);
    return () => {
      clearInterval(timer);
      off();
    };
  }, [wt, state.run, options.pollEvery]);
  useEffect(() => {
    if (state.run) wt.evaluate();
  }, [wt, state.run, state.context]);

  // A click on the page may end a click step, after the page has had it.
  useEffect(() => {
    if (!state.run) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target;
      // Decided now, while the control is on the page: a dialog may
      // replace it as soon as it is pressed.
      if (target instanceof Element && !target.closest(".wt-root")) {
        wt.clickThen(target);
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [wt, state.run]);

  // Esc asks to leave, unless a dialog of the page is open: it closes first.
  useEffect(() => {
    if (!state.run || state.card !== "step") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const openDialog = wt.overlay.openDialog ?? defaultOverlay.openDialog;
      const dialog =
        openDialog() ?? document.querySelector('[role="dialog"]:not(.wt-card)');
      if (!dialog) wt.askSkip(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wt, state.run, state.card]);

  // Bring the control into view when a step begins. On a phone the card
  // docks at the bottom: the control goes above it, not under it.
  const el = found.el;
  const cardHeight = size.height;
  useEffect(() => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const docked = phone || options.cardStyle === "docked";
    const floor = docked ? window.innerHeight - cardHeight - 28 : window.innerHeight;
    if (r.top < 0 || r.bottom > floor) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const room = floor > r.height + 80;
      el.scrollIntoView({
        block: docked && room && r.height < floor / 2 ? "center" : "start",
        behavior: reduce ? "auto" : "smooth",
      });
    }
  }, [el, stepKey, phone, options.cardStyle, cardHeight]);

  const run = state.run;
  const tour = run ? wt.tour(run.tour) : undefined;
  const pointsAtNothing =
    state.card !== "step" || !cur?.step.anchor || (found.missing && !found.el);
  const { target: layer, dialog } = layerTarget(wt.overlay, found.el, pointsAtNothing);

  // Inside a dialog that is a containing block (a transform, a filter),
  // `position: fixed` is relative to it: a probe at 0,0 says where that is.
  useIso(() => {
    const r = probe.current?.getBoundingClientRect();
    const next = r ? { top: r.top, left: r.left } : { top: 0, left: 0 };
    setOrigin((o) => (o.top === next.top && o.left === next.left ? o : next));
  });

  if (!run || hidden || !tour || !layer) return null;
  const viewport =
    typeof window === "undefined"
      ? { width: 1024, height: 768 }
      : { width: window.innerWidth, height: window.innerHeight };
  const isSheet = wt.overlay.isSheet ?? defaultOverlay.isSheet;
  const sheet = phone && dialog !== null && isSheet(dialog);
  const inDialog = dialog !== null;

  const place = (target: typeof found.rect): Placement => {
    const p = placeCard({
      target,
      card: { width: Math.min(size.width, viewport.width - 32), height: size.height },
      viewport,
      phone,
      sheet,
      style: options.cardStyle,
      dock: options.dock,
      dir: root.dir,
    });
    return { ...p, top: p.top - origin.top, left: p.left - origin.left };
  };

  let content: ReactNode;
  let lit = found.rect;
  if (state.card === "done") {
    lit = null;
    const next = wt
      .tours()
      .find(
        (x) =>
          x.id !== tour.id &&
          rowOf(x, state.progress?.tours ?? []) === null &&
          wt.canStart(x).ok,
      );
    const placement = place(null);
    content = (
      <Frame placement={placement} titleId={titleId} focus onMeasure={setSize} onEscape={() => wt.close()} inDialog={inDialog}>
        <C.DoneCard
          tour={tour}
          title={wt.text(tour.title, undefined, tour)}
          body={wt.text(tour.done, undefined, tour)}
          placement={placement}
          helpful={state.helpful}
          onRate={(h) => wt.rate(h)}
          onTellMore={wt.feedback.report ? () => wt.report({ step: null }) : null}
          learnMore={options.helpHref?.(tour) ?? null}
          next={next ? { title: wt.text(next.title, undefined, next), start: () => wt.start(next.id) } : null}
          onClose={() => wt.close()}
          t={t}
          titleId={titleId}
        />
      </Frame>
    );
  } else if (cur) {
    const def = wt.registry.kind(cur.step.kind);
    const manual = def?.advance !== "auto";
    const placement = place(found.rect);
    if (state.card === "skip") {
      content = (
        <Frame placement={placement} titleId={titleId} focus onMeasure={setSize} onEscape={() => wt.askSkip(false)} inDialog={inDialog}>
          <C.SkipConfirm
            tour={tour}
            title={wt.text(tour.title, undefined, tour)}
            placement={placement}
            onStay={() => wt.askSkip(false)}
            onLeave={() => wt.skip()}
            t={t}
            titleId={titleId}
          />
        </Frame>
      );
    } else {
      const values = options.stepValues?.(cur) ?? {};
      const route = (cur.step as { route?: unknown }).route;
      const goTo =
        cur.step.kind === "go" && typeof route === "string"
          ? routeFor(route, run.params)
          : null;
      const status: StepStatus = found.el
        ? found.held
          ? "held"
          : "ready"
        : !cur.step.anchor
          ? "ready"
          : found.missing
            ? "missing"
            : "looking";
      const canBack = wt.canGoBack();
      // The way out takes the focus: a person who waited is not left
      // looking for it.
      const stuck = status === "missing" || state.timedOut;
      content = (
        <Frame
          placement={placement}
          titleId={titleId}
          focus={manual || stuck}
          onMeasure={setSize}
          onEscape={() => wt.askSkip(true)}
          onForward={manual ? () => wt.next() : undefined}
          onBackward={canBack ? () => wt.back() : undefined}
          inDialog={inDialog}
        >
          <C.Progress index={cur.index} total={tour.steps.length} t={t} />
          <C.StepCard
            tour={tour}
            step={cur.step}
            index={cur.index}
            total={tour.steps.length}
            title={plainText(wt.text(cur.step.title, values, tour))}
            body={
              options.richText && cur.step.body !== undefined
                ? options.richText(cur.step.body, values, tour)
                : renderRich(wt.text(cur.step.body, values, tour))
            }
            status={status}
            waiting={def?.waiting ? t(def.waiting) : null}
            slow={state.timedOut}
            slowText={
              cur.step.slow !== undefined ? wt.text(cur.step.slow, values, tour) : t("wt.slow")
            }
            manual={manual}
            canBack={canBack}
            restarted={state.restarted}
            placement={placement}
            onGo={goTo ? () => wt.router.navigate(goTo) : null}
            onNext={() => wt.next()}
            onBack={() => wt.back()}
            onSkip={() => wt.askSkip(true)}
            onSkipStep={() => wt.skipStep()}
            onStop={() => wt.stop()}
            onReport={wt.feedback.report ? () => wt.report({}) : null}
            t={t}
            titleId={titleId}
          />
        </Frame>
      );
    }
  }

  const pulse = cur ? wt.registry.kind(cur.step.kind)?.advance === "auto" : false;
  const spot = lit
    ? { ...lit, top: lit.top - origin.top, left: lit.left - origin.left }
    : null;
  return createPortal(
    <div
      {...root}
      data-wt-layer=""
      data-wt-in-dialog={inDialog ? "" : undefined}
      // The card and the spotlight slide to a new step's control, never
      // after a scroll: a slide there trails the control.
      data-wt-glide={found.scrolled ? undefined : ""}
      style={{ ...root.style, ...(wt.overlay.zIndex ? { "--wt-z": String(wt.overlay.zIndex) } : {}) }}
    >
      <span
        ref={probe}
        aria-hidden
        style={{ position: "fixed", top: 0, left: 0, width: 0, height: 0 }}
      />
      <C.Spotlight rect={spot} pulse={pulse && state.card === "step"} />
      <div className="wt-live" aria-live="polite">
        {cur && state.card === "step"
          ? plainText(wt.text(cur.step.title, options.stepValues?.(cur), cur.tour))
          : ""}
      </div>
      {content}
    </div>,
    layer,
  );
}
