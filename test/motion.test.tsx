import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  createWalkthrough,
  memoryActiveStep,
  memoryProgress,
  type Tour,
} from "../src/core/index.js";
import { TourHost, WalkthroughProvider } from "../src/react/index.js";
import { fakeAnchors, fakeRouter } from "./helpers.js";

const two: Tour = {
  id: "two",
  version: 1,
  title: "Two parts",
  steps: [
    { id: "one", kind: "show", anchor: "a", title: "First" },
    { id: "two", kind: "show", anchor: "b", title: "Second" },
  ],
};

// The page's scroll and the frames, both in the test's hands.
let scrollY = 0;
let frames: FrameRequestCallback[] = [];
const realRaf = globalThis.requestAnimationFrame;
const realCaf = globalThis.cancelAnimationFrame;

beforeEach(() => {
  scrollY = 0;
  frames = [];
  globalThis.requestAnimationFrame = (cb) => frames.push(cb);
  globalThis.cancelAnimationFrame = (id) => {
    if (id) frames[id - 1] = () => {};
  };
});

afterEach(() => {
  cleanup();
  globalThis.requestAnimationFrame = realRaf;
  globalThis.cancelAnimationFrame = realCaf;
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

/** Run the frames asked for so far, outside `act`, as a browser does. */
function runFrames() {
  const act = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  try {
    const now = frames;
    frames = [];
    now.forEach((cb) => cb(0));
  } finally {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = act;
  }
}

/** A control at a page position that the page's scroll moves on screen. */
function at(el: HTMLElement, pageTop: number, left: number) {
  el.getBoundingClientRect = () =>
    ({
      top: pageTop - scrollY,
      left,
      width: 80,
      height: 30,
      bottom: pageTop - scrollY + 30,
      right: left + 80,
      x: left,
      y: pageTop - scrollY,
      toJSON() {},
    }) as DOMRect;
}

async function mount() {
  const anchors = fakeAnchors();
  anchors.present.add("a");
  anchors.present.add("b");
  at(anchors.find("a")!, 300, 100);
  at(anchors.find("b")!, 500, 400);
  const wt = createWalkthrough({
    tours: [two],
    anchors,
    router: fakeRouter("/"),
    progress: memoryProgress(),
    active: memoryActiveStep(),
  });
  render(
    <WalkthroughProvider walkthrough={wt}>
      <TourHost />
    </WalkthroughProvider>,
  );
  await act(async () => {
    await wt.load();
    wt.start("two");
  });
  const card = () => screen.getByRole("dialog") as HTMLElement;
  const spot = () => document.querySelector(".wt-spotlight") as HTMLElement;
  const layer = () => document.querySelector("[data-wt-layer]") as HTMLElement;
  return { wt, card, spot, layer };
}

const top = (el: HTMLElement) => parseFloat(el.style.top);

describe("the card and the spotlight follow a scroll", () => {
  test("a scroll moves them in the frame of the scroll, not a frame later", async () => {
    const { card, spot } = await mount();
    const cardTop = top(card());
    expect(top(spot())).toBe(300 - 6);

    scrollY = 120;
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    expect(frames.length).toBe(1); // one look per frame, however many scrolls
    runFrames();
    // No act and no wait: the frame itself drew the new place.
    expect(top(spot())).toBe(300 - 120 - 6);
    expect(top(card())).toBe(cardTop - 120);
  });

  test("a resize is followed in its frame too", async () => {
    const { spot } = await mount();
    scrollY = 40;
    window.dispatchEvent(new Event("resize"));
    runFrames();
    expect(top(spot())).toBe(300 - 40 - 6);
  });

  test("the slide is on for a step change and off for a scroll", async () => {
    const { layer, spot } = await mount();
    // The first step: it may slide in.
    expect(layer().hasAttribute("data-wt-glide")).toBe(true);

    scrollY = 50;
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(layer().hasAttribute("data-wt-glide")).toBe(false);

    // The timer's next look keeps it off: the control has not changed.
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(layer().hasAttribute("data-wt-glide")).toBe(false);

    // A new step slides to its control again.
    act(() => fireEvent.click(screen.getByText("Next")));
    expect(layer().hasAttribute("data-wt-glide")).toBe(true);
    expect(top(spot())).toBe(500 - 50 - 6);
  });
});

describe("the styles", () => {
  const css = readFileSync(new URL("../src/react/styles.css", import.meta.url), "utf8");

  function styled(glide: boolean) {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    const layer = document.createElement("div");
    layer.className = "wt-root wt-styled";
    layer.setAttribute("data-wt-layer", "");
    if (glide) layer.setAttribute("data-wt-glide", "");
    const card = document.createElement("div");
    card.className = "wt-card";
    const spot = document.createElement("div");
    spot.className = "wt-spotlight";
    layer.append(card, spot);
    document.body.append(layer);
    return { layer, card, spot };
  }

  const moves = (el: HTMLElement) =>
    getComputedStyle(el).getPropertyValue("transition").replace(/\s+/g, " ");
  const motion = (el: HTMLElement) => getComputedStyle(el).getPropertyValue("--wt-motion").trim();
  const device = (window as unknown as {
    happyDOM: { settings: { device: { prefersReducedMotion: string } } };
  }).happyDOM.settings.device;

  afterEach(() => {
    device.prefersReducedMotion = "no-preference";
  });

  test("the card and the spotlight have a transition only while they glide", () => {
    const on = styled(true);
    expect(moves(on.card)).toBe("top 160ms, left 160ms");
    expect(moves(on.spot)).toBe("top 160ms, left 160ms, width 160ms, height 160ms");
    const off = styled(false);
    expect(moves(off.card)).not.toContain("top");
    expect(moves(off.spot)).not.toContain("top");
  });

  test("reduced motion: the time is 0, as before", () => {
    expect(motion(styled(true).layer)).toBe("160ms");
    document.body.innerHTML = "";
    device.prefersReducedMotion = "reduce";
    const { layer, card } = styled(true);
    expect(motion(layer)).toBe("0s");
    // The slide takes its time from the token, so it is 0 too.
    expect(moves(card)).toBe("top 0s, left 0s");
  });
});
