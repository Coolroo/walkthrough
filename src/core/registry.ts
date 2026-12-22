/**
 * Step kinds and conditions are registries. The built-in ones are here; a
 * host adds its own to its walkthrough (`registerStepKind`,
 * `registerCondition`), such as a condition on its own server's state.
 */
import type { AnchorResolver, Router } from "./adapters.js";
import { matchRoute, type ParamPatterns } from "./routes.js";
import type { Condition, Step } from "./types.js";

/** What a kind or a condition reads when it decides. */
export type Env = {
  anchors: AnchorResolver;
  router: Router;
  /** The run's route parameters. */
  params: Record<string, string>;
  /** Whatever the host put in the context (`setContext`). */
  context: Readonly<Record<string, unknown>>;
  /** Signals fired since the step began (`signal(name)`). */
  signals: ReadonlySet<string>;
  patterns: ParamPatterns;
};

/** A condition's test. */
export type ConditionFn = (condition: Condition, env: Env) => boolean;

/** How the person moves a step on. */
export type Advance =
  /** A Next button. */
  | "next"
  /** By themselves: the step ends when `isDone` (or a click) says so. */
  | "auto";

export type StepKindDef = {
  kind: string;
  advance: Advance;
  /** The step as it applies now; a `state` step picks its form here. */
  resolve?(step: Step, env: Env): Step;
  /** Whether the step is done now. Asked again as the page changes. */
  isDone?(step: Step, env: Env, check: (c: Condition) => boolean): boolean;
  /** Whether a click on `target` ends the step. */
  onClick?(step: Step, target: Element, env: Env): boolean;
  /** What the card says while it waits (a message key), if anything. */
  waiting?: string;
};

/** Whether `route` is the page now, for the run's parameters. */
export function routeIsNow(route: string, env: Env): boolean {
  const path = env.router.path();
  return env.router.matches
    ? env.router.matches(route, path, env.params)
    : matchRoute(route, path, env.params, env.patterns);
}

function inAnchor(step: Step, target: Element, env: Env): boolean {
  if (!step.anchor) return false;
  const el = env.anchors.find(step.anchor, step.key);
  return !!el && (el === target || el.contains(target));
}

/** A field the person fills: the anchor itself, or the first inside it. */
function fieldOf(el: HTMLElement | null): HTMLInputElement | null {
  if (!el) return null;
  const sel = "input, select, textarea";
  return (el.matches(sel) ? el : el.querySelector(sel)) as HTMLInputElement | null;
}

function filled(step: Step, env: Env): boolean {
  const field = fieldOf(step.anchor ? env.anchors.find(step.anchor, step.key) : null);
  if (!field) return false;
  const checked = field.type === "checkbox" || field.type === "radio";
  const value = checked ? (field.checked ? "on" : "") : field.value;
  return value.trim() !== "" && (field.validity?.valid ?? true);
}

/** The built-in kinds. */
export const BUILT_IN_KINDS: StepKindDef[] = [
  { kind: "show", advance: "next" },
  {
    kind: "click",
    advance: "auto",
    onClick: inAnchor,
    waiting: "wt.waitingClick",
  },
  {
    kind: "go",
    advance: "auto",
    isDone: (step, env) => {
      const route = (step as { route?: unknown }).route;
      return typeof route === "string" && routeIsNow(route, env);
    },
  },
  {
    kind: "wait",
    advance: "auto",
    isDone: (step, _env, check) => !!step.until && check(step.until),
    waiting: "wt.waiting",
  },
  {
    kind: "choose",
    advance: "auto",
    isDone: (step, env) => filled(step, env),
    waiting: "wt.waitingChoose",
  },
  {
    kind: "fill",
    advance: "auto",
    isDone: (step, env) => filled(step, env),
    waiting: "wt.waitingFill",
  },
  // `state` resolves to one of its forms first; see `resolveStep`.
  { kind: "state", advance: "next" },
  { kind: "done", advance: "next" },
];

/** The built-in conditions. */
export const BUILT_IN_CONDITIONS: Record<string, ConditionFn> = {
  /** `{ type: "visible", anchor, key? }`: the anchor is drawn. */
  visible: (c, env) =>
    typeof c.anchor === "string" &&
    env.anchors.find(c.anchor, c.key as string | undefined) !== null,
  /** `{ type: "dialog", open }`: a dialog is open (or none is). */
  dialog: (c) => {
    if (typeof document === "undefined") return false;
    const open = document.querySelector('[role="dialog"]') !== null;
    return c.open === false ? !open : open;
  },
  /** `{ type: "route", route }`: the page is `route`. */
  route: (c, env) => typeof c.route === "string" && routeIsNow(c.route, env),
  /** `{ type: "signal", name }`: the host fired `signal(name)`. */
  signal: (c, env) => typeof c.name === "string" && env.signals.has(c.name),
  /** `{ type: "context", field, in: [...] }`: a context value is one of `in`. */
  context: (c, env) =>
    typeof c.field === "string" &&
    Array.isArray(c.in) &&
    c.in.includes(env.context[c.field]),
};

/** The kinds and conditions of one walkthrough. */
export class Registry {
  private kinds = new Map<string, StepKindDef>();
  private conditions = new Map<string, ConditionFn>();

  constructor() {
    for (const k of BUILT_IN_KINDS) this.kinds.set(k.kind, k);
    for (const [t, fn] of Object.entries(BUILT_IN_CONDITIONS)) {
      this.conditions.set(t, fn);
    }
  }

  /** Add a kind, or replace one (a built-in too). */
  registerStepKind(def: StepKindDef): void {
    this.kinds.set(def.kind, def);
  }

  /** Add a condition type, or replace one. */
  registerCondition(type: string, fn: ConditionFn): void {
    this.conditions.set(type, fn);
  }

  kind(kind: string): StepKindDef | undefined {
    return this.kinds.get(kind);
  }

  hasCondition(type: string): boolean {
    return (
      this.conditions.has(type) || ["all", "any", "not"].includes(type)
    );
  }

  /**
   * Whether `c` holds. `all`, `any` and `not` combine others
   * (`{ type: "all", of: [...] }`). An unknown type never holds.
   */
  check(c: Condition, env: Env): boolean {
    const of = Array.isArray(c.of) ? (c.of as Condition[]) : [];
    switch (c.type) {
      case "all":
        return of.every((x) => this.check(x, env));
      case "any":
        return of.some((x) => this.check(x, env));
      case "not":
        return !this.check(of[0] ?? { type: "never" }, env);
    }
    const fn = this.conditions.get(c.type);
    return fn ? fn(c, env) : false;
  }

  /** The step as it applies now: a `state` step becomes its form. */
  resolveStep(step: Step, env: Env): Step {
    let s = step;
    if (s.kind === "state" && "forms" in s && "by" in s) {
      const forms = s.forms as Record<string, Partial<Step>>;
      const value = String(env.context[s.by as string]);
      const form = forms[value] ?? forms.other;
      if (form) s = { ...s, ...form, id: step.id } as Step;
    }
    const def = this.kind(s.kind);
    return def?.resolve ? def.resolve(s, env) : s;
  }

  /** Whether the (resolved) step is done now. */
  isDone(step: Step, env: Env): boolean {
    const check = (c: Condition) => this.check(c, env);
    if (step.until && check(step.until)) return true;
    const def = this.kind(step.kind);
    return def?.isDone ? def.isDone(step, env, check) : false;
  }
}
