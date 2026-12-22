import {
  createWalkthrough,
  memoryActiveStep,
  memoryProgress,
  type AnchorResolver,
  type Router,
  type Tour,
  type WalkthroughConfig,
} from "../src/core/index.js";

/** A router whose path a test sets. */
export function fakeRouter(start = "/"): Router & { go(path: string): void } {
  let path = start;
  const listeners = new Set<() => void>();
  return {
    path: () => path,
    navigate(p) {
      path = p;
      listeners.forEach((l) => l());
    },
    go(p) {
      path = p;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/** Anchors a test turns on and off by id. */
export function fakeAnchors(): AnchorResolver & {
  present: Set<string>;
  els: Map<string, HTMLElement>;
} {
  const present = new Set<string>();
  const els = new Map<string, HTMLElement>();
  return {
    present,
    els,
    find(id) {
      if (!present.has(id)) return null;
      let el = els.get(id);
      if (!el) {
        el = document.createElement("button");
        el.setAttribute("data-tour", id);
        els.set(id, el);
      }
      return el;
    },
  };
}

export const tour: Tour = {
  id: "basics",
  version: 1,
  title: "Basics",
  summary: "Learn the basics",
  page: "/projects/[project]",
  needs: ["project"],
  minutes: 2,
  steps: [
    { id: "open", kind: "go", route: "/projects/[project]", anchor: "nav.projects" },
    { id: "intro", kind: "show", anchor: "project.header", title: "Header" },
    { id: "press", kind: "click", anchor: "project.save" },
    { id: "wait", kind: "wait", until: { type: "context", field: "phase", in: ["ready"] }, timeout: 5 },
    { id: "last", kind: "show", title: "Last" },
  ],
};

export function make(over: Partial<WalkthroughConfig> = {}) {
  const router = fakeRouter("/projects");
  const anchors = fakeAnchors();
  const progress = memoryProgress();
  const active = memoryActiveStep();
  let now = 1_000_000;
  const wt = createWalkthrough({
    tours: [tour],
    router,
    anchors,
    progress,
    active,
    patterns: { project: /^p-\d+$/ },
    params: (_t, ctx) => (ctx.context.project ? { project: String(ctx.context.project) } : null),
    now: () => now,
    ...over,
  });
  return {
    wt,
    router,
    anchors,
    progress,
    active,
    tick: (ms: number) => {
      now += ms;
    },
  };
}

/** Let queued promises (progress writes) run. */
export const settle = () => new Promise((r) => setTimeout(r, 0));
