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

import { placeCard, type Placement } from "../core/placement.js";
import { routeFor } from "../core/routes.js";
import { rowOf } from "../core/tour.js";
import {
  useT,
  useWalkthroughContext,
  useWalkthroughState,
} from "./context.js";
import { useAnchor, usePhone } from "./hooks.js";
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
      if (target instanceof Element && !target.closest(".wt-root")) {
        setTimeout(() => wt.click(target), 0);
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
      const dialog = document.querySelector('[role="dialog"]:not(.wt-card)');
      if (!dialog) wt.askSkip(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wt, state.run, state.card]);

  // Bring the control into view when a step begins.
  const el = found.el;
  useEffect(() => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    }
  }, [el, stepKey]);

  if (!state.run || hidden) return null;
  const tour = wt.tour(state.run.tour);
  if (!tour) return null;
  const viewport =
    typeof window === "undefined"
      ? { width: 1024, height: 768 }
      : { width: window.innerWidth, height: window.innerHeight };

  const place = (target: typeof found.rect) =>
    placeCard({
      target,
      card: { width: Math.min(size.width, viewport.width - 32), height: size.height },
      viewport,
      phone,
      style: options.cardStyle,
      dock: options.dock,
      dir: root.dir,
    });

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
      <Frame placement={placement} titleId={titleId} focus onMeasure={setSize} onEscape={() => wt.close()}>
        <C.DoneCard
          tour={tour}
          title={wt.text(tour.title)}
          body={wt.text(tour.done)}
          placement={placement}
          helpful={state.helpful}
          onRate={(h) => wt.rate(h)}
          onTellMore={wt.feedback.report ? () => wt.report({ step: null }) : null}
          learnMore={options.helpHref?.(tour) ?? null}
          next={next ? { title: wt.text(next.title), start: () => wt.start(next.id) } : null}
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
        <Frame placement={placement} titleId={titleId} focus onMeasure={setSize} onEscape={() => wt.askSkip(false)}>
          <C.SkipConfirm
            tour={tour}
            title={wt.text(tour.title)}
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
          ? routeFor(route, state.run.params)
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
      content = (
        <Frame
          placement={placement}
          titleId={titleId}
          focus={manual}
          onMeasure={setSize}
          onEscape={() => wt.askSkip(true)}
          onForward={manual ? () => wt.next() : undefined}
          onBackward={canBack ? () => wt.back() : undefined}
        >
          <C.Progress index={cur.index} total={tour.steps.length} t={t} />
          <C.StepCard
            tour={tour}
            step={cur.step}
            index={cur.index}
            total={tour.steps.length}
            title={wt.text(cur.step.title, values)}
            body={
              options.richText && cur.step.body !== undefined
                ? options.richText(cur.step.body, values)
                : wt.text(cur.step.body, values)
            }
            status={status}
            waiting={def?.waiting ? t(def.waiting) : null}
            slow={state.timedOut}
            manual={manual}
            canBack={canBack}
            restarted={state.restarted}
            placement={placement}
            onGo={goTo ? () => wt.router.navigate(goTo) : null}
            onNext={() => wt.next()}
            onBack={() => wt.back()}
            onSkip={() => wt.askSkip(true)}
            onSkipStep={() => wt.skipStep()}
            onReport={wt.feedback.report ? () => wt.report({}) : null}
            t={t}
            titleId={titleId}
          />
        </Frame>
      );
    }
  }

  const container = wt.overlay.container?.() ?? (typeof document === "undefined" ? null : document.body);
  // A control inside a modal: draw inside it, so its focus trap and its
  // outside-click rule keep the card.
  const dialog = found.el ? (wt.overlay.dialogOf?.(found.el) ?? found.el.closest<HTMLElement>('[role="dialog"]:not(.wt-card)')) : null;
  const target = dialog ?? container;
  if (!target) return null;
  const pulse = cur ? wt.registry.kind(cur.step.kind)?.advance === "auto" : false;
  return createPortal(
    <div
      {...root}
      data-wt-layer=""
      style={{ ...root.style, ...(wt.overlay.zIndex ? { "--wt-z": String(wt.overlay.zIndex) } : {}) }}
    >
      <C.Spotlight rect={lit} pulse={pulse && state.card === "step"} />
      <div className="wt-live" aria-live="polite">
        {cur && state.card === "step" ? wt.text(cur.step.title, options.stepValues?.(cur)) : ""}
      </div>
      {content}
    </div>,
    target,
  );
}
