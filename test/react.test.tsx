import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  createWalkthrough,
  memoryActiveStep,
  memoryProgress,
  mergeSources,
  staticSource,
  type Tour,
} from "../src/core/index.js";
import {
  TourHost,
  TutorialOffer,
  TutorialsLauncher,
  TutorialsPanel,
  WalkthroughProvider,
  WalkthroughSwitches,
  type StepCardProps,
} from "../src/react/index.js";
import { fakeAnchors, fakeRouter } from "./helpers.js";

afterEach(cleanup);

const guide: Tour = {
  id: "guide",
  version: 1,
  title: "A guide",
  summary: "Two steps",
  done: "You saw both parts.",
  page: "/home",
  group: "start",
  minutes: 1,
  steps: [
    { id: "one", kind: "show", anchor: "a", title: "First", body: "The first part" },
    { id: "two", kind: "show", anchor: "b", title: "Second", body: "The second part" },
  ],
};

function setup(feedback = true) {
  const anchors = fakeAnchors();
  anchors.present.add("a");
  anchors.present.add("b");
  const reports: string[] = [];
  const wt = createWalkthrough({
    tours: [guide],
    anchors,
    router: fakeRouter("/home"),
    progress: memoryProgress(),
    active: memoryActiveStep(),
    feedback: feedback
      ? { report: (r) => reports.push(`${r.tour.id}:${r.step}:${r.helpful}`) }
      : {},
  });
  return { wt, reports };
}

describe("the React UI", () => {
  test("a step card, Next, the done card and its feedback", async () => {
    const { wt, reports } = setup();
    render(
      <WalkthroughProvider walkthrough={wt}>
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
      wt.start("guide");
    });
    expect(screen.getByRole("dialog", { name: "First" })).toBeTruthy();
    expect(screen.getByText("The first part")).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByText("Something wrong here?"));
    expect(reports).toEqual(["guide:one:null"]);
    act(() => fireEvent.click(screen.getByText("Next")));
    expect(screen.getByText("The second part")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Done")));
    expect(screen.getByText("You finished A guide")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Yes")));
    expect(screen.getByText("Thank you.")).toBeTruthy();
    fireEvent.click(screen.getByText("Tell us more"));
    expect(reports[1]).toBe("guide:null:true");
    act(() => fireEvent.click(screen.getByText("Close")));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("skip asks once: Stay keeps the step, Leave ends it", async () => {
    const { wt } = setup(false);
    render(
      <WalkthroughProvider walkthrough={wt}>
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
      wt.start("guide");
    });
    expect(screen.queryByText("Something wrong here?")).toBeNull();
    act(() => fireEvent.click(screen.getByText("Skip tutorial")));
    expect(screen.getByText("Leave this tutorial?")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Stay")));
    expect(screen.getByText("The first part")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Skip tutorial")));
    act(() => fireEvent.click(screen.getByText("Leave")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(wt.getState().progress?.tours[0]?.status).toBe("skipped");
  });

  test("the launcher opens the panel; rows start, resume and replay", async () => {
    const { wt } = setup();
    render(
      <WalkthroughProvider walkthrough={wt} options={{ groupText: () => "Getting started" }}>
        <TutorialsLauncher />
        <TutorialsPanel />
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
    });
    act(() => fireEvent.click(screen.getByText("Tutorials")));
    expect(screen.getByText("0 of 1 done")).toBeTruthy();
    expect(screen.getByText("For this page")).toBeTruthy();
    // Listed once: under "For this page", not again in its group.
    expect(screen.queryByText("Getting started")).toBeNull();
    expect(screen.getAllByText("A guide")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing" } });
    expect(screen.getByText("No tutorial matches.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "guide" } });
    act(() => fireEvent.click(screen.getAllByText("Start")[0]!));
    expect(wt.getState().panel).toBe(false);
    expect(screen.getByText("The first part")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Next")));
    act(() => wt.close());
    act(() => wt.setPanel(true));
    expect(screen.getAllByText("Resume").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Step 2 of 2").length).toBeGreaterThan(0);
  });

  test("an offer on a first visit: Not now never offers it again", async () => {
    const { wt } = setup();
    render(
      <WalkthroughProvider walkthrough={wt}>
        <TutorialOffer />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
    });
    expect(screen.getByText("Start tutorial")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Not now")));
    expect(screen.queryByText("Start tutorial")).toBeNull();
    expect(wt.getState().progress?.tours[0]?.status).toBe("declined");
  });

  test("switches, a replaced piece, the theme and unstyled", async () => {
    const { wt } = setup();
    function MyCard(p: StepCardProps) {
      return <button onClick={p.onNext}>Mine: {p.title}</button>;
    }
    const { container } = render(
      <WalkthroughProvider
        walkthrough={wt}
        components={{ StepCard: MyCard }}
        theme={{ accent: "hotpink", radius: "0px" }}
        unstyled
        className="host-class"
      >
        <WalkthroughSwitches />
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
    });
    const offers = screen.getByRole("switch", {
      name: "Offer a tutorial on a page I open for the first time",
    });
    expect(offers.getAttribute("aria-checked")).toBe("true");
    act(() => fireEvent.click(offers));
    expect(wt.getState().progress?.switches.offers).toBe(false);
    const root = container.querySelector<HTMLElement>(".wt-root")!;
    expect(root.className).toBe("wt-root host-class");
    expect(root.style.getPropertyValue("--wt-accent")).toBe("hotpink");
    act(() => {
      wt.start("guide");
    });
    expect(screen.getByText("Mine: First")).toBeTruthy();
  });

  test("the provider takes a source: its tours, and a group named in a tour's own words", async () => {
    const fromData: Tour = {
      id: "data",
      version: 1,
      title: { key: "title" },
      group: "worlds",
      groupTitle: { key: "group" },
      steps: [{ id: "one", kind: "show", anchor: "a", title: { key: "one" } }],
      messages: { en: { title: "From the bucket", group: "Worlds and files", one: "Look" } },
    } as Tour;
    const anchors = fakeAnchors();
    anchors.present.add("a");
    const wt = createWalkthrough({
      tours: [guide],
      anchors,
      router: fakeRouter("/home"),
      progress: memoryProgress(),
      active: memoryActiveStep(),
    });
    const source = mergeSources([staticSource([guide]), staticSource([fromData])]);
    render(
      <WalkthroughProvider
        walkthrough={wt}
        source={source}
        options={{
          groupText: (g, tour) =>
            (tour as { groupTitle?: { key: string } } | undefined)?.groupTitle ?? g,
        }}
      >
        <TutorialsLauncher />
        <TutorialsPanel />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
    });
    act(() => fireEvent.click(screen.getByText("Tutorials")));
    expect(screen.getByText("0 of 2 done")).toBeTruthy();
    expect(screen.getByText("From the bucket")).toBeTruthy();
    expect(screen.getByText("Worlds and files")).toBeTruthy();
  });
});
