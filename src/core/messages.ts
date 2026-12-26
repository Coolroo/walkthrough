/**
 * Words. Every string a person reads, the library's own and a tour's, is
 * made by the host's {@link Messages} adapter from a key and its values:
 * no sentence is glued together in code. The library ships its own words
 * in English (`DEFAULT_MESSAGES`, keys `wt.*`); a host gives them in its
 * languages through its i18n, or lets the English stand.
 */
import type { Text } from "./types.js";

/** Every word a person reads, through the host's i18n. */
export interface Messages {
  /** The words of `key` with `values`. */
  t(key: string, values?: Record<string, unknown>): string;
  /**
   * Whether the host has words for `key`. For a `wt.*` key it does not
   * have, the library's English is used. Default: it has every key.
   */
  has?(key: string): boolean;
  /** The language now (a BCP 47 tag), for numbers and plurals. */
  locale?(): string;
  /** The writing direction; default the document's. */
  dir?(): "ltr" | "rtl";
}

/** The library's own words, in English: the catalogue a host translates. */
export const DEFAULT_MESSAGES = {
  "wt.next": "Next",
  "wt.back": "Back",
  "wt.done": "Done",
  "wt.close": "Close",
  "wt.skip": "Skip tutorial",
  "wt.skipStep": "Skip this step",
  "wt.stepOf": "Step {n, number} of {total, number}",
  "wt.takeMeThere": "Take me there",
  "wt.waitingClick": "Waiting for you to press it.",
  "wt.waitingChoose": "Waiting for your choice.",
  "wt.waitingFill": "Waiting for you to fill it in.",
  "wt.waiting": "Waiting…",
  "wt.slow": "This takes longer than usual.",
  "wt.stop": "Stop",
  "wt.reportProblem": "Report a problem",
  "wt.looking": "Looking for this part of the page…",
  "wt.missing": "This part of the page is not here now",
  "wt.missingBody":
    "The tutorial looked for the part for “{step}” and can not find it. Skip this step, or stop the tutorial.",
  "wt.heldTitle": "Open the menu",
  "wt.held": "It is in this menu: open it first.",
  "wt.heldNext": "Then: {step}",
  "wt.restarted": "This tutorial changed since you left it, so it starts again.",
  "wt.skipTitle": "Leave this tutorial?",
  "wt.skipBody": "You can replay it any time from Tutorials.",
  "wt.stay": "Stay",
  "wt.leave": "Leave",
  "wt.doneTitle": "You finished {title}",
  "wt.helpful": "Was this helpful?",
  "wt.yes": "Yes",
  "wt.no": "No",
  "wt.thanks": "Thank you.",
  "wt.tellMore": "Tell us more",
  "wt.wrong": "Something wrong here?",
  "wt.learnMore": "Learn more",
  "wt.nextTutorial": "Next: {title}",
  "wt.launcher": "Tutorials",
  "wt.panelTitle": "Tutorials",
  "wt.doneOf": "{done, number} of {total, number} done",
  "wt.search": "Find a tutorial",
  "wt.noMatch": "No tutorial matches.",
  "wt.forPage": "For this page",
  "wt.start": "Start",
  "wt.resume": "Resume",
  "wt.startOver": "Start over",
  "wt.replay": "Replay",
  "wt.rowNew":
    "{minutes, plural, one {# min} other {# min}} · {steps, plural, one {# step} other {# steps}}",
  "wt.rowStarted": "Step {n, number} of {total, number}",
  "wt.rowDone": "Done",
  "wt.rowSkipped": "Skipped",
  "wt.markDone": "Mark as completed",
  "wt.unmark": "Mark as not completed",
  "wt.rowMarked": "Marked as completed",
  "wt.feedback": "Feedback",
  "wt.offersSwitch": "Offer a tutorial on a page I open for the first time",
  "wt.marksSwitch": "Mark what's new",
  "wt.offerTitle": "New here?",
  "wt.offerBody":
    "{minutes, plural, one {A #-minute tutorial} other {A #-minute tutorial}}: {title}.",
  "wt.offerStart": "Start tutorial",
  "wt.offerLater": "Not now",
} as const;

export type MessageKey = keyof typeof DEFAULT_MESSAGES;

// ------------------------------------------------------------ formatting

/** The end of a `{...}` group that opens at `i`, braces counted. */
function closeOf(s: string, i: number): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return j;
  }
  return s.length - 1;
}

/** `one {…} other {…}` as a map. */
function options(s: string): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (i < s.length) {
    const m = /^\s*(=?[\w-]+)\s*\{/.exec(s.slice(i));
    if (!m) break;
    const open = i + m[0].length - 1;
    const close = closeOf(s, open);
    out.set(m[1]!, s.slice(open + 1, close));
    i = close + 1;
  }
  return out;
}

/**
 * An ICU message with `values`: `{name}`, `{n, number}`, `{n, plural, one
 * {# item} other {# items}}` (with `=0` and `#`), and `{x, select, a {…}
 * other {…}}`. Enough for the library's own words and simple tours; a
 * host with a full ICU library uses it in its adapter instead.
 */
export function formatMessage(
  pattern: string,
  values: Record<string, unknown> = {},
  locale = "en",
): string {
  const num = (v: unknown) => new Intl.NumberFormat(locale).format(Number(v));
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i]!;
    if (c !== "{") {
      out += c;
      i++;
      continue;
    }
    const close = closeOf(pattern, i);
    const inner = pattern.slice(i + 1, close);
    const [name = "", type, ...rest] = inner.split(",");
    const key = name.trim();
    const value = values[key];
    const kind = type?.trim();
    if (!kind) {
      out += value === undefined ? `{${key}}` : String(value);
    } else if (kind === "number") {
      out += num(value);
    } else if (kind === "plural" || kind === "select") {
      const opts = options(rest.join(","));
      let chosen: string | undefined;
      if (kind === "plural") {
        const n = Number(value);
        chosen =
          opts.get(`=${n}`) ??
          opts.get(new Intl.PluralRules(locale).select(n)) ??
          opts.get("other");
        chosen = chosen?.replace(/#/g, num(n));
      } else {
        chosen = opts.get(String(value)) ?? opts.get("other");
      }
      out += formatMessage(chosen ?? "", values, locale);
    } else {
      out += value === undefined ? "" : String(value);
    }
    i = close + 1;
  }
  return out;
}

// --------------------------------------------------------------- adapters

/**
 * A plain map of words per key (one language), formatted with
 * {@link formatMessage}. Keys it lacks fall back to the library's English.
 */
export function fromMap(
  words: Record<string, string>,
  opts: { locale?: string; dir?: "ltr" | "rtl" } = {},
): Messages {
  const locale = opts.locale ?? "en";
  return {
    t: (key, values) =>
      formatMessage(
        words[key] ?? (DEFAULT_MESSAGES as Record<string, string>)[key] ?? key,
        values,
        locale,
      ),
    has: (key) => key in words || key in DEFAULT_MESSAGES,
    locale: () => locale,
    dir: opts.dir ? () => opts.dir! : undefined,
  };
}

/** The default: the library's English. */
export function defaultMessages(): Messages {
  return fromMap({});
}

/**
 * An i18next instance (`i18n.t`, `i18n.exists`, `i18n.language`), with the
 * library's keys under `ns` if given. Its ICU plugin formats plurals.
 */
export function fromI18next(
  i18n: {
    t: (key: string, values?: Record<string, unknown>) => string;
    exists: (key: string) => boolean;
    language: string;
    dir?: (lng?: string) => "ltr" | "rtl";
  },
): Messages {
  return {
    t: (key, values) => i18n.t(key, values),
    has: (key) => i18n.exists(key),
    locale: () => i18n.language,
    dir: i18n.dir ? () => i18n.dir!(i18n.language) : undefined,
  };
}

/**
 * next-intl's or FormatJS's translator (`useTranslations()` without a
 * namespace: `t(key, values)`, `t.has(key)`). `prefix` maps the library's
 * `wt.x` keys to the host's, such as `tutorials.ui.x`.
 */
export function fromNextIntl(
  t: ((key: string, values?: Record<string, unknown>) => string) & {
    has?: (key: string) => boolean;
  },
  opts: { locale: string; prefix?: string; dir?: "ltr" | "rtl" },
): Messages {
  const map = (key: string) =>
    opts.prefix && key.startsWith("wt.") ? `${opts.prefix}${key.slice(3)}` : key;
  return {
    t: (key, values) => t(map(key), values as Record<string, unknown>),
    has: (key) => (t.has ? t.has(map(key)) : true),
    locale: () => opts.locale,
    dir: opts.dir ? () => opts.dir! : undefined,
  };
}

// ---------------------------------------------------------------- reading

/**
 * Words of one of the library's keys: the host's when it has them, else
 * the shipped English, formatted in the host's locale.
 */
export function uiText(
  messages: Messages,
  key: string,
  values?: Record<string, unknown>,
): string {
  if (messages.has && !messages.has(key)) {
    const fallback = (DEFAULT_MESSAGES as Record<string, string>)[key];
    if (fallback !== undefined) {
      return formatMessage(fallback, values, messages.locale?.() ?? "en");
    }
  }
  return messages.t(key, values);
}

/**
 * The words of `text`: a key through the host's messages (with `extra`
 * values added to its own), the language's entry of a per-locale object,
 * or a host's plain text.
 */
export function textOf(
  messages: Messages,
  text: Text | undefined,
  extra?: Record<string, unknown>,
  own?: TourMessages,
): string {
  if (text === undefined) return "";
  if (typeof text === "string") return text;
  const locale = messages.locale?.() ?? "en";
  if ("locales" in text) {
    const pattern = pickLocale(text.locales, locale) ?? "";
    return formatMessage(pattern, { ...extra, ...text.values }, locale);
  }
  // A tour document's own words first: a data tour needs no host keys.
  const mine = own ? pickLocale(own, locale, text.key) : undefined;
  if (mine !== undefined) {
    return formatMessage(mine, { ...extra, ...text.values }, locale);
  }
  return messages.t(text.key, { ...extra, ...text.values });
}

/** A tour document's own words: per locale, a key's ICU pattern. */
export type TourMessages = Readonly<Record<string, MessageTree>>;

/**
 * One locale's words in a tour document: a key's ICU pattern, flat
 * (`"steps.open.title": "…"`) or nested (`{ steps: { open: { title: "…" } } }`).
 */
export type MessageTree = { readonly [key: string]: string | MessageTree };

/** The pattern at `key` in one locale's words: the flat key, else the dotted path. */
export function lookupMessage(tree: unknown, key: string): string | undefined {
  if (!tree || typeof tree !== "object") return undefined;
  const flat = (tree as Record<string, unknown>)[key];
  if (typeof flat === "string") return flat;
  let node: unknown = tree;
  for (const part of key.split(".")) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/**
 * The pattern for `locale`: the exact tag, then its language (`fr` for
 * `fr-CA`), then English, then the first given. With `key`, `table` is
 * per locale, and the pattern is that key's.
 */
function pickLocale(
  table: Readonly<Record<string, unknown>>,
  locale: string,
  key?: string,
): string | undefined {
  const lang = locale.split("-")[0]!;
  const tags = [locale, lang, "en", ...Object.keys(table)];
  for (const tag of tags) {
    const entry = table[tag];
    const value = key === undefined ? entry : lookupMessage(entry, key);
    if (typeof value === "string") return value;
  }
  return undefined;
}

/** The writing direction: the host's, else the document's, else `ltr`. */
export function dirOf(messages: Messages): "ltr" | "rtl" {
  const d =
    messages.dir?.() ??
    (typeof document !== "undefined" ? document.documentElement.dir : "");
  return d === "rtl" ? "rtl" : "ltr";
}

/**
 * Whether `text` holds `term`, compared as the locale reads it, case and
 * accents ignored (`Intl.Collator`, sensitivity `base`).
 */
export function containsText(text: string, term: string, locale = "en"): boolean {
  const c = new Intl.Collator(locale, { sensitivity: "base", usage: "search" });
  const n = term.length;
  if (n === 0) return true;
  for (let i = 0; i + n <= text.length; i++) {
    if (c.compare(text.slice(i, i + n), term) === 0) return true;
  }
  return false;
}
