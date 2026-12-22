import { describe, expect, test } from "bun:test";

import {
  dataAttributeAnchors,
  defaultMessages,
  defineTour,
  doneCount,
  matchRoute,
  offerFor,
  parseActiveRun,
  placeCard,
  routeFor,
  routeParams,
  rowState,
  searchTours,
  Registry,
  type Env,
} from "../src/core/index.js";
import { fakeAnchors, fakeRouter, tour } from "./helpers.js";

describe("routes", () => {
  test("a parameter matches its pattern, or the run's value", () => {
    const p = { project: /^p-\d+$/ };
    expect(matchRoute("/projects/[project]", "/projects/p-1", {}, p)).toBe(true);
    expect(matchRoute("/projects/[project]", "/projects/new", {}, p)).toBe(false);
    expect(matchRoute("/projects/:project", "/projects/p-1/", { project: "p-1" })).toBe(true);
    expect(matchRoute("/projects/[project]", "/projects/p-2", { project: "p-1" })).toBe(false);
    expect(matchRoute("/a", "/a?x=1#y")).toBe(true);
    expect(routeParams("/projects/[project]/x", "/projects/p-9/x", p)).toEqual({ project: "p-9" });
    expect(routeFor("/projects/[project]/x", { project: "p 1" })).toBe("/projects/p%201/x");
    expect(routeFor("/projects/[project]", {})).toBeNull();
  });
});

describe("defineTour", () => {
  test("refuses a tour that could never run", () => {
    expect(() => defineTour({ ...tour, id: "Bad Id" })).toThrow(/id/);
    expect(() => defineTour({ ...tour, version: 0 })).toThrow(/version/);
    expect(() => defineTour({ ...tour, steps: [] })).toThrow(/no steps/);
    expect(() =>
      defineTour({ ...tour, steps: [{ id: "a", kind: "show" }, { id: "a", kind: "show" }] }),
    ).toThrow(/step "a"/);
    expect(() => defineTour({ ...tour, steps: [{ id: "g", kind: "go" }] })).toThrow(/route/);
    expect(() => defineTour({ ...tour, steps: [{ id: "w", kind: "wait" }] })).toThrow(/condition/);
    expect(defineTour(tour)).toBe(tour);
  });
});

describe("progress helpers", () => {
  const row = (status: "started" | "done" | "skipped" | "declined", step: string | null, version = 1) => ({
    id: "basics", version, status, step, helpful: null, at: 1,
  });
  test("row state per status, and a new version is new again", () => {
    expect(rowState(tour, [])).toEqual({ at: "new" });
    expect(rowState(tour, [row("started", "press")])).toEqual({ at: "started", step: 2 });
    expect(rowState(tour, [row("done", null)])).toEqual({ at: "done" });
    expect(rowState(tour, [row("skipped", "intro")])).toEqual({ at: "skipped" });
    expect(rowState(tour, [row("declined", null)])).toEqual({ at: "new" });
    expect(rowState(tour, [row("done", null, 2)])).toEqual({ at: "new" });
    expect(doneCount([tour], [row("done", null)])).toEqual({ done: 1, total: 1 });
  });
  test("an offer: first visit, switch on, nothing running, no row at all", () => {
    const base = { tours: [tour], path: "/projects/p-1", running: false, patterns: { project: /^p-\d+$/ } };
    const progress = { tours: [], switches: { offers: true, marks: true } };
    expect(offerFor({ ...base, progress })?.id).toBe("basics");
    expect(offerFor({ ...base, progress: null })).toBeNull();
    expect(offerFor({ ...base, progress, running: true })).toBeNull();
    expect(offerFor({ ...base, progress: { ...progress, switches: { offers: false, marks: true } } })).toBeNull();
    expect(offerFor({ ...base, progress: { ...progress, tours: [row("declined", null)] } })).toBeNull();
    expect(offerFor({ ...base, path: "/projects", progress })).toBeNull();
  });
  test("search folds case and accents, every word must be there", () => {
    const words = () => "Découvrir le Serveur";
    expect(searchTours([tour], "decouvrir serveur", words)).toHaveLength(1);
    expect(searchTours([tour], "serveur absent", words)).toHaveLength(0);
    expect(searchTours([tour], "  ", words)).toHaveLength(1);
  });
});

describe("registry", () => {
  const env = (over: Partial<Env> = {}): Env => ({
    anchors: fakeAnchors(),
    router: fakeRouter("/projects/p-1"),
    params: { project: "p-1" },
    context: { phase: "ready" },
    signals: new Set(["saved"]),
    patterns: {},
    ...over,
  });
  test("built-in conditions, combined", () => {
    const r = new Registry();
    const e = env();
    expect(r.check({ type: "route", route: "/projects/[project]" }, e)).toBe(true);
    expect(r.check({ type: "signal", name: "saved" }, e)).toBe(true);
    expect(r.check({ type: "context", field: "phase", in: ["ready"] }, e)).toBe(true);
    expect(r.check({ type: "all", of: [{ type: "signal", name: "saved" }, { type: "signal", name: "x" }] }, e)).toBe(false);
    expect(r.check({ type: "any", of: [{ type: "signal", name: "x" }, { type: "signal", name: "saved" }] }, e)).toBe(true);
    expect(r.check({ type: "not", of: [{ type: "signal", name: "x" }] }, e)).toBe(true);
    expect(r.check({ type: "nobody-knows" }, e)).toBe(false);
  });
  test("a host's condition and kind", () => {
    const r = new Registry();
    r.registerCondition("even", (c, e) => Number(e.context.n) % 2 === 0);
    r.registerStepKind({ kind: "count", advance: "auto", isDone: (_s, e) => Number(e.context.n) > 3 });
    expect(r.check({ type: "even" }, env({ context: { n: 4 } }))).toBe(true);
    expect(r.isDone({ id: "c", kind: "count" }, env({ context: { n: 5 } }))).toBe(true);
    expect(r.isDone({ id: "c", kind: "count" }, env({ context: { n: 1 } }))).toBe(false);
  });
  test("a state step becomes the form for the context's value", () => {
    const r = new Registry();
    const step = {
      id: "s", kind: "state", by: "phase",
      forms: { ready: { kind: "show", title: "Ready" }, other: { kind: "wait", until: { type: "never" } } },
    };
    expect(r.resolveStep(step, env()).kind).toBe("show");
    expect(r.resolveStep(step, env({ context: { phase: "busy" } })).kind).toBe("wait");
    expect(r.resolveStep(step, env()).id).toBe("s");
  });
  test("choose and fill: done when the person gave a valid value", () => {
    const r = new Registry();
    const anchors = fakeAnchors();
    anchors.present.add("f");
    const input = document.createElement("input");
    anchors.els.set("f", input);
    const e = env({ anchors });
    expect(r.isDone({ id: "x", kind: "fill", anchor: "f" }, e)).toBe(false);
    input.value = "hello";
    expect(r.isDone({ id: "x", kind: "fill", anchor: "f" }, e)).toBe(true);
  });
});

describe("adapters", () => {
  test("the data-attribute resolver: keyed, drawn, and a closed menu's holder", () => {
    document.body.innerHTML = `
      <button data-tour="tab" data-tour-key="a">A</button>
      <button data-tour="tab" data-tour-key="b">B</button>
      <button data-tour-holds="tab.more tab.hidden">More</button>`;
    for (const el of document.querySelectorAll<HTMLElement>("button")) {
      el.getBoundingClientRect = () => ({ width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });
    }
    const a = dataAttributeAnchors();
    expect(a.find("tab", "b")?.textContent).toBe("B");
    expect(a.find("tab.hidden")).toBeNull();
    expect(a.holder?.("tab.hidden")?.textContent).toBe("More");
    expect(a.holder?.("tab.none")).toBeNull();
  });
  test("default messages fill values; a stored run is checked", () => {
    expect(defaultMessages().t("wt.stepOf", { n: 2, total: 5 })).toBe("Step 2 of 5");
    expect(parseActiveRun('{"tour":"a","version":1,"step":2,"params":{"x":"1","y":2}}')).toEqual({
      tour: "a", version: 1, step: 2, params: { x: "1" },
    });
    expect(parseActiveRun('{"tour":"a"}')).toBeNull();
    expect(parseActiveRun("not json")).toBeNull();
  });
});

describe("placement", () => {
  const viewport = { width: 1200, height: 800 };
  const card = { width: 320, height: 160 };
  test("beside: below when there is room, above near the bottom, clamped, arrow at the control", () => {
    const below = placeCard({ target: { top: 100, left: 100, width: 200, height: 40 }, card, viewport });
    expect(below.side).toBe("bottom");
    expect(below.top).toBe(152);
    expect(below.left).toBe(40);
    expect(below.arrow).toBe(160);
    const above = placeCard({ target: { top: 700, left: 600, width: 100, height: 40 }, card, viewport });
    expect(above.side).toBe("top");
    const edge = placeCard({ target: { top: 100, left: 1150, width: 40, height: 40 }, card, viewport });
    expect(edge.left).toBe(1200 - 16 - 320);
  });
  test("docked on a phone, at the top when the control is low", () => {
    const phone = { width: 390, height: 800 };
    const p = placeCard({ target: { top: 100, left: 10, width: 50, height: 40 }, card, viewport: phone, phone: true });
    expect(p).toMatchObject({ docked: true, left: 16, width: 358, top: 800 - 16 - 160 });
    const low = placeCard({ target: { top: 700, left: 10, width: 50, height: 40 }, card, viewport: phone, phone: true });
    expect(low.top).toBe(16);
    const none = placeCard({ target: null, card, viewport });
    expect(none.docked).toBe(false);
    expect(none.left).toBe(440);
  });
});
