/**
 * The walkthrough: one controller per app, framework-free. It holds the
 * tour on screen, moves it on (start, next, back, skip, resume, restart,
 * finish, timeouts), keeps progress through the host's store, and tells
 * listeners through typed events and hooks.
 */
import {
  dataAttributeAnchors,
  everyone,
  historyRouter,
  memoryProgress,
  noAnalytics,
  noFeedback,
  sessionActiveStep,
  type ActiveStepStore,
  type Analytics,
  type AnalyticsEvent,
  type AnchorResolver,
  type Audience,
  type Feedback,
  type Overlay,
  type ProgressStore,
  type Router,
} from "./adapters.js";
import { applyChange } from "./adapters.js";
import { defaultMessages, textOf, uiText, type Messages } from "./messages.js";
import { Emitter, type EventType, type Listener } from "./events.js";
import { Registry, type ConditionFn, type Env, type StepKindDef } from "./registry.js";
import { routeParams, type ParamPatterns } from "./routes.js";
import type {
  ActiveRun,
  ProgressChange,
  ProgressSnapshot,
  Step,
  Text,
  Tour,
} from "./types.js";

/** Calls around each move; `beforeStep` may answer `false` to pass a step. */
export type Hooks = {
  beforeStep?(e: { tour: Tour; step: Step; index: number }): boolean | void;
  afterStep?(e: { tour: Tour; step: Step; index: number }): void;
  onSkip?(e: { tour: Tour; step: Step; index: number }): void;
  onFinish?(e: { tour: Tour }): void;
  onError?(e: { error: unknown; where: string }): void;
};

export type WalkthroughConfig = {
  tours: readonly Tour[];
  anchors?: AnchorResolver;
  router?: Router;
  progress?: ProgressStore;
  active?: ActiveStepStore;
  messages?: Messages;
  audience?: Audience;
  analytics?: Analytics;
  feedback?: Feedback;
  overlay?: Overlay;
  /** Kinds added to (or replacing) the built-in ones. */
  kinds?: StepKindDef[];
  /** Conditions added to (or replacing) the built-in ones. */
  conditions?: Record<string, ConditionFn>;
  hooks?: Hooks;
  /**
   * The route parameters a run of `tour` starts with, or `null` when it
   * cannot start (a parameter it `needs` has no value). Default: those the
   * current path gives the tour's `page`.
   */
  params?(tour: Tour, ctx: { path: string; context: Record<string, unknown> }):
    | Record<string, string>
    | null;
  /** What a route parameter's segment looks like (`{ project: /^p-\d+$/ }`). */
  patterns?: ParamPatterns;
  /** Words for a tour that cannot start for want of a parameter. */
  needsText?: (tour: Tour, missing: string[]) => Text;
  /** Unix milliseconds; for tests. */
  now?: () => number;
};

/** What the host draws for the tour on screen. */
export type Card = "step" | "skip" | "done";

export type WalkthroughState = {
  run: ActiveRun | null;
  card: Card;
  /** The tour changed since the run was kept: it began again at step 1. */
  restarted: boolean;
  /** When the step on screen began, unix milliseconds. */
  since: number;
  /** The step passed its `timeout`. */
  timedOut: boolean;
  /** The answer given on the done card, if any. */
  helpful: boolean | null;
  panel: boolean;
  /** `null` until loaded. */
  progress: ProgressSnapshot | null;
  context: Record<string, unknown>;
};

/** The tour on screen and its step, resolved for now. */
export type Current = { tour: Tour; step: Step; index: number };

const INITIAL: WalkthroughState = {
  run: null,
  card: "step",
  restarted: false,
  since: 0,
  timedOut: false,
  helpful: null,
  panel: false,
  progress: null,
  context: {},
};

export class Walkthrough {
  readonly registry = new Registry();
  readonly anchors: AnchorResolver;
  readonly router: Router;
  private words: Messages;
  readonly audience: Audience;
  readonly analytics: Analytics;
  readonly feedback: Feedback;
  readonly overlay: Overlay;
  readonly patterns: ParamPatterns;
  private readonly store: ProgressStore;
  private readonly active: ActiveStepStore;
  private readonly bus = new Emitter();
  private readonly listeners = new Set<() => void>();
  private state: WalkthroughState = INITIAL;
  private signals = new Set<string>();
  private queue: ProgressChange[] = [];
  private flushing = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private loading: Promise<void> | null = null;

  constructor(private readonly config: WalkthroughConfig) {
    this.patterns = config.patterns ?? {};
    this.anchors = config.anchors ?? dataAttributeAnchors();
    this.router = config.router ?? historyRouter(this.patterns);
    this.store = config.progress ?? memoryProgress();
    this.active = config.active ?? sessionActiveStep();
    this.words = config.messages ?? defaultMessages();
    this.audience = config.audience ?? everyone;
    this.analytics = config.analytics ?? noAnalytics;
    this.feedback = config.feedback ?? noFeedback;
    this.overlay = config.overlay ?? {};
    for (const k of config.kinds ?? []) this.registry.registerStepKind(k);
    for (const [t, fn] of Object.entries(config.conditions ?? {})) {
      this.registry.registerCondition(t, fn);
    }
  }

  // ------------------------------------------------------------ reading

  getState = (): WalkthroughState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  on<K extends EventType>(type: K, fn: Listener<K>): () => void {
    return this.bus.on(type, fn);
  }

  private now(): number {
    return this.config.now?.() ?? Date.now();
  }

  /** The tours this person may see. */
  tours(): Tour[] {
    return this.config.tours.filter((t) => this.audience.canSee(t));
  }

  tour(id: string): Tour | undefined {
    return this.config.tours.find((t) => t.id === id);
  }

  /** The host's messages now. */
  get messages(): Messages {
    return this.words;
  }

  /**
   * New messages, such as after the person changed language: everything
   * on screen is drawn again in it.
   */
  setMessages(messages: Messages): void {
    if (messages === this.words) return;
    this.words = messages;
    this.set({});
  }

  /** Words for a tour's `text`, with `values` added. */
  text(text: Text | undefined, values?: Record<string, unknown>): string {
    return textOf(this.words, text, values);
  }

  /** Words for one of the library's own keys (`wt.*`). */
  ui(key: string, values?: Record<string, unknown>): string {
    return uiText(this.words, key, values);
  }

  /** What kinds and conditions read now. */
  env(): Env {
    return {
      anchors: this.anchors,
      router: this.router,
      params: this.state.run?.params ?? {},
      context: this.state.context,
      signals: this.signals,
      patterns: this.patterns,
    };
  }

  /** The tour on screen and its step as it applies now, or `null`. */
  current(): Current | null {
    const run = this.state.run;
    const tour = run ? this.tour(run.tour) : undefined;
    const raw = run && tour ? tour.steps[run.step] : undefined;
    if (!run || !tour || !raw) return null;
    return {
      tour,
      step: this.registry.resolveStep(raw, this.env()),
      index: run.step,
    };
  }

  /** Whether `tour` can start now, with the parameters it would take. */
  canStart(
    tour: Tour,
  ): { ok: true; params: Record<string, string> } | { ok: false; reason: Text | null } {
    const blocked = this.audience.blocked?.(tour) ?? null;
    if (blocked) return { ok: false, reason: blocked };
    const path = this.router.path();
    const params = this.config.params
      ? this.config.params(tour, { path, context: this.state.context })
      : ((tour.page && routeParams(tour.page, path, this.patterns)) ?? {});
    const missing = params
      ? (tour.needs ?? []).filter((n) => !params[n])
      : (tour.needs ?? []);
    if (!params || missing.length > 0) {
      return {
        ok: false,
        reason: this.config.needsText?.(tour, missing) ?? null,
      };
    }
    return { ok: true, params };
  }

  // ------------------------------------------------------------- setup

  /** Load progress and the step kept for a reload. Safe to call again. */
  load(): Promise<void> {
    this.loading ??= this.doLoad();
    return this.loading;
  }

  private async doLoad(): Promise<void> {
    const kept = this.active.load();
    if (kept && !this.state.run) {
      const tour = this.tour(kept.tour);
      if (tour) {
        const restarted = tour.version !== kept.version;
        const step = restarted ? 0 : Math.min(kept.step, tour.steps.length - 1);
        this.set({
          run: { ...kept, version: tour.version, step },
          card: "step",
          restarted,
          since: this.now(),
          timedOut: false,
        });
      } else {
        this.active.save(null);
      }
    }
    try {
      const progress = await this.store.load();
      this.set({ progress });
      this.bus.emit("progress", { progress });
    } catch (error) {
      this.fail(error, "load progress");
    }
  }

  /** Read progress again (another page changed it). */
  async refresh(): Promise<void> {
    try {
      const progress = await this.store.load();
      if (this.queue.length === 0) {
        this.set({ progress });
        this.bus.emit("progress", { progress });
      }
    } catch (error) {
      this.fail(error, "load progress");
    }
  }

  /** Put values in the context that kinds and conditions read. */
  setContext(values: Record<string, unknown>): void {
    const ctx = this.state.context;
    if (Object.entries(values).every(([k, v]) => ctx[k] === v)) return;
    this.set({ context: { ...ctx, ...values } });
  }

  /** Fire a signal: a `signal` condition naming it holds until the next step. */
  signal(name: string): void {
    this.signals.add(name);
    this.evaluate();
  }

  setPanel(open: boolean): void {
    if (this.state.panel !== open) this.set({ panel: open });
  }

  // ------------------------------------------------------------- moves

  /** Begin `id` at step `step` (default the first). */
  start(
    id: string,
    opts: { step?: number; params?: Record<string, string> } = {},
  ): boolean {
    const tour = this.tour(id);
    if (!tour) return false;
    let params = opts.params;
    if (!params) {
      const can = this.canStart(tour);
      if (!can.ok) return false;
      params = can.params;
    }
    const step = Math.min(Math.max(0, opts.step ?? 0), tour.steps.length - 1);
    this.set({ panel: false, helpful: null });
    this.track("started", tour, null, null);
    this.bus.emit("start", { tour, restarted: false });
    this.enter({ tour: id, version: tour.version, step, params }, false);
    return true;
  }

  /** Begin `id` where the person left it. */
  resume(id: string): boolean {
    const tour = this.tour(id);
    const row = this.state.progress?.tours.find((r) => r.id === id);
    if (!tour) return false;
    const i =
      row && row.version === tour.version
        ? tour.steps.findIndex((s) => s.id === row.step)
        : 0;
    return this.start(id, { step: Math.max(0, i) });
  }

  /** Begin `id` at its first step. */
  restart(id: string): boolean {
    return this.start(id, { step: 0 });
  }

  /** The step after this one, or the done card after the last. */
  next(): void {
    const cur = this.current();
    if (!cur || this.state.card === "done") return;
    this.track("step_done", cur.tour, cur.step.id, cur.index);
    this.config.hooks?.afterStep?.(cur);
    if (cur.index + 1 < cur.tour.steps.length) {
      this.enter({ ...this.state.run!, step: cur.index + 1 }, false);
    } else {
      this.finish();
    }
  }

  /**
   * The last step the person moved on themselves (a `next` step): going
   * back to one that moves by itself would only pass again.
   */
  back(): void {
    const cur = this.current();
    if (!cur) return;
    for (let i = cur.index - 1; i >= 0; i--) {
      const s = this.registry.resolveStep(cur.tour.steps[i]!, this.env());
      if (this.registry.kind(s.kind)?.advance === "next") {
        this.enter({ ...this.state.run!, step: i }, true);
        return;
      }
    }
  }

  /** Whether `back()` has a step to go to. */
  canGoBack(): boolean {
    const cur = this.current();
    if (!cur) return false;
    for (let i = cur.index - 1; i >= 0; i--) {
      const s = this.registry.resolveStep(cur.tour.steps[i]!, this.env());
      if (this.registry.kind(s.kind)?.advance === "next") return true;
    }
    return false;
  }

  /** Pass this step without doing it (after a time limit, or a missing control). */
  skipStep(): void {
    this.next();
  }

  /** Ask "Leave this tutorial?", or go back to the step. */
  askSkip(asking = true): void {
    if (!this.state.run || this.state.card === "done") return;
    this.set({ card: asking ? "skip" : "step" });
  }

  /** Leave the tutorial: kept as skipped at this step, and counted. */
  skip(): void {
    const cur = this.current();
    if (!cur) return;
    this.save({
      tour: {
        id: cur.tour.id,
        version: cur.tour.version,
        status: "skipped",
        step: cur.step.id,
        helpful: null,
      },
    });
    this.track("skipped", cur.tour, cur.step.id, cur.index);
    this.config.hooks?.onSkip?.(cur);
    this.bus.emit("skip", { tour: cur.tour, index: cur.index, stepId: cur.step.id });
    this.end();
  }

  /** The tutorial is done: the done card. */
  finish(): void {
    const run = this.state.run;
    const tour = run ? this.tour(run.tour) : undefined;
    if (!run || !tour) return;
    this.save({
      tour: {
        id: tour.id,
        version: tour.version,
        status: "done",
        step: tour.steps[tour.steps.length - 1]?.id ?? null,
        helpful: null,
      },
    });
    this.track("finished", tour, null, null);
    this.config.hooks?.onFinish?.({ tour });
    this.bus.emit("finish", { tour });
    this.active.save(null);
    this.set({ card: "done", restarted: false, timedOut: false });
  }

  /** Close the tutorial on screen (the done card's Close). */
  close(): void {
    const tour = this.state.run ? (this.tour(this.state.run.tour) ?? null) : null;
    this.bus.emit("close", { tour });
    this.end();
  }

  /** "Not now" on an offer: never offered again. */
  decline(id: string): void {
    const tour = this.tour(id);
    if (!tour) return;
    this.save({
      tour: { id, version: tour.version, status: "declined", step: null, helpful: null },
    });
    this.track("declined", tour, null, null);
    this.bus.emit("decline", { tour });
  }

  /** The answer to "Was this helpful?" for `id` (default the one on screen). */
  rate(helpful: boolean, id = this.state.run?.tour): void {
    const tour = id ? this.tour(id) : undefined;
    if (!tour) return;
    const row = this.state.progress?.tours.find((r) => r.id === tour.id);
    this.save({
      tour: {
        id: tour.id,
        version: tour.version,
        status: row?.status ?? "done",
        step: row?.step ?? null,
        helpful,
      },
    });
    if (this.state.run?.tour === tour.id) this.set({ helpful });
    void this.feedback.rate?.({ tour, helpful });
    this.bus.emit("rate", { tour, helpful });
  }

  /** Open the host's feedback for `id` (default the one on screen). */
  report(opts: { step?: string | null; tour?: string } = {}): void {
    const cur = this.current();
    const tour = opts.tour ? this.tour(opts.tour) : cur?.tour;
    if (!tour) return;
    this.feedback.report?.({
      tour,
      step: opts.step === undefined ? (cur?.step.id ?? null) : opts.step,
      helpful: this.state.run?.tour === tour.id ? this.state.helpful : null,
    });
  }

  setSwitch(name: "offers" | "marks", on: boolean): void {
    this.save({ switches: { [name]: on } });
  }

  /** The person clicked `target`: a `click` step may end. */
  click(target: Element): void {
    const cur = this.current();
    if (!cur || this.state.card !== "step") return;
    const def = this.registry.kind(cur.step.kind);
    if (def?.onClick?.(cur.step, target, this.env())) this.next();
  }

  /**
   * Check the step on screen against the page: an automatic step that is
   * done moves on, and a step past its time limit says so. The host calls
   * this as the page changes (a timer, the router, the context).
   */
  evaluate(): boolean {
    const cur = this.current();
    if (!cur || this.state.card !== "step") return false;
    const def = this.registry.kind(cur.step.kind);
    if ((def?.advance === "auto" || cur.step.until) &&
        this.registry.isDone(cur.step, this.env())) {
      this.next();
      return true;
    }
    const limit = cur.step.timeout;
    if (limit && !this.state.timedOut && this.now() - this.state.since > limit * 1000) {
      this.set({ timedOut: true });
      this.track("timed_out", cur.tour, cur.step.id, cur.index);
      this.bus.emit("timeout", { tour: cur.tour, index: cur.index, stepId: cur.step.id });
    }
    return false;
  }

  /** The host could not find the step's control: counted once per step. */
  anchorMissing(): void {
    const cur = this.current();
    if (cur) this.track("anchor_missing", cur.tour, cur.step.id, cur.index);
  }

  // ---------------------------------------------------------- internals

  private enter(run: ActiveRun, backwards: boolean): void {
    const tour = this.tour(run.tour);
    if (!tour) return;
    this.signals = new Set();
    this.active.save(run);
    this.set({ run, card: "step", since: this.now(), timedOut: false });
    const cur = this.current()!;
    if (!backwards && this.config.hooks?.beforeStep?.(cur) === false) {
      this.next();
      return;
    }
    this.save({
      tour: {
        id: tour.id,
        version: tour.version,
        status: "started",
        step: cur.step.id,
        helpful: null,
      },
    });
    this.track("step_shown", tour, cur.step.id, cur.index);
    this.bus.emit("step", { tour, index: cur.index, stepId: cur.step.id });
    if (cur.step.kind === "done") {
      this.finish();
      return;
    }
    // A step whose condition already holds passes at once.
    if (!backwards) this.evaluate();
  }

  private end(): void {
    this.active.save(null);
    this.set({ run: null, card: "step", restarted: false, timedOut: false, helpful: null });
  }

  private track(
    type: AnalyticsEvent["type"],
    tour: Tour,
    step: string | null,
    index: number | null,
  ): void {
    try {
      this.analytics.track({ type, tour: tour.id, version: tour.version, step, index });
    } catch (error) {
      this.fail(error, "analytics");
    }
  }

  private fail(error: unknown, where: string): void {
    this.config.hooks?.onError?.({ error, where });
    this.bus.emit("error", { error, where });
  }

  /**
   * Keep a change: on screen at once, then written in order. A write that
   * fails is tried again with exponential backoff and never dropped.
   */
  private save(change: ProgressChange): void {
    const base = this.state.progress ?? { tours: [], switches: { offers: true, marks: true } };
    this.set({ progress: applyChange(base, change, Math.floor(this.now() / 1000)) });
    this.queue.push(change);
    void this.flush();
  }

  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.queue.length > 0) {
        const head = this.queue[0]!;
        const answer = await this.store.save(head);
        this.queue.shift();
        this.attempts = 0;
        if (answer && this.queue.length === 0) {
          this.set({ progress: answer });
          this.bus.emit("progress", { progress: answer });
        }
      }
    } catch (error) {
      this.fail(error, "save progress");
      this.attempts += 1;
      const wait = Math.min(60_000, 1000 * 2 ** (this.attempts - 1));
      this.retryTimer ??= setTimeout(() => {
        this.retryTimer = null;
        void this.flush();
      }, wait);
    } finally {
      this.flushing = false;
    }
  }

  /** Changes waiting to be written. */
  pending(): number {
    return this.queue.length;
  }

  private set(patch: Partial<WalkthroughState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

/** Make the walkthrough for an app. */
export function createWalkthrough(config: WalkthroughConfig): Walkthrough {
  return new Walkthrough(config);
}
