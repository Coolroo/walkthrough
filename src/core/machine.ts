/**
 * The walkthrough: one controller per app, framework-free. It holds the
 * tour on screen, moves it on (start, next, back, skip, resume, restart,
 * finish, timeouts, mark as completed), keeps progress through the host's store, and tells
 * listeners through typed events and hooks.
 */
import {
  dataAttributeAnchors,
  everyone,
  historyRouter,
  memoryProgress,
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
import {
  Registry,
  defaultSensitive,
  type ConditionFn,
  type Env,
  type StepKindDef,
} from "./registry.js";
import { routeParams, type ParamPatterns } from "./routes.js";
import {
  loadTours,
  type SourceContext,
  type SourceReport,
  type TourSource,
} from "./sources.js";
import type { ValidateOptions } from "./validate.js";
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
  /** Marked as completed without a run (`ended`: a run of it was on screen). */
  onMarkDone?(e: { tour: Tour; ended: boolean }): void;
  /** "Mark as not completed": its progress was cleared. */
  onUnmark?(e: { tour: Tour }): void;
  onError?(e: { error: unknown; where: string }): void;
};

export type WalkthroughConfig = {
  /**
   * The tours, bundled with the app. With a `source`, the list shown until
   * the source answers (merge them under it with `mergeSources` to keep
   * them after).
   */
  tours?: readonly Tour[];
  /**
   * Where the tours come from at run time: a file, a bucket, an API
   * (`sources.ts`). Its tours replace `tours` once loaded, and are loaded
   * again when the source says they changed and when the locale changes.
   */
  source?: TourSource;
  /** What the source is told about the reader. Default: the messages' locale. */
  sourceContext?: () => SourceContext;
  /**
   * How a source's tours are checked before use. The kinds and conditions
   * are always this walkthrough's registry; give `anchors` and `locales`
   * to check those too. `false`: none (the source checks).
   */
  validate?: Omit<ValidateOptions, "kinds" | "conditions"> | false;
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
  needsText?: (tour: Tour, missing: readonly string[]) => Text;
  /**
   * Fields no `choose` or `fill` step may point at: the tour never leads a
   * person into a password or a key. Default: password, one-time-code and
   * card-number inputs (`defaultSensitive`); a host adds its own marks.
   */
  sensitive?: (el: Element) => boolean;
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
  /**
   * The form a `state` step takes now (`null` for any other step). When it
   * changes, the step's time limit starts again: it is a new wait.
   */
  form: string | null;
  /** The answer given on the done card, if any. */
  helpful: boolean | null;
  panel: boolean;
  /** `null` until loaded. */
  progress: ProgressSnapshot | null;
  context: Record<string, unknown>;
  /**
   * The tours from the source: `none` (no source), `loading` (the first
   * time), `ready`, or `failed` (the first load failed; a later failure
   * keeps the tours it had).
   */
  tours: "none" | "loading" | "ready" | "failed";
};

/** The tour on screen and its step, resolved for now. */
export type Current = { tour: Tour; step: Step; index: number };

const INITIAL: WalkthroughState = {
  run: null,
  card: "step",
  restarted: false,
  since: 0,
  timedOut: false,
  form: null,
  helpful: null,
  panel: false,
  progress: null,
  context: {},
  tours: "none",
};

export class Walkthrough {
  readonly registry = new Registry();
  readonly anchors: AnchorResolver;
  readonly router: Router;
  private words: Messages;
  readonly audience: Audience;
  /** The host's counts sink; `null` when none was given (nothing is counted). */
  readonly analytics: Analytics | null;
  readonly feedback: Feedback;
  readonly overlay: Overlay;
  readonly patterns: ParamPatterns;
  private readonly store: ProgressStore;
  private readonly active: ActiveStepStore;
  private readonly bus = new Emitter();
  private readonly listeners = new Set<() => void>();
  private state: WalkthroughState = INITIAL;
  private signals = new Set<string>();
  /** Each context field's values since the step began (`Env.seen`). */
  private seenValues = new Map<string, Set<unknown>>();
  private memo = new Map<string, unknown>();
  private queue: ProgressChange[] = [];
  private flushing = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private loading: Promise<void> | null = null;
  private list: readonly Tour[];
  private source: TourSource | null = null;
  private unsubscribeSource: (() => void) | null = null;
  private sourceLoad = 0;

  constructor(private readonly config: WalkthroughConfig) {
    this.patterns = config.patterns ?? {};
    this.anchors = config.anchors ?? dataAttributeAnchors();
    this.router = config.router ?? historyRouter(this.patterns);
    this.store = config.progress ?? memoryProgress();
    this.active = config.active ?? sessionActiveStep();
    this.words = config.messages ?? defaultMessages();
    this.audience = config.audience ?? everyone;
    this.analytics = config.analytics ?? null;
    this.feedback = config.feedback ?? noFeedback;
    this.overlay = config.overlay ?? {};
    this.list = config.tours ?? [];
    this.source = config.source ?? null;
    if (this.source) this.state = { ...this.state, tours: "loading" };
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
    return this.list.filter((t) => this.audience.canSee(t));
  }

  tour(id: string): Tour | undefined {
    return this.list.find((t) => t.id === id);
  }

  /** Every tour loaded, before the audience is asked. */
  allTours(): readonly Tour[] {
    return this.list;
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
    const before = this.words.locale?.();
    this.words = messages;
    this.set({});
    // A source may send words in the reader's language only.
    if (this.source && this.loading && messages.locale?.() !== before) {
      void this.loadTours();
    }
  }

  // ------------------------------------------------------------ sources

  /** What the source is told: the locale, and the host's own facts. */
  sourceContext(): SourceContext {
    return { locale: this.words.locale?.(), ...this.config.sourceContext?.() };
  }

  /**
   * Use `source` from now on (or none, keeping the tours loaded): its
   * tours are loaded at once and whenever it says they changed.
   */
  setSource(source: TourSource | null): Promise<void> {
    if (source === this.source && this.unsubscribeSource) return Promise.resolve();
    this.unsubscribeSource?.();
    this.unsubscribeSource = null;
    this.source = source;
    if (!source) {
      this.set({ tours: "none" });
      return Promise.resolve();
    }
    this.watch(source);
    if (this.state.tours === "none") this.set({ tours: "loading" });
    // Before `load()`, the first load fetches them.
    return this.loading ? this.loadTours() : Promise.resolve();
  }

  /** Bundled tours in place of the ones loaded (a host's own loader). */
  setTours(tours: readonly Tour[]): void {
    this.list = tours;
    this.set({});
    this.bus.emit("tours", { tours: [...tours] });
  }

  private watch(source: TourSource): void {
    this.unsubscribeSource = source.subscribe?.(() => void this.loadTours()) ?? (() => {});
  }

  /**
   * Load the source's tours again. Each is checked against this
   * walkthrough's kinds and conditions; one that fails is dropped and
   * reported (the `invalid` event), and a failed load keeps the tours
   * there were.
   */
  async loadTours(): Promise<void> {
    const source = this.source;
    if (!source) return;
    const n = ++this.sourceLoad;
    const v = this.config.validate;
    try {
      const tours = await loadTours(source, this.sourceContext(), {
        name: "source",
        validate:
          v === false
            ? undefined
            : {
                ...v,
                kinds: (k) => this.registry.kind(k) !== undefined,
                conditions: (c) => this.registry.hasCondition(c),
              },
        onReport: (r) => this.sourceReport(r),
      });
      if (n !== this.sourceLoad) return;
      this.list = tours;
      this.set({ tours: "ready" });
      this.bus.emit("tours", { tours });
      // A run whose tour is gone ends; one whose tour changed starts again.
      const run = this.state.run;
      const now = run ? this.tour(run.tour) : undefined;
      if (run && !now) this.end();
      else if (run && now && now.version !== run.version) {
        this.enter({ ...run, version: now.version, step: 0 }, false);
        this.set({ restarted: true });
      }
    } catch (error) {
      if (n !== this.sourceLoad) return;
      this.fail(error, "tour source");
      if (this.state.tours === "loading") this.set({ tours: "failed" });
    }
  }

  private sourceReport(r: SourceReport): void {
    if (r.type === "invalid") {
      this.bus.emit("invalid", { source: r.source, id: r.id, problems: r.problems });
    } else {
      this.fail(r.error, `tour source: ${r.what}${r.stale ? " (kept the last good copy)" : ""}`);
    }
  }

  /**
   * Words for a tour's `text`, with `values` added. With `tour`, a key
   * resolves in the tour's own `messages` first.
   */
  text(text: Text | undefined, values?: Record<string, unknown>, tour?: Tour): string {
    return textOf(this.words, text, values, tour?.messages);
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
      seen: (field) => {
        let set = this.seenValues.get(field);
        if (!set) {
          set = new Set([this.state.context[field]]);
          this.seenValues.set(field, set);
        }
        return set;
      },
      memo: this.memo,
      now: () => this.now(),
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
    if (this.source && !this.unsubscribeSource) this.watch(this.source);
    const progress = this.loadProgress();
    // A run kept for a reload needs its tour, which may come from the source.
    await this.loadTours();
    this.restoreRun();
    await progress;
  }

  private async loadProgress(): Promise<void> {
    try {
      const progress = await this.store.load();
      this.set({ progress });
      this.bus.emit("progress", { progress });
    } catch (error) {
      this.fail(error, "load progress");
    }
  }

  private restoreRun(): void {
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
    for (const [k, v] of Object.entries(values)) this.seenValues.get(k)?.add(v);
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

  /** "Stop": the way out of a slow or missing step; asks once, as Skip does. */
  stop(): void {
    this.askSkip(true);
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

  /**
   * "Mark as completed": `id` counts as done without a run, at the tour's
   * version now (a new version clears it, as it does any progress). A run
   * of it on screen ends first, without the done card. Counted as
   * `marked_done`, never `finished`. `false` when the tour is unknown or
   * already done at this version.
   */
  markDone(id: string): boolean {
    const tour = this.tour(id);
    if (!tour) return false;
    const row = this.state.progress?.tours.find((r) => r.id === id);
    if (row && row.version === tour.version && row.status === "done") return false;
    const ended = this.state.run?.tour === id;
    if (ended) this.end();
    this.save({
      tour: {
        id,
        version: tour.version,
        status: "done",
        step: null,
        helpful: null,
        marked: true,
      },
    });
    this.track("marked_done", tour, null, null);
    this.config.hooks?.onMarkDone?.({ tour, ended });
    this.bus.emit("markDone", { tour, ended });
    return true;
  }

  /**
   * "Mark as not completed": the progress of a done tour (marked or run)
   * is cleared, so it reads as new again. Counted as `unmarked`. `false`
   * when the tour is unknown or not done.
   */
  unmark(id: string): boolean {
    const tour = this.tour(id);
    if (!tour) return false;
    const row = this.state.progress?.tours.find((r) => r.id === id);
    if (!row || row.status !== "done") return false;
    this.save({ remove: id });
    this.track("unmarked", tour, null, null);
    this.config.hooks?.onUnmark?.({ tour });
    this.bus.emit("unmark", { tour });
    return true;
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
        ...(row?.marked ? { marked: true } : {}),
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

  /**
   * A click, as the page has it: whether it ends the step is decided now,
   * while the control is still on the page (a dialog may replace it the
   * moment it is pressed), and the step moves on after the page has handled
   * the click (`later`, default the next task).
   */
  clickThen(
    target: Element,
    later: (go: () => void) => void = (go) => setTimeout(go, 0),
  ): void {
    const cur = this.current();
    if (!cur || this.state.card !== "step") return;
    const def = this.registry.kind(cur.step.kind);
    if (!def?.onClick?.(cur.step, target, this.env())) return;
    const run = this.state.run;
    later(() => {
      if (this.state.run === run && this.state.card === "step") this.next();
    });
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
    const env = this.env();
    // A state step that took another form is a new wait: its time limit
    // starts again.
    const raw = this.tour(cur.tour.id)?.steps[cur.index];
    const form = raw ? this.registry.formOf(raw, env) : null;
    if (form !== this.state.form) {
      this.set({ form, since: this.now(), timedOut: false });
    }
    const def = this.registry.kind(cur.step.kind);
    if (def?.field && this.refuseSensitive(cur)) return true;
    if ((def?.advance === "auto" || cur.step.until) &&
        this.registry.isDone(cur.step, env)) {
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

  /**
   * The host could not find the step's control: counted once per step, and
   * only when the host gave an analytics sink.
   */
  anchorMissing(): void {
    const cur = this.current();
    if (cur && this.analytics) {
      this.track("anchor_missing", cur.tour, cur.step.id, cur.index);
    }
  }

  /**
   * A `choose` or `fill` step on a sensitive field is a broken tour: the
   * person is never led into a password or a key. The step is passed and
   * the error reported (`onError`, the `error` event).
   */
  private refuseSensitive(cur: Current): boolean {
    const el = cur.step.anchor ? this.anchors.find(cur.step.anchor, cur.step.key) : null;
    const sensitive = this.config.sensitive ?? defaultSensitive;
    if (!el || !sensitive(el)) return false;
    this.fail(
      new Error(
        `walkthrough: tour ${cur.tour.id}, step ${cur.step.id} points at a sensitive field`,
      ),
      "sensitive field",
    );
    this.next();
    return true;
  }

  // ---------------------------------------------------------- internals

  private enter(run: ActiveRun, backwards: boolean): void {
    const tour = this.tour(run.tour);
    if (!tour) return;
    this.signals = new Set();
    this.memo = new Map();
    this.seenValues = new Map(
      Object.entries(this.state.context).map(([k, v]) => [k, new Set([v])]),
    );
    this.active.save(run);
    this.set({ run, card: "step", since: this.now(), timedOut: false, form: null });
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
    if (!this.analytics) return;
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
