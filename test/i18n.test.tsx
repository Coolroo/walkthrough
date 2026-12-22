import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";

import {
  containsText,
  createWalkthrough,
  DEFAULT_MESSAGES,
  formatMessage,
  fromMap,
  fromNextIntl,
  memoryActiveStep,
  memoryProgress,
  placeCard,
  searchTours,
  textOf,
  type Messages,
  type Tour,
} from "../src/core/index.js";
import {
  TourHost,
  TutorialsLauncher,
  TutorialsPanel,
  WalkthroughProvider,
} from "../src/react/index.js";
import { fakeAnchors, fakeRouter } from "./helpers.js";

afterEach(cleanup);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe("the catalogue", () => {
  test("every key the code uses is in the English catalogue, and every key there is used", () => {
    const code = sources(join(import.meta.dir, "../src"))
      .filter((f) => !f.endsWith("messages.ts"))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
    const used = new Set([...code.matchAll(/"(wt\.[A-Za-z]+)"/g)].map((m) => m[1]!));
    const shipped = new Set(Object.keys(DEFAULT_MESSAGES));
    expect([...used].filter((k) => !shipped.has(k))).toEqual([]);
    expect([...shipped].filter((k) => !used.has(k))).toEqual([]);
  });

  test("ICU: plurals, select and numbers in the locale", () => {
    expect(formatMessage("{n, plural, =0 {none} one {# step} other {# steps}}", { n: 0 })).toBe("none");
    expect(formatMessage("{n, plural, one {# step} other {# steps}}", { n: 1 })).toBe("1 step");
    expect(formatMessage("{n, plural, one {# étape} other {# étapes}}", { n: 1234 }, "fr")).toBe(
      `${new Intl.NumberFormat("fr").format(1234)} étapes`,
    );
    expect(formatMessage("{s, select, on {On {x}} other {Off}}", { s: "on", x: "!" })).toBe("On !");
    expect(formatMessage("Step {n, number} of {total, number}", { n: 2, total: 5 })).toBe("Step 2 of 5");
  });

  test("a tour's text: a key, words per language, or plain", () => {
    const m = fromMap({ "tour.title": "Visite {n}" }, { locale: "fr-CA" });
    expect(textOf(m, { key: "tour.title", values: { n: 1 } })).toBe("Visite 1");
    expect(textOf(m, { locales: { en: "Tour", fr: "Visite" } })).toBe("Visite");
    expect(textOf(m, "As written")).toBe("As written");
  });

  test("next-intl: the library's keys under the host's prefix, English where it has none", () => {
    const host: Record<string, string> = { "tutorials.ui.next": "Suivant" };
    const t = Object.assign((k: string) => host[k] ?? k, { has: (k: string) => k in host });
    const m = fromNextIntl(t, { locale: "fr-CA", prefix: "tutorials.ui." });
    const wt = createWalkthrough({ tours: [], messages: m });
    expect(wt.ui("wt.next")).toBe("Suivant");
    expect(wt.ui("wt.back")).toBe("Back");
  });

  test("search is accent and case blind, as the locale reads", () => {
    expect(containsText("Découvrir le serveur", "DECOUVRIR", "fr")).toBe(true);
    const tour = { id: "a", version: 1, title: "x", steps: [{ id: "s", kind: "show" }] };
    expect(searchTours([tour], "élève", () => "Un eleve", "fr")).toHaveLength(1);
  });
});

/** A pseudo-locale: accented, 40 percent longer, in brackets. */
function pseudo(): Messages {
  const en = fromMap({});
  const accent = (s: string) =>
    s.replace(/[aeiou]/g, (c) => ({ a: "à", e: "é", i: "ï", o: "ö", u: "ü" })[c]!);
  const wrap = (s: string) => `⟦${accent(s)}${"~".repeat(Math.ceil(s.length * 0.4))}⟧`;
  return {
    t: (key, values) => wrap(en.t(key, values)),
    locale: () => "en-XA",
  };
}

const tour: Tour = {
  id: "guide",
  version: 1,
  title: { key: "guide.title" },
  summary: { key: "guide.summary" },
  page: "/home",
  steps: [{ id: "one", kind: "show", anchor: "a", title: { key: "guide.one" }, body: { key: "guide.oneBody" } }],
};

function app(messages: Messages) {
  const anchors = fakeAnchors();
  anchors.present.add("a");
  return createWalkthrough({
    tours: [tour],
    anchors,
    router: fakeRouter("/home"),
    progress: memoryProgress(),
    active: memoryActiveStep(),
    messages,
  });
}

/** Every text in the library's layers. */
function texts(): string[] {
  const out: string[] = [];
  for (const root of document.querySelectorAll(".wt-root")) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.textContent?.trim()) out.push(n.textContent.trim());
    }
    for (const el of root.querySelectorAll("[aria-label], [placeholder]")) {
      out.push(el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? "");
    }
  }
  return out;
}

describe("in another language", () => {
  test("pseudo-locale: no word on the card or the panel escapes the messages", async () => {
    const wt = app(pseudo());
    render(
      <WalkthroughProvider walkthrough={wt}>
        <TutorialsLauncher />
        <TutorialsPanel />
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
      wt.setPanel(true);
    });
    const panel = texts();
    expect(panel.length).toBeGreaterThan(5);
    expect(panel.filter((s) => !s.includes("⟦"))).toEqual([]);
    act(() => {
      wt.start("guide");
    });
    const card = texts();
    expect(card.filter((s) => !s.includes("⟦"))).toEqual([]);
  });

  test("right to left: every part says rtl, and the card and docking mirror", async () => {
    const wt = app(fromMap({}, { dir: "rtl", locale: "ar" }));
    render(
      <WalkthroughProvider walkthrough={wt}>
        <TutorialsLauncher />
        <TutorialsPanel />
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
      wt.setPanel(true);
    });
    const roots = [...document.querySelectorAll(".wt-root")];
    expect(roots.length).toBeGreaterThan(1);
    expect(roots.every((r) => r.getAttribute("dir") === "rtl")).toBe(true);
    const viewport = { width: 1200, height: 800 };
    const card = { width: 320, height: 700 };
    const target = { top: 50, left: 500, width: 100, height: 40 };
    expect(placeCard({ target, card, viewport, dir: "rtl" }).side).toBe("left");
    expect(placeCard({ target, card, viewport, dir: "ltr" }).side).toBe("right");
    expect(placeCard({ target: null, card, viewport, style: "docked", dir: "rtl" }).left).toBe(16);
  });

  test("a language change at run time draws the open step again", async () => {
    const wt = app(fromMap({ "guide.one": "One" }));
    render(
      <WalkthroughProvider walkthrough={wt}>
        <TourHost />
      </WalkthroughProvider>,
    );
    await act(async () => {
      await wt.load();
      wt.start("guide");
    });
    expect(screen.getByRole("dialog", { name: "One" })).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    act(() => wt.setMessages(fromMap({ "guide.one": "Un", "wt.done": "Terminé" }, { locale: "fr" })));
    expect(screen.getByRole("dialog", { name: "Un" })).toBeTruthy();
    expect(screen.getByText("Terminé")).toBeTruthy();
  });
});
