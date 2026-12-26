/**
 * The interfaces a host implements, each with a small default. Everything
 * the library does not own goes through one of these: finding a control,
 * the router, where progress is kept, words, who sees what, counts,
 * feedback, and where the layer draws.
 */
import { matchRoute, type ParamPatterns } from "./routes.js";
import type {
  ActiveRun,
  ProgressChange,
  ProgressSnapshot,
  Text,
  Tour,
  TourProgress,
} from "./types.js";


// ---------------------------------------------------------------- anchors

/** How an anchor id finds its element on the page. */
export interface AnchorResolver {
  /** The element drawn for `id` (and `key`), or `null`. */
  find(id: string, key?: string): HTMLElement | null;
  /**
   * When the anchor is not drawn because it is inside a closed menu: the
   * drawn element that holds it (the menu's trigger), or `null`. A `go` or
   * `click` step then points at the holder first.
   */
  holder?(id: string, key?: string): HTMLElement | null;
  /**
   * Open whatever holds the anchor (a menu), so a `show` step can point at
   * the anchor itself. A host hook; without it, the step points at the
   * holder.
   */
  reveal?(id: string, key?: string): void | Promise<void>;
  /**
   * The value the person gave in the field `el` (an anchor of a `choose`
   * or `fill` step), for a control the default reader does not know;
   * `undefined` lets the default read it (`fieldValue`).
   */
  readValue?(el: HTMLElement): string | null | undefined;
}

/**
 * The default: `[data-tour="id"]`, with `[data-tour-key="key"]` for a
 * keyed one, the first that is drawn (a hidden copy is passed over). One
 * inside `scope` (default: the modal open now, `defaultOverlay.openDialog`)
 * wins over one on the page behind it, which the person cannot reach.
 */
export function dataAttributeAnchors(
  opts: {
    attribute?: string;
    keyAttribute?: string;
    /** Lists, space separated, the anchor ids a closed menu holds. */
    holdsAttribute?: string;
    root?: () => ParentNode;
    /** Searched first; `null` for none. Default: the modal open now. */
    scope?: () => ParentNode | null;
    reveal?: (id: string, key?: string) => void | Promise<void>;
  } = {},
): AnchorResolver {
  const attr = opts.attribute ?? "data-tour";
  const keyAttr = opts.keyAttribute ?? "data-tour-key";
  const holds = opts.holdsAttribute ?? "data-tour-holds";
  const esc = (s: string) => s.replace(/["\\]/g, (c) => `\\${c}`);
  const first = (root: ParentNode, sel: string): HTMLElement | null => {
    for (const el of root.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) return el;
    }
    return null;
  };
  const drawn = (sel: string): HTMLElement | null => {
    if (typeof document === "undefined") return null;
    const scope = (opts.scope ?? defaultOverlay.openDialog)();
    return (scope && first(scope, sel)) ?? first(opts.root?.() ?? document, sel);
  };
  return {
    find: (id, key) =>
      drawn(
        `[${attr}="${esc(id)}"]` +
          (key === undefined ? "" : `[${keyAttr}="${esc(key)}"]`),
      ),
    holder: (id) => drawn(`[${holds}~="${esc(id)}"]`),
    reveal: opts.reveal,
  };
}

/** The attributes that make an element anchor `id`, to spread on it. */
export function anchorProps(
  id: string,
  key?: string,
): { "data-tour": string; "data-tour-key"?: string } {
  return key === undefined
    ? { "data-tour": id }
    : { "data-tour": id, "data-tour-key": key };
}

// ----------------------------------------------------------------- router

/** The host's router. */
export interface Router {
  /** The current path, without the origin. */
  path(): string;
  navigate(path: string): void;
  /** Call `listener` when the path changes; answers the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Whether `path` is `pattern`'s page; the default is `matchRoute`. */
  matches?(pattern: string, path: string, params: Record<string, string>): boolean;
}

/**
 * A router over the History API: `navigate` pushes a state, and a change
 * is heard on `popstate` and on the router's own pushes. A host with its
 * own router uses its adapter (`@coolroo/walkthrough/next` for Next.js).
 */
export function historyRouter(patterns: ParamPatterns = {}): Router {
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  return {
    path: () =>
      typeof window === "undefined" ? "/" : window.location.pathname,
    navigate(path) {
      window.history.pushState(null, "", path);
      tell();
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1 && typeof window !== "undefined") {
        window.addEventListener("popstate", tell);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof window !== "undefined") {
          window.removeEventListener("popstate", tell);
        }
      };
    },
    matches: (pattern, path, params) => matchRoute(pattern, path, params, patterns),
  };
}

// --------------------------------------------------------------- progress

/** Where a person's progress and switches are kept. */
export interface ProgressStore {
  load(): Promise<ProgressSnapshot>;
  /**
   * Write one change. May answer the snapshot as saved; the library then
   * uses it in place of its own copy.
   */
  save(change: ProgressChange): Promise<ProgressSnapshot | void>;
}

/** No progress and both switches on. */
export const EMPTY_PROGRESS: ProgressSnapshot = {
  tours: [],
  switches: { offers: true, marks: true },
};

/**
 * `snapshot` after `change`, with `now` (unix seconds) on a tour's row. A
 * `remove` goes first, so a change may clear a row and write it again.
 */
export function applyChange(
  snapshot: ProgressSnapshot,
  change: ProgressChange,
  now: number,
): ProgressSnapshot {
  const t = change.tour;
  const kept =
    change.remove === undefined
      ? snapshot.tours
      : snapshot.tours.filter((r) => r.id !== change.remove);
  const tours: TourProgress[] = t
    ? [...kept.filter((r) => r.id !== t.id), { ...t, at: now }]
    : kept;
  return {
    tours,
    switches: { ...snapshot.switches, ...change.switches },
  };
}

const nowSecs = () => Math.floor(Date.now() / 1000);

/** Progress in memory: gone on a reload. For tests and examples. */
export function memoryProgress(
  initial: ProgressSnapshot = EMPTY_PROGRESS,
): ProgressStore {
  let snap = initial;
  return {
    load: async () => snap,
    save: async (change) => {
      snap = applyChange(snap, change, nowSecs());
      return snap;
    },
  };
}

/** Progress in `localStorage` under `key`: this browser only. */
export function localStorageProgress(key = "walkthrough.progress"): ProgressStore {
  const read = (): ProgressSnapshot => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as ProgressSnapshot) : EMPTY_PROGRESS;
    } catch {
      return EMPTY_PROGRESS;
    }
  };
  return {
    load: async () => read(),
    save: async (change) => {
      const snap = applyChange(read(), change, nowSecs());
      try {
        window.localStorage.setItem(key, JSON.stringify(snap));
      } catch {
        // Storage refused: the change lives until the reload.
      }
      return snap;
    },
  };
}

// ------------------------------------------------------------ active step

/** Where the tour on screen is kept across a reload or a remount. */
export interface ActiveStepStore {
  load(): ActiveRun | null;
  save(run: ActiveRun | null): void;
}

/** A stored value as a run, or `null`. */
export function parseActiveRun(raw: string | null): ActiveRun | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<ActiveRun>;
    const params =
      v.params && typeof v.params === "object"
        ? Object.fromEntries(
            Object.entries(v.params).filter(
              (e): e is [string, string] => typeof e[1] === "string",
            ),
          )
        : {};
    if (
      typeof v.tour === "string" &&
      typeof v.version === "number" &&
      typeof v.step === "number" &&
      v.step >= 0
    ) {
      return { tour: v.tour, version: v.version, step: v.step, params };
    }
  } catch {
    // Not ours, or cut short.
  }
  return null;
}

/** The default: `sessionStorage` under `key`, this tab only. */
export function sessionActiveStep(key = "walkthrough.active"): ActiveStepStore {
  const store = (): Storage | null => {
    try {
      return typeof window === "undefined" ? null : window.sessionStorage;
    } catch {
      return null;
    }
  };
  return {
    load() {
      try {
        return parseActiveRun(store()?.getItem(key) ?? null);
      } catch {
        return null;
      }
    },
    save(run) {
      try {
        if (run) store()?.setItem(key, JSON.stringify(run));
        else store()?.removeItem(key);
      } catch {
        // Refused: the run works until a reload.
      }
    },
  };
}

/** The active step in memory. */
export function memoryActiveStep(): ActiveStepStore {
  let run: ActiveRun | null = null;
  return {
    load: () => run,
    save: (r) => {
      run = r;
    },
  };
}

// --------------------------------------------------------------- audience

/** Who may see and run a tour. */
export interface Audience {
  /** Whether the tour shows at all for this person. */
  canSee(tour: Tour): boolean;
  /** Why it cannot start now (it shows, without Start), or `null`. */
  blocked?(tour: Tour): Text | null;
}

/** The default: everyone sees every tour. */
export const everyone: Audience = { canSee: () => true };

// -------------------------------------------------------------- analytics

/** What the library counts. Codes only: no words, no person. */
export type AnalyticsEvent = {
  type:
    | "started"
    | "step_shown"
    | "step_done"
    | "skipped"
    | "finished"
    | "declined"
    /** Marked as completed without a run: never counted as `finished`. */
    | "marked_done"
    /** "Mark as not completed": the tour's row was cleared. */
    | "unmarked"
    | "anchor_missing"
    | "timed_out";
  tour: string;
  version: number;
  step: string | null;
  index: number | null;
};

export interface Analytics {
  track(event: AnalyticsEvent): void;
}

/** The default: nothing is counted. */
export const noAnalytics: Analytics = { track: () => {} };

// --------------------------------------------------------------- feedback

/** Where "Was this helpful?" and "Something wrong here?" go. */
export interface Feedback {
  /** The answer to "Was this helpful?". It is also kept with progress. */
  rate?(input: { tour: Tour; helpful: boolean }): void | Promise<void>;
  /**
   * Open the host's way to write to it: from a step (`step` set), from the
   * done card (`helpful` given) or from the panel.
   */
  report?(input: {
    tour: Tour;
    step: string | null;
    helpful: boolean | null;
  }): void;
}

/** The default: no feedback sink; its links do not show. */
export const noFeedback: Feedback = {};

// ---------------------------------------------------------------- overlay

/**
 * The attribute on the walkthrough's layer (the spotlight, the step card,
 * the panel). A host's dialog ignores "outside" events from it.
 */
export const LAYER_ATTRIBUTE = "data-wt-layer";

/** The library's own parts, never a host's dialog: its layer and its root. */
const OWN = `[${LAYER_ATTRIBUTE}], .wt-root`;

/** Where the tour's layer draws, and when it hides. */
export interface Overlay {
  /** The portal target; default `document.body`. */
  container?(): HTMLElement | null;
  /**
   * The modal an anchor is inside, if any: the card then draws inside it,
   * so a focus trap or an outside-click rule keeps it. Default:
   * `el.closest('[role="dialog"]')`.
   */
  dialogOf?(el: HTMLElement): HTMLElement | null;
  /**
   * The modal open now, the top one, or `null`. A card with no control to
   * stand beside (none named, or one missing) draws inside it, so the
   * person can still press its buttons. Default: the last
   * `[role="dialog"][aria-modal="true"]` that is not the library's own.
   */
  openDialog?(): HTMLElement | null;
  /**
   * Whether `dialog` is a sheet that rises from the bottom of a phone's
   * screen: the card then docks at the top, clear of it. Default: it
   * touches the bottom and both sides and leaves room at the top.
   */
  isSheet?(dialog: HTMLElement): boolean;
  /** The layer's z-index; default the `--wt-z` token. */
  zIndex?: number;
  /** Whether the layer hides now (another layer is open). */
  hidden?(): boolean;
  /** Call `listener` when `hidden()` may have changed. */
  subscribe?(listener: () => void): () => void;
}

/** Whether `el` is (inside) one of the walkthrough's own parts. */
function own(el: Element): boolean {
  return el.closest(OWN) !== null;
}

/** The default overlay: the body, `[role="dialog"]`, never hidden. */
export const defaultOverlay: Required<
  Pick<Overlay, "container" | "dialogOf" | "openDialog" | "isSheet">
> = {
  container: () => (typeof document === "undefined" ? null : document.body),
  dialogOf: (el) => {
    const d = el.closest<HTMLElement>('[role="dialog"]');
    return d && !own(d) ? d : null;
  },
  openDialog: () => {
    if (typeof document === "undefined") return null;
    const open = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
    ].filter((d) => !own(d));
    return open[open.length - 1] ?? null;
  },
  isSheet: (dialog) => {
    if (typeof window === "undefined") return false;
    const r = dialog.getBoundingClientRect();
    const w = window.innerWidth;
    const h = window.innerHeight;
    return r.bottom >= h - 2 && r.left <= 2 && r.right >= w - 2 && r.top > 24;
  },
};

/**
 * Whether an event came from the walkthrough's layer. A modal dialog of
 * the host must not take a press on the step card (drawn outside it) as a
 * press outside, which would close it under the tour. Works on DOM events
 * and on Radix-style custom events that carry `detail.originalEvent`.
 */
export function fromWalkthrough(event: {
  target: EventTarget | null;
  detail?: unknown;
}): boolean {
  const original = (event.detail as { originalEvent?: Event } | undefined)?.originalEvent;
  return [event.target, original?.target].some(
    (t) => typeof Element !== "undefined" && t instanceof Element && own(t),
  );
}

/**
 * An outside-event handler for a host's dialog (`onPointerDownOutside`,
 * `onFocusOutside`, `onInteractOutside` in Radix): an event from the
 * walkthrough's layer is cancelled (`preventDefault`) and goes no further;
 * any other goes to `handler`.
 */
export function ignoreWalkthroughOutside<
  E extends { target: EventTarget | null; detail?: unknown; preventDefault(): void },
>(handler?: (event: E) => void): (event: E) => void {
  return (event) => {
    if (fromWalkthrough(event)) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
}
