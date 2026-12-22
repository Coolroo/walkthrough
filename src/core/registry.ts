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
  /**
   * Every value a context field had since the step began, the value at
   * its start included: "the server was busy, and is running now".
   */
  seen(field: string): ReadonlySet<unknown>;
  /**
   * A step's own notes, kept until the next step (a field's first value,
   * when its value last changed). Empty when a step begins.
   */
  memo: Map<string, unknown>;
  /** Unix milliseconds. */
  now(): number;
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
  /**
   * The anchor is a field the person fills in (`choose`, `fill`). Such a
   * step never points at a sensitive field (a password, a key): the
   * walkthrough passes it and reports an error (`sensitive` in the config).
   */
  field?: boolean;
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

const FIELD = "input, select, textarea";
/** The marks a custom control (a listbox, a radio group, a switch) sets on what is picked. */
const PICKED =
  '[aria-selected="true"], [aria-checked="true"], [data-state="checked"], [data-state="on"]';

/** Whether `el` is an `<input>`, by its tag: no DOM globals needed. */
function isInput(el: Element): el is HTMLInputElement {
  return el.tagName === "INPUT";
}

/** A custom control that holds options. */
const CHOICES = '[role="listbox"], [role="radiogroup"]';

/**
 * A select drawn as a button (Radix's `Select.Trigger`, a headless
 * combobox): it shows its value, and marks "nothing picked" with
 * `data-placeholder`.
 */
const COMBO = '[role="combobox"]';

/** A combobox that is not a text input: a select drawn as a button. */
function isCombo(el: Element): boolean {
  return el.getAttribute("role") === "combobox" && el.tagName !== "INPUT";
}

/** The field an anchor names: the anchor itself, or the first inside it. */
export function fieldOf(el: Element | null): HTMLElement | null {
  if (!el) return null;
  if (el.matches(FIELD) || el.matches(PICKED) || isCombo(el)) {
    return el as HTMLElement;
  }
  return (
    el.querySelector<HTMLElement>(FIELD) ??
    ([...el.querySelectorAll<HTMLElement>(COMBO)].find(isCombo) ?? null) ??
    // A custom control: the anchor holds its options.
    (el.querySelector(PICKED) || el.matches(CHOICES) || el.querySelector(CHOICES)
      ? (el as HTMLElement)
      : null)
  );
}

/**
 * What the person put in the field the anchor names, as a string; `""`
 * when nothing; `null` when the anchor holds no field. A checkbox or radio
 * is `"on"` when ticked. A custom control's value is what it marks picked
 * (`aria-selected`, `aria-checked`, `data-state="checked"`), by its
 * `data-value`, `id` or words.
 */
export function fieldValue(el: Element | null): string | null {
  const field = fieldOf(el);
  if (!field) return null;
  if (isCombo(field)) {
    if (field.hasAttribute("data-placeholder")) return "";
    return field.getAttribute("data-value") ?? (field.textContent ?? "").trim();
  }
  if (field.matches(FIELD)) {
    const f = field as HTMLInputElement;
    if (isInput(f) && (f.type === "checkbox" || f.type === "radio")) {
      return f.checked ? "on" : "";
    }
    return f.value ?? "";
  }
  const picked = field.matches(PICKED)
    ? [field]
    : [...field.querySelectorAll(PICKED)];
  return picked
    .map((p) => p.getAttribute("data-value") ?? (p.id || (p.textContent ?? "").trim()))
    .join("\n");
}

/** Whether the field holds what its own rules ask for (`required`, `pattern`). */
function valid(el: Element | null): boolean {
  const field = fieldOf(el) as HTMLInputElement | null;
  return field?.validity?.valid ?? true;
}

/**
 * The default test for a sensitive field, which no step may point at: a
 * password, a one-time code, a card number. A host adds its own marks.
 */
export function defaultSensitive(el: Element): boolean {
  const field = fieldOf(el);
  if (!field || !isInput(field)) return false;
  const auto = (field.getAttribute("autocomplete") ?? "").split(/\s+/);
  return (
    field.type === "password" ||
    auto.some((a) =>
      ["current-password", "new-password", "one-time-code", "cc-number", "cc-csc"].includes(a),
    )
  );
}

function anchorOf(step: Step, env: Env): HTMLElement | null {
  return step.anchor ? env.anchors.find(step.anchor, step.key) : null;
}

/**
 * `choose`: a value is picked and valid; with `changed`, one other than
 * the field's value when the step began (or when it was first drawn).
 */
/** The anchor's value: the host's reader first, then `fieldValue`. */
function valueAt(el: HTMLElement | null, env: Env): string | null {
  const own = el ? env.anchors.readValue?.(el) : undefined;
  return own !== undefined ? own : fieldValue(el);
}

function chosen(step: Step, env: Env): boolean {
  const el = anchorOf(step, env);
  const value = valueAt(el, env);
  if (value === null) return false;
  if (!env.memo.has("first")) env.memo.set("first", value);
  if (value === "" || !valid(el)) return false;
  return !(step as { changed?: boolean }).changed || value !== env.memo.get("first");
}

/**
 * `fill`: the field is valid, not empty, and kept its value for `settle`
 * ms, so a person still typing is not moved on at the first letter.
 */
function filledIn(step: Step, env: Env): boolean {
  const el = anchorOf(step, env);
  const value = valueAt(el, env);
  if (typeof value !== "string" || value.trim() === "" || !valid(el)) return false;
  const settle = (step as { settle?: number }).settle ?? 800;
  if (env.memo.get("value") !== value) {
    env.memo.set("value", value);
    env.memo.set("since", env.now());
  }
  return env.now() - (env.memo.get("since") as number) >= settle;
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
    isDone: chosen,
    waiting: "wt.waitingChoose",
    field: true,
  },
  {
    kind: "fill",
    advance: "auto",
    isDone: filledIn,
    waiting: "wt.waitingFill",
    field: true,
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
  /**
   * `{ type: "context", field, in: [...], after?: [...] }`: a context value
   * is one of `in`; with `after`, only once the field was one of those
   * since the step began ("running again, after a restart").
   */
  context: (c, env) =>
    typeof c.field === "string" &&
    contextIn(env, c.field, c.in, c.after),
};

/**
 * Whether the context's `field` is one of `values` now, and, when `after`
 * is given, was one of `after` at some point since the step began. For a
 * host condition over its own context field.
 */
export function contextIn(
  env: Env,
  field: string,
  values: unknown,
  after?: unknown,
): boolean {
  if (!Array.isArray(values) || !values.includes(env.context[field])) return false;
  if (after === undefined) return true;
  if (!Array.isArray(after)) return false;
  const seen = env.seen(field);
  return after.some((a) => seen.has(a));
}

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

  /**
   * Which form a `state` step takes now: the context value it is picked
   * by, `"other"`, or `null` (not a state step, or no form fits).
   */
  formOf(step: Step, env: Env): string | null {
    if (step.kind !== "state" || !("forms" in step) || !("by" in step)) return null;
    const forms = step.forms as Record<string, unknown>;
    const value = String(env.context[step.by as string]);
    return value in forms ? value : "other" in forms ? "other" : null;
  }

  /** The step as it applies now: a `state` step becomes its form. */
  resolveStep(step: Step, env: Env): Step {
    let s = step;
    const name = this.formOf(step, env);
    if (name !== null) {
      const forms = (step as { forms: Record<string, Partial<Step>> }).forms;
      s = { ...s, ...forms[name], id: step.id } as Step;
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
