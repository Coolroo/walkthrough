import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  createWalkthrough,
  dataAttributeAnchors,
  defaultOverlay,
  fromWalkthrough,
  ignoreWalkthroughOutside,
  memoryActiveStep,
  memoryProgress,
  placeCard,
  type Tour,
  type WalkthroughConfig,
} from "../src/core/index.js";
import { TourHost, WalkthroughProvider, plainText, renderRich } from "../src/react/index.js";
import { fakeAnchors, fakeRouter } from "./helpers.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const inDialog: Tour = {
  id: "dialog",
  version: 1,
  title: "In a dialog",
  steps: [
    { id: "pick", kind: "show", anchor: "pick", title: "Pick one", body: "In the dialog" },
    {
      id: "wait",
      kind: "wait",
      anchor: "pick",
      until: { type: "context", field: "phase", in: ["done"] },
      timeout: 5,
      title: "Waiting",
      slow: "Your server is moving. Try again later.",
    },
    { id: "gone", kind: "show", anchor: "nowhere", title: "Gone part" },
  ],
};

/** A modal dialog on the page, with the control inside it. */
function modal(): { dialog: HTMLElement; control: HTMLElement } {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  const control = document.createElement("button");
  control.textContent = "Version 1.21";
  dialog.append(control);
  document.body.append(dialog);
  return { dialog, control };
}

function setup(over: Partial<WalkthroughConfig> = {}) {
  const anchors = fakeAnchors();
  let now = 1_000_000;
  const reports: string[] = [];
  const wt = createWalkthrough({
    tours: [inDialog],
    anchors,
    router: fakeRouter("/"),
    progress: memoryProgress(),
    active: memoryActiveStep(),
    feedback: { report: (r) => reports.push(`${r.tour.id}:${r.step}`) },
    now: () => now,
    ...over,
  });
  const ui = render(
    <WalkthroughProvider walkthrough={wt} options={{ missingAfter: -1, pollEvery: 20 }}>
      <TourHost />
    </WalkthroughProvider>,
  );
  return { wt, anchors, ui, reports, tick: (ms: number) => (now += ms) };
}

describe("steps inside a dialog", () => {
  test("the card draws inside the dialog its control is in", async () => {
    const { dialog, control } = modal();
    const { wt, anchors } = setup();
    anchors.present.add("pick");
    anchors.els.set("pick", control);
    await act(async () => {
      await wt.load();
      wt.start("dialog", { params: {} });
    });
    const card = screen.getByRole("dialog", { name: "Pick one" });
    expect(dialog.contains(card)).toBe(true);
    expect(card.closest("[data-wt-layer]")?.hasAttribute("data-wt-in-dialog")).toBe(true);
  });

  test("Esc on the card inside a dialog is the dialog's: no skip question", async () => {
    const { control } = modal();
    const { wt, anchors } = setup();
    anchors.present.add("pick");
    anchors.els.set("pick", control);
    await act(async () => {
      await wt.load();
      wt.start("dialog", { params: {} });
    });
    const card = screen.getByRole("dialog", { name: "Pick one" });
    act(() => {
      fireEvent.keyDown(card, { key: "Escape" });
    });
    expect(wt.getState().card).toBe("step");
  });

  test("a press on the layer is not outside the dialog; one elsewhere is", async () => {
    const { control } = modal();
    const { wt, anchors } = setup();
    anchors.present.add("pick");
    anchors.els.set("pick", control);
    await act(async () => {
      await wt.load();
      wt.start("dialog", { params: {} });
    });
    const next = screen.getByText("Next");
    const outside: string[] = [];
    const handle = ignoreWalkthroughOutside<{
      target: EventTarget | null;
      detail?: unknown;
      preventDefault(): void;
    }>((e) => outside.push(String((e.target as Element).tagName)));
    let prevented = false;
    handle({ target: next, preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
    expect(outside).toEqual([]);
    // A Radix-style custom event carries the press in `detail`.
    expect(
      fromWalkthrough({ target: document.body, detail: { originalEvent: { target: next } } }),
    ).toBe(true);
    handle({ target: document.body, preventDefault: () => {} });
    expect(outside).toEqual(["BODY"]);
  });
});

describe("the way out", () => {
  test("past its time limit: the step's own words, Skip this step, Stop, Report a problem", async () => {
    const { control } = modal();
    const { wt, anchors, tick, reports } = setup();
    anchors.present.add("pick");
    anchors.els.set("pick", control);
    await act(async () => {
      await wt.load();
      wt.start("dialog", { step: 1, params: {} });
    });
    expect(screen.queryByText("Stop")).toBeNull();
    act(() => {
      tick(6000);
      wt.evaluate();
    });
    expect(screen.getByText("Your server is moving. Try again later.")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Report a problem")));
    expect(reports).toEqual(["dialog:wait"]);
    act(() => fireEvent.click(screen.getByText("Stop")));
    expect(screen.getByText("Leave this tutorial?")).toBeTruthy();
    act(() => fireEvent.click(screen.getByText("Stay")));
    act(() => fireEvent.click(screen.getByText("Skip this step")));
    expect(wt.current()?.step.id).toBe("gone");
  });

  test("a missing control: the centred card, inside the dialog open now", async () => {
    const { dialog } = modal();
    const events: string[] = [];
    const { wt } = setup({ analytics: { track: (e) => events.push(e.type) } });
    await act(async () => {
      await wt.load();
      wt.start("dialog", { step: 2, params: {} });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    const card = screen.getByRole("dialog", { name: "This part of the page is not here now" });
    expect(dialog.contains(card)).toBe(true);
    expect(card.textContent).toContain("“Gone part”");
    expect(screen.getByText("Skip this step")).toBeTruthy();
    expect(screen.getByText("Stop")).toBeTruthy();
    expect(screen.queryByText("Skip tutorial")).toBeNull();
    expect(events.filter((e) => e === "anchor_missing")).toHaveLength(1);
  });
});

describe("overlay defaults and the phone", () => {
  test("openDialog finds the top modal and passes over the library's own", () => {
    const a = modal().dialog;
    expect(defaultOverlay.openDialog()).toBe(a);
    const own = document.createElement("section");
    own.className = "wt-root";
    own.innerHTML = `<div role="dialog" aria-modal="true"></div>`;
    document.body.append(own);
    expect(defaultOverlay.openDialog()).toBe(a);
    const b = modal().dialog;
    expect(defaultOverlay.openDialog()).toBe(b);
    expect(defaultOverlay.dialogOf(own.firstElementChild as HTMLElement)).toBeNull();
  });

  test("an anchor inside the open modal wins over one behind it", () => {
    const drawn = (el: HTMLElement) => {
      el.getBoundingClientRect = () =>
        ({ width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      return el;
    };
    const behind = drawn(document.createElement("div"));
    behind.setAttribute("data-tour", "pending");
    document.body.append(behind);
    const anchors = dataAttributeAnchors();
    expect(anchors.find("pending")).toBe(behind);
    const { dialog } = modal();
    const inside = drawn(document.createElement("ul"));
    inside.setAttribute("data-tour", "pending");
    dialog.append(inside);
    expect(anchors.find("pending")).toBe(inside);
    expect(dataAttributeAnchors({ scope: () => null }).find("pending")).toBe(behind);
  });

  test("a control in a bottom sheet puts the docked card at the top", () => {
    const base = {
      target: { top: 600, left: 20, width: 100, height: 40 },
      card: { width: 300, height: 160 },
      viewport: { width: 390, height: 844 },
      phone: true,
    };
    expect(placeCard(base).top).toBe(844 - 16 - 160);
    expect(placeCard({ ...base, sheet: true }).top).toBe(16);
    // Low on the page, with no sheet: up too, so the control is not hidden.
    expect(placeCard({ ...base, target: { ...base.target, top: 760 } }).top).toBe(16);
  });
});

describe("tours as data: their own words, and rich text as a tag set", () => {
  test("a document's messages, <b> drawn, an unknown tag left as text", async () => {
    const doc: Tour = {
      id: "doc",
      version: 1,
      title: { key: "title" },
      messages: {
        en: {
          title: "From a document",
          "one.title": "Press <b>Save</b>",
          "one.body": "Press <b>Save</b>, then <code>Ctrl</code>. <script>x</script>",
        },
      },
      steps: [{ id: "one", kind: "show", title: { key: "one.title" }, body: { key: "one.body" } }],
    };
    const { wt } = setup({ tours: [doc] });
    await act(async () => {
      await wt.load();
      wt.start("doc", { params: {} });
    });
    const card = screen.getByRole("dialog", { name: "Press Save" });
    expect(card.querySelector("b")?.textContent).toBe("Save");
    expect(card.querySelector("code")?.textContent).toBe("Ctrl");
    expect(card.querySelector("script")).toBeNull();
    expect(card.textContent).toContain("<script>x</script>");
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
  });

  test("plainText and renderRich", () => {
    expect(plainText("a <b>b <i>c</i></b> <u>d</u> <b>open")).toBe("a b c <u>d</u> <b>open");
    const { container } = render(<p>{renderRich("x <kbd>Esc</kbd>", { kbd: (c) => <em>{c}</em> })}</p>);
    expect(container.querySelector("em")?.textContent).toBe("Esc");
  });
});
