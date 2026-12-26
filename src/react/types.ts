import type { ComponentType, ReactNode } from "react";

import type { Placement } from "../core/placement.js";
import type { RowState } from "../core/tour.js";
import type { Step, Switches, Tour } from "../core/types.js";

/** Translate one of the library's keys (`wt.*`) or a host key. */
export type T = (key: string, values?: Record<string, unknown>) => string;

/** What a step card shows while the step is open. */
export type StepStatus =
  /** The control is lit. */
  | "ready"
  /** Looking for the control (the first seconds). */
  | "looking"
  /** The control is not on the page. */
  | "missing"
  /** The control is inside a closed menu: the holder is lit. */
  | "held";

export type StepCardProps = {
  tour: Tour;
  step: Step;
  index: number;
  total: number;
  title: string;
  /** The words, or the host's rich text (`richText` option). */
  body: ReactNode;
  status: StepStatus;
  /** What the card says while it waits for the person, or `null`. */
  waiting: string | null;
  /** The step passed its time limit. */
  slow: boolean;
  /**
   * What the card says once the step is slow: the step's own `slow` words,
   * or the library's "This takes longer than usual."
   */
  slowText: string;
  /** The person moves it on with Next. */
  manual: boolean;
  canBack: boolean;
  /** The tour changed since it was left: it started again. */
  restarted: boolean;
  placement: Placement;
  /** "Take me there", for a `go` step whose page is known. */
  onGo: (() => void) | null;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
  onSkipStep: () => void;
  /** "Stop", the way out of a slow or missing step: asks to leave. */
  onStop: () => void;
  /**
   * "Something wrong here?", and "Report a problem" on a slow or missing
   * step; `null` without a feedback sink.
   */
  onReport: (() => void) | null;
  t: T;
  titleId: string;
};

export type SpotlightProps = {
  rect: { top: number; left: number; width: number; height: number } | null;
  /** The control waits for a press: a pulse. */
  pulse: boolean;
};

export type ArrowProps = { placement: Placement };
export type ProgressProps = { index: number; total: number; t: T };

export type SkipConfirmProps = {
  tour: Tour;
  title: string;
  placement: Placement;
  onStay: () => void;
  onLeave: () => void;
  t: T;
  titleId: string;
};

export type DoneCardProps = {
  tour: Tour;
  title: string;
  /** What the person did. */
  body: string;
  placement: Placement;
  helpful: boolean | null;
  onRate: ((helpful: boolean) => void) | null;
  onTellMore: (() => void) | null;
  /** "Learn more", when the host gives the tour's help a link. */
  learnMore: string | null;
  next: { title: string; start: () => void } | null;
  onClose: () => void;
  t: T;
  titleId: string;
};

export type LauncherProps = {
  open: boolean;
  /** Some tour is still new: a dot. */
  dot: boolean;
  onClick: () => void;
  t: T;
  className?: string;
};

export type PanelRowProps = {
  tour: Tour;
  title: string;
  summary: string;
  state: RowState;
  /** Why it cannot start now, or `null`. */
  blocked: string | null;
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onFeedback: (() => void) | null;
  /**
   * "Mark as completed", for a tour that is not done; `null` (or absent)
   * when the option `markDone` is off or the tour is done.
   */
  onMarkDone?: (() => void) | null;
  /** "Mark as not completed", for a done tour (run or marked); `null` otherwise. */
  onUnmark?: (() => void) | null;
  t: T;
};

export type PanelProps = {
  open: boolean;
  onClose: () => void;
  query: string;
  onQuery: (q: string) => void;
  done: { done: number; total: number };
  /** "For this page", then each group with its heading. */
  sections: { id: string; heading: string; rows: ReactNode[] }[];
  empty: boolean;
  switches: ReactNode;
  t: T;
};

export type OfferCardProps = {
  tour: Tour;
  title: string;
  onStart: () => void;
  onLater: () => void;
  t: T;
};

export type SwitchesProps = {
  switches: Switches | null;
  onChange: (name: "offers" | "marks", on: boolean) => void;
  /** Which switches show; the marks switch is for hosts that mark new things. */
  show: ("offers" | "marks")[];
  t: T;
};

/** Every piece of the default UI, each replaceable through `components`. */
export type Components = {
  StepCard: ComponentType<StepCardProps>;
  Spotlight: ComponentType<SpotlightProps>;
  Arrow: ComponentType<ArrowProps>;
  Progress: ComponentType<ProgressProps>;
  SkipConfirm: ComponentType<SkipConfirmProps>;
  DoneCard: ComponentType<DoneCardProps>;
  Launcher: ComponentType<LauncherProps>;
  Panel: ComponentType<PanelProps>;
  PanelRow: ComponentType<PanelRowProps>;
  OfferCard: ComponentType<OfferCardProps>;
  Switches: ComponentType<SwitchesProps>;
};
