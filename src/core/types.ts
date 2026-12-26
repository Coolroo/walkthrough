/**
 * The tour model: what a tutorial is, as data. Framework-free.
 *
 * A tour is a list of steps in order (no branches). Each step points at a
 * control by an anchor id, never by a CSS selector or its words, and says
 * how it goes on: its kind. Kinds and conditions are registries the host
 * extends (`registry.ts`).
 */
import type { TourMessages } from "./messages.js";

/**
 * Text a person reads: a message key with its values, resolved by the
 * host's `Messages` adapter; the words per language; or text the host
 * already put in the reader's language.
 */
export type Text =
  | string
  | { key: string; values?: Record<string, unknown> }
  /** The words per language (`{ en: "...", fr: "..." }`), ICU like a key's. */
  | { locales: Record<string, string>; values?: Record<string, unknown> };

/** A condition: a registered type and its own fields (`conditions.ts`). */
export type Condition = { readonly type: string; readonly [field: string]: unknown };

/** What every step has. A kind adds its own fields. */
export type StepBase = {
  /** Unique in its tour: lowercase letters, digits and `-`. */
  id: string;
  /** The kind, from the step-kind registry. */
  kind: string;
  /** The control lit for this step. None: the card shows in the middle. */
  anchor?: string;
  /** Which of several anchors with that id (a tab's slug, a row's id). */
  key?: string;
  title?: Text;
  body?: Text;
  /** A condition that ends the step early, whatever its kind. */
  until?: Condition;
  /** Seconds before the step says it takes longer than usual. */
  timeout?: number;
  /**
   * What the card says once the step passes its `timeout`, in place of the
   * library's "This takes longer than usual." (`wt.slow`). It gets the same
   * values as the title and body.
   */
  slow?: Text;
};

/** Built-in kinds and their fields. A host's kinds are `StepBase` plus its own. */
export type ShowStep = StepBase & { kind: "show" };
export type ClickStep = StepBase & { kind: "click"; anchor: string };
export type GoStep = StepBase & { kind: "go"; route: string };
export type WaitStep = StepBase & { kind: "wait"; until: Condition };
/**
 * The person chooses a value in the field; the tour never chooses. With
 * `changed`, the step waits for a value other than the one the field had
 * when the step began (a list with one entry picked already).
 */
export type ChooseStep = StepBase & {
  kind: "choose";
  anchor: string;
  changed?: boolean;
};
/**
 * The person types in the field; the tour never types. The step goes on
 * once the field is valid, not empty, and has kept its value for `settle`
 * milliseconds (default 800), so it does not move on at the first letter.
 */
export type FillStep = StepBase & {
  kind: "fill";
  anchor: string;
  settle?: number;
};
/**
 * One of several forms, picked by a value of the host's context: `by`
 * names the context field, `forms` maps its values (and `other`) to the
 * step that applies.
 */
export type StateStep = StepBase & {
  kind: "state";
  by: string;
  forms: Readonly<Record<string, Omit<Step, "id" | "kind"> & { kind: string }>>;
};
/** A last card: what the person did. */
export type DoneStep = StepBase & { kind: "done" };

export type Step =
  | ShowStep
  | ClickStep
  | GoStep
  | WaitStep
  | ChooseStep
  | FillStep
  | StateStep
  | DoneStep
  | (StepBase & Record<string, unknown>);

export type Tour = {
  /** Lowercase letters, digits and `-`; never changes. */
  id: string;
  /** A new version starts saved progress again: its steps are new. */
  version: number;
  title: Text;
  summary?: Text;
  /** What the done card says the person did. */
  done?: Text;
  /** A group for the panel, such as `getting-started`. */
  group?: string;
  /** Minutes it takes, for the panel. */
  minutes?: number;
  /** The page it is for: "For this page", and where it is offered. */
  page?: string;
  /** Route parameters it needs to run (`server`): see `params` in the config. */
  needs?: readonly string[];
  /** A help article for "Learn more". */
  help?: string;
  /** Who may see it, read by the host's {@link Audience}. */
  audience?: unknown;
  steps: readonly Step[];
  /**
   * The tour's own words, per locale (`{ en: { "steps.open.title": "…" },
   * "fr-CA": { … } }`): a `{ key }` text resolves here first, then through
   * the host's messages. A tour loaded as data carries its words this way.
   */
  messages?: TourMessages;
};

/** Where a person is in one tour, as the progress store keeps it. */
export type TourStatus = "started" | "done" | "skipped" | "declined";

export type TourProgress = {
  id: string;
  version: number;
  status: TourStatus;
  /** The step's id. */
  step: string | null;
  /** The answer to "Was this helpful?". */
  helpful: boolean | null;
  /**
   * The person marked it as completed without running it ("Mark as
   * completed"); `status` is then `done`. Absent on a row an older version
   * wrote, and on a tour the person ran.
   */
  marked?: boolean;
  /** Unix seconds of the last write. */
  at: number;
};

/** The person's switches. */
export type Switches = {
  /** Offer a tutorial on a page opened for the first time. */
  offers: boolean;
  /** Mark what is new. */
  marks: boolean;
};

/** Everything the progress store holds for one person. */
export type ProgressSnapshot = {
  tours: TourProgress[];
  switches: Switches;
};

/**
 * One write to the progress store: a tour's row, a switch, or both; or
 * `remove`, a tour's id whose row goes ("Mark as not completed"). A store
 * that writes changes itself, not through `applyChange`, removes that row.
 */
export type ProgressChange = {
  tour?: Omit<TourProgress, "at">;
  switches?: Partial<Switches>;
  remove?: string;
};

/** The tour on screen, as the active-step store keeps it for a reload. */
export type ActiveRun = {
  tour: string;
  version: number;
  /** The step's index. */
  step: number;
  /** Route parameters the run started with (`{ server: "..." }`). */
  params: Record<string, string>;
};
