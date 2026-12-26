"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import type { Dock, CardStyle } from "../core/placement.js";
import {
  createWalkthrough,
  type Current,
  type Walkthrough,
  type WalkthroughConfig,
  type WalkthroughState,
} from "../core/machine.js";
import { dirOf } from "../core/messages.js";
import type { TourSource } from "../core/sources.js";
import type { Text, Tour } from "../core/types.js";
import { DEFAULT_COMPONENTS } from "./parts.js";
import { themeStyle, type Theme } from "./theme.js";
import type { Components, T } from "./types.js";

export type WalkthroughOptions = {
  /** Beside the control with an arrow (default), or docked at an edge. */
  cardStyle: CardStyle;
  /** Where a docked card sits on a wide screen. */
  dock: Dock;
  /** Below this width (px) the card docks at the bottom. Default 768. */
  phoneBreakpoint: number;
  /** Milliseconds to look for a control before saying it is missing. */
  missingAfter: number;
  /** How often the open step is checked against the page, ms. */
  pollEvery: number;
  /** Values every step's title and body receive (`{ phase }`). */
  stepValues?: (current: Current) => Record<string, unknown>;
  /**
   * A group's heading in the panel; default the group's id. `tour` is the
   * group's first tour: a `{ key }` text resolves in its own words first,
   * so a tour from a source can name its group.
   */
  groupText?: (group: string, tour: Tour | undefined) => Text;
  /** The groups' order; groups not named come after, in tour order. */
  groupOrder?: string[];
  /** The link "Learn more" opens for a tour's `help`, or `null`. */
  helpHref?: (tour: Tour) => string | null;
  /** Which switches the panel shows. Default both. */
  switches: ("offers" | "marks")[];
  /**
   * "Mark as completed" on each tour that is not done, and "Mark as not
   * completed" on each done one, in the panel. Default `true`; `false`
   * hides both (the walkthrough's `markDone` and `unmark` still work).
   */
  markDone: boolean;
  /**
   * Rich text for a step's body: the host turns the text into nodes, never
   * HTML strings. Default: the words with the small tag set drawn
   * (`<b>`, `<i>`, `<code>`, `<kbd>`; `renderRich`), anything else as text.
   */
  richText?: (text: Text, values: Record<string, unknown>, tour: Tour) => ReactNode;
};

const DEFAULTS: WalkthroughOptions = {
  cardStyle: "beside",
  dock: "bottom-right",
  phoneBreakpoint: 768,
  missingAfter: 8000,
  pollEvery: 250,
  switches: ["offers", "marks"],
  markDone: true,
};

type Ctx = {
  wt: Walkthrough;
  components: Components;
  options: WalkthroughOptions;
  /** Props for each part's root element: classes, theme, mode. */
  root: {
    className: string;
    style: CSSProperties;
    "data-wt-mode": string;
    dir: "ltr" | "rtl";
  };
};

const WalkthroughContext = createContext<Ctx | null>(null);

export type ProviderProps = {
  /** A walkthrough made with `createWalkthrough`, or a config to make one. */
  walkthrough?: Walkthrough;
  config?: WalkthroughConfig;
  /**
   * Where the tours come from at run time, in place of (or as well as) a
   * static list: `httpSource(...)`, `mergeSources([...])`, your own. Keep
   * it stable (made once, or memoized): a new source loads the tours again.
   */
  source?: TourSource;
  /** Token values (`--wt-*`); any CSS value, such as `var(--brand)`. */
  theme?: Theme;
  /** `light`, `dark`, or `auto` (the system's). Default `auto`. */
  mode?: "light" | "dark" | "auto";
  /** No default styles: only the `wt-*` classes, for your own CSS. */
  unstyled?: boolean;
  /** A class on every part's root. */
  className?: string;
  /** Replace any piece of the UI. */
  components?: Partial<Components>;
  options?: Partial<WalkthroughOptions>;
  children?: ReactNode;
};

/** Gives every part below the walkthrough, its UI pieces and its options. */
export function WalkthroughProvider(props: ProviderProps) {
  const [made] = useState(
    () => props.walkthrough ?? createWalkthrough(props.config ?? { tours: [] }),
  );
  const wt = props.walkthrough ?? made;
  // A source given here is the walkthrough's from now on (before its first load).
  useEffect(() => {
    if (props.source) void wt.setSource(props.source);
  }, [wt, props.source]);
  useEffect(() => {
    void wt.load();
  }, [wt]);
  // The language can change at run time: the direction follows it.
  useSyncExternalStore(wt.subscribe, wt.getState, wt.getState);
  const dir = dirOf(wt.messages);
  const value = useMemo<Ctx>(
    () => ({
      wt,
      components: { ...DEFAULT_COMPONENTS, ...props.components },
      options: { ...DEFAULTS, ...props.options },
      root: {
        className: [
          "wt-root",
          props.unstyled ? null : "wt-styled",
          props.className,
        ]
          .filter(Boolean)
          .join(" "),
        style: themeStyle(props.theme) as CSSProperties,
        "data-wt-mode": props.mode ?? "auto",
        dir,
      },
    }),
    [wt, props.components, props.options, props.unstyled, props.className, props.theme, props.mode, dir],
  );
  return (
    <WalkthroughContext.Provider value={value}>
      {props.children}
    </WalkthroughContext.Provider>
  );
}

/** The provider's walkthrough, pieces and options. */
export function useWalkthroughContext(): Ctx {
  const ctx = useContext(WalkthroughContext);
  if (!ctx) throw new Error("walkthrough: no WalkthroughProvider above this");
  return ctx;
}

/** The walkthrough itself, for its methods. */
export function useWalkthrough(): Walkthrough {
  return useWalkthroughContext().wt;
}

/** The walkthrough's state, kept current. */
export function useWalkthroughState(): WalkthroughState {
  const wt = useWalkthrough();
  return useSyncExternalStore(wt.subscribe, wt.getState, wt.getState);
}

/**
 * `t` for the UI: the library's keys (`wt.*`) with the shipped English as
 * the fallback, any other key through the host's messages. Re-renders when
 * the messages change (a new language).
 */
export function useT(): T {
  const wt = useWalkthrough();
  useWalkthroughState();
  return (key, values) =>
    key.startsWith("wt.") ? wt.ui(key, values) : wt.messages.t(key, values);
}

/** The current path, kept current through the router adapter. */
export function usePath(): string {
  const wt = useWalkthrough();
  return useSyncExternalStore(
    (l) => wt.router.subscribe(l),
    () => wt.router.path(),
    () => wt.router.path(),
  );
}
