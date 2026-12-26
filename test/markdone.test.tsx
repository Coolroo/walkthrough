import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  applyChange,
  createWalkthrough,
  doneCount,
  EMPTY_PROGRESS,
  memoryActiveStep,
  memoryProgress,
  offerFor,
  rowState,
  type AnalyticsEvent,
  type Tour,
} from "../src/core/index.js";
import {
  TutorialsLauncher,
  TutorialsPanel,
  WalkthroughProvider,
  useTour,
  type WalkthroughOptions,
} from "../src/react/index.js";
import { fakeAnchors, fakeRouter, make, settle, tour } from "./helpers.js";

afterEach(cleanup);

/** A walkthrough on the helpers' tour, with its counts, events and hooks kept. */
function marking() {
  const counted: AnalyticsEvent["type"][] = [];
  const said: string[] = [];
  const m = make({
    analytics: { track: (e) => counted.push(e.type) },
    hooks: {
      onMarkDone: (e) => said.push(`hook:markDone:${e.tour.id}:${e.ended}`),
      onUnmark: (e) => said.push(`hook:unmark:${e.tour.id}`),
    },
  });
  m.wt.on("markDone", (e) => said.push(`markDone:${e.tour.id}:${e.ended}`));
  m.wt.on("unmark", (e) => said.push(`unmark:${e.tour.id}`));
  m.wt.on("finish", (e) => said.push(`finish:${e.tour.id}`));
  return { ...m, counted, said };
}

const rows = (wt: ReturnType<typeof make>["wt"]) => wt.getState().progress?.tours ?? [];

describe("mark as completed: the walkthrough", () => {
  test("a tour that never ran: done and marked, counted as marked_done, never finished", async () => {
    const { wt, progress, counted, said } = marking();
    await wt.load();
    expect(wt.markDone("basics")).toBe(true);
    expect(rowState(tour, rows(wt))).toEqual({ at: "done", marked: true });
    expect(doneCount([tour], rows(wt))).toEqual({ done: 1, total: 1 });
    expect(counted).toEqual(["marked_done"]);
    expect(said).toEqual(["hook:markDone:basics:false", "markDone:basics:false"]);
    await settle();
    const saved = await progress.load();
    expect(saved.tours).toEqual([
      expect.objectContaining({ id: "basics", version: 1, status: "done", step: null, marked: true }),
    ]);
  });

  test("a tour left part way is marked as done", async () => {
    const { wt, counted } = marking();
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    wt.close();
    expect(rowState(tour, rows(wt)).at).toBe("started");
    expect(wt.markDone("basics")).toBe(true);
    expect(rowState(tour, rows(wt))).toEqual({ at: "done", marked: true });
    expect(counted).not.toContain("finished");
  });

  test("a running tour ends first, without the done card", async () => {
    const { wt, active, counted, said } = marking();
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    expect(wt.getState().run).not.toBeNull();
    expect(wt.markDone("basics")).toBe(true);
    expect(wt.getState().run).toBeNull();
    expect(wt.getState().card).toBe("step");
    expect(active.load()).toBeNull();
    expect(said).toEqual(["hook:markDone:basics:true", "markDone:basics:true"]);
    expect(counted).toContain("marked_done");
    expect(counted).not.toContain("finished");
    expect(rowState(tour, rows(wt))).toEqual({ at: "done", marked: true });
  });

  test("a done tour is not marked again; an unknown one is not marked", async () => {
    const { wt, counted } = marking();
    await wt.load();
    wt.markDone("basics");
    expect(wt.markDone("basics")).toBe(false);
    expect(wt.markDone("nothing")).toBe(false);
    expect(counted).toEqual(["marked_done"]);
  });

  test("unmark clears the progress: the tour is new again; counted as unmarked", async () => {
    const { wt, progress, counted, said } = marking();
    await wt.load();
    wt.markDone("basics");
    expect(wt.unmark("basics")).toBe(true);
    expect(rowState(tour, rows(wt))).toEqual({ at: "new" });
    expect(rows(wt)).toEqual([]);
    expect(counted).toEqual(["marked_done", "unmarked"]);
    expect(said.slice(-2)).toEqual(["hook:unmark:basics", "unmark:basics"]);
    await settle();
    expect((await progress.load()).tours).toEqual([]);
    // Nothing to clear now.
    expect(wt.unmark("basics")).toBe(false);
  });

  test("unmark also clears a tour the person ran to the end", async () => {
    const { wt } = marking();
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics", { step: 4 });
    wt.next();
    expect(rowState(tour, rows(wt))).toEqual({ at: "done" });
    expect(wt.unmark("basics")).toBe(true);
    expect(rowState(tour, rows(wt))).toEqual({ at: "new" });
  });

  test("a tour that is started or new is not unmarked", async () => {
    const { wt, counted } = marking();
    await wt.load();
    expect(wt.unmark("basics")).toBe(false);
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    expect(wt.unmark("basics")).toBe(false);
    expect(counted).not.toContain("unmarked");
  });

  test("a new version of the tour clears the mark", async () => {
    const { wt } = marking();
    await wt.load();
    wt.markDone("basics");
    const v2: Tour = { ...tour, version: 2 };
    wt.setTours([v2]);
    expect(rowState(v2, rows(wt))).toEqual({ at: "new" });
    expect(doneCount([v2], rows(wt))).toEqual({ done: 0, total: 1 });
    // It can be marked again at the new version.
    expect(wt.markDone("basics")).toBe(true);
    expect(rowState(v2, rows(wt))).toEqual({ at: "done", marked: true });
  });

  test("a marked tour is never offered on a first visit", async () => {
    const { wt } = marking();
    await wt.load();
    const input = { tours: [tour], path: "/projects/p-1", running: false, patterns: { project: /^p-\d+$/ } };
    expect(offerFor({ ...input, progress: wt.getState().progress })?.id).toBe("basics");
    wt.markDone("basics");
    expect(offerFor({ ...input, progress: wt.getState().progress })).toBeNull();
  });

  test("the answer to Was this helpful? keeps the mark", async () => {
    const { wt } = marking();
    await wt.load();
    wt.markDone("basics");
    wt.rate(true, "basics");
    expect(rows(wt)[0]).toMatchObject({ status: "done", marked: true, helpful: true });
  });

  test("a row an older version wrote (no marked) reads as a done run", () => {
    const old = [{ id: "basics", version: 1, status: "done" as const, step: "last", helpful: null, at: 1 }];
    expect(rowState(tour, old)).toEqual({ at: "done" });
  });

  test("applyChange: remove clears the row, then a row may be written", () => {
    const snap = applyChange(
      EMPTY_PROGRESS,
      { tour: { id: "a", version: 1, status: "done", step: null, helpful: null } },
      5,
    );
    expect(applyChange(snap, { remove: "a" }, 6).tours).toEqual([]);
    expect(applyChange(snap, { remove: "b" }, 6).tours).toHaveLength(1);
    const again = applyChange(
      snap,
      { remove: "a", tour: { id: "a", version: 1, status: "started", step: "x", helpful: null } },
      7,
    );
    expect(again.tours).toEqual([
      { id: "a", version: 1, status: "started", step: "x", helpful: null, at: 7 },
    ]);
  });
});

// ---------------------------------------------------------------- the panel

const guide: Tour = {
  id: "guide",
  version: 1,
  title: "A guide",
  summary: "Two steps",
  page: "/home",
  group: "start",
  minutes: 1,
  steps: [
    { id: "one", kind: "show", anchor: "a", title: "First" },
    { id: "two", kind: "show", anchor: "b", title: "Second" },
  ],
};

function panel(options?: Partial<WalkthroughOptions>) {
  const anchors = fakeAnchors();
  anchors.present.add("a");
  anchors.present.add("b");
  const counted: AnalyticsEvent["type"][] = [];
  const wt = createWalkthrough({
    tours: [guide],
    anchors,
    router: fakeRouter("/home"),
    progress: memoryProgress(),
    active: memoryActiveStep(),
    analytics: { track: (e) => counted.push(e.type) },
  });
  render(
    <WalkthroughProvider walkthrough={wt} options={options}>
      <TutorialsLauncher />
      <TutorialsPanel />
    </WalkthroughProvider>,
  );
  return { wt, counted };
}

const rowOf = () => document.querySelector<HTMLElement>(".wt-row")!;

describe("mark as completed: the panel", () => {
  test("Mark as completed, then Mark as not completed, with focus kept on the button", async () => {
    const { wt, counted } = panel();
    await act(async () => {
      await wt.load();
      await settle();
    });
    await act(async () => wt.setPanel(true));
    expect(rowOf().dataset.state).toBe("new");
    expect(screen.getByText("0 of 1 done")).toBeDefined();
    const mark = screen.getByRole("button", { name: "Mark as completed" });
    mark.focus();
    await act(async () => {
      fireEvent.click(mark);
      await settle();
    });
    expect(rowOf().dataset.state).toBe("done");
    expect(screen.getByText("1 of 1 done")).toBeDefined();
    expect(screen.getByRole("button", { name: "Replay" })).toBeDefined();
    const unmark = screen.getByRole("button", { name: "Mark as not completed" });
    expect(unmark).toBe(mark);
    expect(document.activeElement).toBe(unmark);
    expect(screen.getByRole("status").textContent).toBe("Marked as completed");
    // A marked tour is not new: the launcher has no dot.
    expect(document.querySelector(".wt-launcher .wt-dot")).toBeNull();

    await act(async () => {
      fireEvent.click(unmark);
      await settle();
    });
    expect(rowOf().dataset.state).toBe("new");
    expect(screen.getByRole("button", { name: "Start" })).toBeDefined();
    expect(screen.getByRole("status").textContent).toBe("");
    expect(document.querySelector(".wt-launcher .wt-dot")).not.toBeNull();
    expect(counted).toEqual(["marked_done", "unmarked"]);
  });

  test("a tour left part way has Resume, Start over and Mark as completed", async () => {
    const { wt } = panel();
    await act(async () => {
      await wt.load();
      await settle();
    });
    await act(async () => {
      wt.start("guide");
      wt.close();
      wt.setPanel(true);
      await settle();
    });
    expect(rowOf().dataset.state).toBe("started");
    expect(screen.getByRole("button", { name: "Resume" })).toBeDefined();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark as completed" }));
      await settle();
    });
    expect(rowOf().dataset.state).toBe("done");
  });

  test("a done run gets Mark as not completed, with no Marked as completed", async () => {
    const { wt } = panel();
    await act(async () => {
      await wt.load();
      await settle();
    });
    await act(async () => {
      wt.start("guide", { step: 1 });
      wt.next();
      wt.close();
      wt.setPanel(true);
      await settle();
    });
    expect(rowOf().dataset.state).toBe("done");
    expect(screen.getByRole("button", { name: "Mark as not completed" })).toBeDefined();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  test("the option markDone: false hides both actions", async () => {
    const { wt } = panel({ markDone: false });
    await act(async () => {
      await wt.load();
      await settle();
    });
    await act(async () => wt.setPanel(true));
    expect(screen.queryByRole("button", { name: "Mark as completed" })).toBeNull();
    await act(async () => {
      wt.markDone("guide");
      await settle();
    });
    expect(rowOf().dataset.state).toBe("done");
    expect(screen.queryByRole("button", { name: "Mark as not completed" })).toBeNull();
  });

  test("useTour has markDone, unmark and canMark for a UI of your own", async () => {
    function Own() {
      const g = useTour("guide");
      return (
        <div>
          <span data-testid="at">{g.state.at}</span>
          <span data-testid="can">{String(g.canMark)}</span>
          <button type="button" onClick={g.state.at === "done" ? g.unmark : g.markDone}>
            toggle
          </button>
        </div>
      );
    }
    const wt = createWalkthrough({
      tours: [guide],
      anchors: fakeAnchors(),
      router: fakeRouter("/home"),
      progress: memoryProgress(),
      active: memoryActiveStep(),
    });
    render(
      <WalkthroughProvider walkthrough={wt}>
        <Own />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
      await settle();
    });
    expect(screen.getByTestId("can").textContent).toBe("true");
    await act(async () => {
      fireEvent.click(screen.getByText("toggle"));
      await settle();
    });
    expect(screen.getByTestId("at").textContent).toBe("done");
    await act(async () => {
      fireEvent.click(screen.getByText("toggle"));
      await settle();
    });
    expect(screen.getByTestId("at").textContent).toBe("new");
  });
});
