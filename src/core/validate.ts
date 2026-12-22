/**
 * Tours as data: the checks a tour document passes before a walkthrough
 * uses it. A document from a file, a bucket or a database is JSON a person
 * wrote, so it is checked as untrusted input: its shape, the kinds and
 * conditions it names, the anchors (when the host gives its registry), its
 * words in each locale, the rich-text tags in them, and its version.
 *
 * A check never throws: it returns the problems, so a source can drop a
 * bad tour, report it, and keep the others.
 */
import { lookupMessage } from "./messages.js";
import { BUILT_IN_CONDITIONS, BUILT_IN_KINDS } from "./registry.js";
import type { Step, Text, Tour } from "./types.js";

/** One problem in a tour document. */
export type TourProblem = {
  /** A stable code: `shape`, `kind`, `condition`, `anchor`, `words`, `tag`, `version`. */
  code: "shape" | "kind" | "condition" | "anchor" | "words" | "tag" | "version";
  /** Where, as a JSON path: `steps[2].until.type`. */
  path: string;
  /** What is wrong, in English, for a developer or a log. */
  message: string;
};

export type ValidateResult =
  | { ok: true; tour: Tour; problems: [] }
  | { ok: false; tour: null; problems: TourProblem[] };

/** A set of names, or a test for one. */
export type NameSet = Iterable<string> | ((name: string) => boolean);

export type ValidateOptions = {
  /**
   * The host's own step kinds (the built-in ones are always known). Not
   * given: kinds are not checked, as a source that does not know the
   * host's registry cannot.
   */
  kinds?: NameSet;
  /** The host's own condition types; not given: not checked. */
  conditions?: NameSet;
  /** The host's anchor registry; not given: anchors are not checked. */
  anchors?: NameSet;
  /**
   * Locales whose words a document with `messages` must hold for every
   * key it names. Each locale a document declares must be complete too.
   */
  locales?: readonly string[];
  /**
   * Keys the host resolves itself (its catalogue), which a document may
   * name without holding them. Default: a document with no `messages`
   * names host keys only, and they are not checked.
   */
  hostKey?: (key: string) => boolean;
  /** The tags rich text may hold. Default {@link TEXT_TAGS}. */
  tags?: readonly string[];
  /**
   * The copy of this tour in use until now. A tour whose steps changed
   * needs a higher version (saved progress starts again), and a version
   * never goes down.
   */
  previous?: Tour | null;
};

/** The rich-text tags a tour's words may hold; never HTML, never a link. */
export const TEXT_TAGS = ["b", "i", "code", "kbd"] as const;

/** Ids: lowercase letters, digits and `-`, 1 to 64. */
export const TOUR_ID = /^[a-z0-9-]{1,64}$/;

/** The highest version a tour may have. */
export const MAX_VERSION = 1_000_000;

const COMBINERS = ["all", "any", "not"];

function has(set: NameSet | undefined, name: string): boolean {
  if (!set) return true;
  if (typeof set === "function") return set(name);
  if (set instanceof Set) return set.has(name);
  for (const n of set) if (n === name) return true;
  return false;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Check a tour document; see the module's comment for what is checked. */
export function validateTour(doc: unknown, opts: ValidateOptions = {}): ValidateResult {
  const problems: TourProblem[] = [];
  const add = (code: TourProblem["code"], path: string, message: string) =>
    problems.push({ code, path, message });

  if (!isObject(doc)) {
    add("shape", "", "a tour is a JSON object");
    return { ok: false, tour: null, problems };
  }
  if (typeof doc.id !== "string" || !TOUR_ID.test(doc.id)) {
    add("shape", "id", "id: lowercase letters, digits and -, 1 to 64");
  }
  const version = doc.version;
  if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > MAX_VERSION) {
    add("version", "version", `version: a whole number from 1 to ${MAX_VERSION}`);
  }
  for (const f of ["group", "page", "help"]) {
    if (doc[f] !== undefined && typeof doc[f] !== "string") add("shape", f, `${f}: a string`);
  }
  if (doc.minutes !== undefined && !(typeof doc.minutes === "number" && doc.minutes > 0)) {
    add("shape", "minutes", "minutes: a number above 0");
  }
  if (doc.needs !== undefined &&
      !(Array.isArray(doc.needs) && doc.needs.every((n) => typeof n === "string"))) {
    add("shape", "needs", "needs: a list of strings");
  }

  const texts: { path: string; text: unknown }[] = [];
  if (doc.title === undefined) add("shape", "title", "title: missing");
  for (const f of ["title", "summary", "done"]) {
    if (doc[f] !== undefined) texts.push({ path: f, text: doc[f] });
  }

  const kinds = opts.kinds;
  const knownKind = (k: string) =>
    BUILT_IN_KINDS.some((d) => d.kind === k) || (kinds ? has(kinds, k) : true);
  const conditions = opts.conditions;
  const knownCondition = (t: string) =>
    t in BUILT_IN_CONDITIONS || COMBINERS.includes(t) ||
    (conditions ? has(conditions, t) : true);

  const anchor = (path: string, value: unknown) => {
    if (value === undefined) return;
    if (typeof value !== "string" || value === "") {
      add("shape", path, "anchor: a string");
    } else if (opts.anchors && !has(opts.anchors, value)) {
      add("anchor", path, `unknown anchor "${value}"`);
    }
  };

  const condition = (path: string, c: unknown, depth = 0): void => {
    if (!isObject(c) || typeof c.type !== "string") {
      add("shape", path, "a condition is an object with a type");
      return;
    }
    if (depth > 16) {
      add("shape", path, "conditions nest too deep");
      return;
    }
    if (!knownCondition(c.type)) add("condition", `${path}.type`, `unknown condition "${c.type}"`);
    if (COMBINERS.includes(c.type)) {
      if (!Array.isArray(c.of) || c.of.length === 0) {
        add("shape", `${path}.of`, `${c.type}: a list of conditions`);
      } else {
        c.of.forEach((x, i) => condition(`${path}.of[${i}]`, x, depth + 1));
      }
    }
    if ("anchor" in c) anchor(`${path}.anchor`, c.anchor);
  };

  /** A step, or one form of a `state` step (no id, no forms of its own). */
  const stepBody = (path: string, s: Record<string, unknown>, form: boolean) => {
    if (typeof s.kind !== "string") {
      add("shape", `${path}.kind`, "kind: a string");
      return;
    }
    if (!knownKind(s.kind)) add("kind", `${path}.kind`, `unknown kind "${s.kind}"`);
    anchor(`${path}.anchor`, s.anchor);
    if (s.key !== undefined && typeof s.key !== "string") add("shape", `${path}.key`, "key: a string");
    if (s.until !== undefined) condition(`${path}.until`, s.until);
    if (s.timeout !== undefined && !(typeof s.timeout === "number" && s.timeout > 0)) {
      add("shape", `${path}.timeout`, "timeout: seconds above 0");
    }
    for (const f of ["title", "body", "slow"]) {
      if (s[f] !== undefined) texts.push({ path: `${path}.${f}`, text: s[f] });
    }
    if (s.kind === "go" && typeof s.route !== "string") {
      add("shape", `${path}.route`, "a go step has a route");
    }
    if (s.kind === "wait" && s.until === undefined) {
      add("shape", `${path}.until`, "a wait step has a condition");
    }
    if (["click", "choose", "fill"].includes(s.kind) && typeof s.anchor !== "string" && !form) {
      add("shape", `${path}.anchor`, `a ${s.kind} step has an anchor`);
    }
    if (s.kind === "state") {
      if (form) {
        add("shape", `${path}.kind`, "a form of a state step is not a state step");
        return;
      }
      if (typeof s.by !== "string") add("shape", `${path}.by`, "a state step has by");
      if (!isObject(s.forms) || Object.keys(s.forms).length === 0) {
        add("shape", `${path}.forms`, "a state step has forms");
      } else {
        for (const [name, f] of Object.entries(s.forms)) {
          if (!isObject(f)) add("shape", `${path}.forms.${name}`, "a form is an object");
          else stepBody(`${path}.forms.${name}`, f, true);
        }
      }
    }
  };

  if (!Array.isArray(doc.steps) || doc.steps.length === 0) {
    add("shape", "steps", "steps: a list with at least one step");
  } else {
    const seen = new Set<string>();
    doc.steps.forEach((s, i) => {
      const path = `steps[${i}]`;
      if (!isObject(s)) {
        add("shape", path, "a step is an object");
        return;
      }
      if (typeof s.id !== "string" || !TOUR_ID.test(s.id)) {
        add("shape", `${path}.id`, "id: lowercase letters, digits and -, 1 to 64");
      } else if (seen.has(s.id)) {
        add("shape", `${path}.id`, `step id "${s.id}" twice`);
      } else {
        seen.add(s.id);
      }
      stepBody(path, s, false);
    });
  }

  // Words: every key a text names, in every locale it must be in.
  const own = doc.messages;
  if (own !== undefined && !isObject(own)) add("shape", "messages", "messages: an object per locale");
  const declared = isObject(own) ? Object.keys(own) : [];
  const required = [...new Set([...(opts.locales ?? []), ...declared])];
  const tags = opts.tags ?? TEXT_TAGS;
  const checkTags = (path: string, pattern: string) => {
    for (const m of pattern.matchAll(/<\/?([a-zA-Z][\w-]*)[^>]*>/g)) {
      if (!tags.includes(m[1]!)) add("tag", path, `tag <${m[1]}> is not allowed in words`);
    }
    if (!balanced(pattern)) add("words", path, "braces do not match");
  };
  for (const { path, text } of texts) {
    if (typeof text === "string") {
      checkTags(path, text);
      continue;
    }
    if (!isObject(text)) {
      add("shape", path, "text: a string, { key }, or { locales }");
      continue;
    }
    if (typeof text.key === "string") {
      const hostOwned = opts.hostKey?.(text.key) ?? !isObject(own);
      if (hostOwned) continue;
      for (const loc of required) {
        const pattern = isObject(own) ? lookupMessage(own[loc], text.key) : undefined;
        if (pattern === undefined) {
          add("words", path, `"${text.key}" has no words in ${loc}`);
        } else {
          checkTags(`messages.${loc}.${text.key}`, pattern);
        }
      }
    } else if (isObject(text.locales)) {
      for (const loc of opts.locales ?? []) {
        if (typeof text.locales[loc] !== "string") add("words", path, `no words in ${loc}`);
      }
      for (const [loc, p] of Object.entries(text.locales)) {
        if (typeof p !== "string") add("shape", `${path}.locales.${loc}`, "words: a string");
        else checkTags(`${path}.locales.${loc}`, p);
      }
    } else {
      add("shape", path, "text: a string, { key }, or { locales }");
    }
  }
  for (const loc of opts.locales ?? []) {
    if (isObject(own) && !isObject(own[loc])) add("words", `messages.${loc}`, `no words in ${loc}`);
  }

  // Version: a changed tour is a new version, and versions never go down.
  const prev = opts.previous;
  if (prev && typeof version === "number") {
    if (version < prev.version) {
      add("version", "version", `version ${version} is below the ${prev.version} in use`);
    } else if (version === prev.version &&
               JSON.stringify(doc.steps) !== JSON.stringify(prev.steps)) {
      add("version", "version", `the steps changed: raise the version above ${prev.version}`);
    }
  }

  return problems.length === 0
    ? { ok: true, tour: doc as unknown as Tour, problems: [] }
    : { ok: false, tour: null, problems };
}

/** Whether every `{` has its `}` (ICU arguments, plurals and selects). */
function balanced(pattern: string): boolean {
  let depth = 0;
  for (const c of pattern) {
    if (c === "{") depth++;
    if (c === "}" && --depth < 0) return false;
  }
  return depth === 0;
}

/** Every key a tour's texts name, for a host's own checks (translators, coverage). */
export function textKeys(tour: Pick<Tour, "title" | "summary" | "done" | "steps">): string[] {
  const keys = new Set<string>();
  const add = (t: Text | undefined) => {
    if (t && typeof t === "object" && "key" in t) keys.add(t.key);
  };
  add(tour.title);
  add(tour.summary);
  add(tour.done);
  const step = (s: Partial<Step> & Record<string, unknown>) => {
    add(s.title);
    add(s.body);
    add(s.slow);
    if (isObject(s.forms)) {
      for (const f of Object.values(s.forms)) step(f as Record<string, unknown>);
    }
  };
  for (const s of tour.steps) step(s as Partial<Step> & Record<string, unknown>);
  return [...keys];
}
