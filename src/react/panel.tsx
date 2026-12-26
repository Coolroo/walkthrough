"use client";

import { useState, type CSSProperties } from "react";

import { offerFor, rowOf, rowState } from "../core/tour.js";
import type { Tour } from "../core/types.js";
import {
  usePath,
  useT,
  useWalkthroughContext,
  useWalkthroughState,
} from "./context.js";
import { usePhone, useTutorials } from "./hooks.js";
import { plainText } from "./rich.js";

/**
 * The launcher: a tab that opens the panel. `edge` (default) fixes it to
 * the right edge of the screen; `inline` leaves the place to the host.
 */
export function TutorialsLauncher({
  placement = "edge",
  className,
}: {
  placement?: "edge" | "inline";
  className?: string;
}) {
  const { wt, components: C, root } = useWalkthroughContext();
  const state = useWalkthroughState();
  const t = useT();
  const { anyNew } = useTutorials();
  return (
    <span {...root} data-wt-launcher={placement}>
      <C.Launcher
        open={state.panel}
        dot={anyNew}
        onClick={() => wt.setPanel(!state.panel)}
        t={t}
        className={className}
      />
    </span>
  );
}

/** The two switches, for the panel and for a host's preferences page. */
export function WalkthroughSwitches() {
  const { wt, components: C, options, root } = useWalkthroughContext();
  const state = useWalkthroughState();
  const t = useT();
  return (
    <div {...root}>
      <C.Switches
        switches={state.progress?.switches ?? null}
        onChange={(name, on) => wt.setSwitch(name, on)}
        show={options.switches}
        t={t}
      />
    </div>
  );
}

/**
 * The Tutorials panel: search, "For this page", the groups with each
 * tour's state and its Start, Resume, Start over or Replay, "Mark as
 * completed" or "Mark as not completed" (option `markDone`), "n of m
 * done", and the switches. A side sheet; a bottom sheet on a phone.
 */
export function TutorialsPanel() {
  const { wt, components: C, options, root } = useWalkthroughContext();
  const state = useWalkthroughState();
  const t = useT();
  const phone = usePhone(options.phoneBreakpoint);
  const [query, setQuery] = useState("");
  const list = useTutorials(query);
  const rows = state.progress?.tours ?? [];

  const row = (tour: Tour) => {
    const can = wt.canStart(tour);
    const at = rowState(tour, rows);
    return (
      <C.PanelRow
        key={tour.id}
        tour={tour}
        title={wt.text(tour.title, undefined, tour)}
        summary={plainText(wt.text(tour.summary, undefined, tour))}
        state={at}
        blocked={can.ok ? null : wt.text(can.reason ?? undefined) || null}
        onStart={() => wt.start(tour.id)}
        onResume={() => wt.resume(tour.id)}
        onRestart={() => wt.restart(tour.id)}
        onFeedback={
          wt.feedback.report && rowOf(tour, rows)
            ? () => {
                wt.setPanel(false);
                wt.report({ tour: tour.id, step: null });
              }
            : null
        }
        onMarkDone={options.markDone && at.at !== "done" ? () => wt.markDone(tour.id) : null}
        onUnmark={options.markDone && at.at === "done" ? () => wt.unmark(tour.id) : null}
        t={t}
      />
    );
  };

  const groups: string[] = [];
  for (const g of options.groupOrder ?? []) groups.push(g);
  for (const tour of list.matches) {
    const g = tour.group ?? "";
    if (!groups.includes(g)) groups.push(g);
  }
  const groupHeading = (g: string) => {
    const first = list.tours.find((x) => (x.group ?? "") === g);
    return wt.text(options.groupText?.(g, first) ?? g, undefined, first);
  };
  const sections = [
    ...(list.forThisPage.length > 0
      ? [{ id: "wt-page", heading: t("wt.forPage"), rows: list.forThisPage.map(row) }]
      : []),
    ...groups
      .map((g) => ({
        id: `wt-group-${g}`,
        heading: groupHeading(g),
        // A tour shown under "For this page" is not listed twice.
        rows: list.matches
          .filter((x) => (x.group ?? "") === g && !list.forThisPage.includes(x))
          .map(row),
      }))
      .filter((s) => s.rows.length > 0),
  ];

  return (
    <div {...root} data-wt-phone={phone ? "" : undefined}>
      <C.Panel
        open={state.panel}
        onClose={() => wt.setPanel(false)}
        query={query}
        onQuery={setQuery}
        done={list.done}
        sections={sections}
        empty={list.matches.length === 0}
        switches={
          <C.Switches
            switches={state.progress?.switches ?? null}
            onChange={(name, on) => wt.setSwitch(name, on)}
            show={options.switches}
            t={t}
          />
        }
        t={t}
      />
    </div>
  );
}

/**
 * The offer on a first visit to a tour's page: Start tutorial or Not now.
 * A tour never starts by itself.
 */
export function TutorialOffer() {
  const { wt, components: C, root, options } = useWalkthroughContext();
  const state = useWalkthroughState();
  const t = useT();
  const path = usePath();
  const phone = usePhone(options.phoneBreakpoint);
  const tour = offerFor({
    tours: wt.tours().filter((x) => wt.canStart(x).ok),
    path,
    progress: state.progress,
    running: state.run !== null || state.panel,
    patterns: wt.patterns,
  });
  if (!tour || wt.overlay.hidden?.()) return null;
  const style: CSSProperties = { ...root.style };
  return (
    <div {...root} style={style}>
      <div
        className={phone ? "wt-card wt-offer wt-docked" : "wt-card wt-offer"}
        role="dialog"
        aria-modal="false"
        aria-label={wt.text(tour.title, undefined, tour)}
      >
        <C.OfferCard
          tour={tour}
          title={wt.text(tour.title, undefined, tour)}
          onStart={() => wt.start(tour.id)}
          onLater={() => wt.decline(tour.id)}
          t={t}
        />
      </div>
    </div>
  );
}
