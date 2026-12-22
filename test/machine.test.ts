import { describe, expect, test } from "bun:test";

import type { AnalyticsEvent, ProgressStore, Tour } from "../src/core/index.js";
import { make, settle, tour } from "./helpers.js";

describe("the state machine", () => {
  test("a tour cannot start without the parameter it needs", async () => {
    const { wt } = make();
    await wt.load();
    expect(wt.canStart(tour).ok).toBe(false);
    expect(wt.start("basics")).toBe(false);
    wt.setContext({ project: "p-1" });
    expect(wt.canStart(tour)).toEqual({ ok: true, params: { project: "p-1" } });
  });

  test("go, show, click, wait and finish, with progress kept at each step", async () => {
    const events: AnalyticsEvent["type"][] = [];
    const { wt, router, anchors, progress } = make({
      analytics: { track: (e) => events.push(e.type) },
    });
    await wt.load();
    wt.setContext({ project: "p-1" });
    expect(wt.start("basics")).toBe(true);
    expect(wt.current()?.step.id).toBe("open");

    router.go("/projects/p-1");
    expect(wt.evaluate()).toBe(true);
    expect(wt.current()?.step.id).toBe("intro");
    wt.next();
    expect(wt.current()?.step.id).toBe("press");

    anchors.present.add("project.save");
    const save = anchors.find("project.save")!;
    wt.click(document.body);
    expect(wt.current()?.step.id).toBe("press");
    wt.click(save);
    expect(wt.current()?.step.id).toBe("wait");

    wt.setContext({ phase: "ready" });
    wt.evaluate();
    expect(wt.current()?.step.id).toBe("last");
    wt.next();
    expect(wt.getState().card).toBe("done");
    await settle();
    const saved = await progress.load();
    expect(saved.tours[0]).toMatchObject({ id: "basics", status: "done" });
    expect(events).toContain("started");
    expect(events).toContain("finished");
    expect(events.filter((e) => e === "step_shown")).toHaveLength(5);
  });

  test("a step whose condition already holds passes at once", async () => {
    const { wt, router } = make();
    await wt.load();
    router.go("/projects/p-1");
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    expect(wt.current()?.step.id).toBe("intro");
  });

  test("back goes to the last step moved on by hand", async () => {
    const { wt, router, anchors } = make();
    await wt.load();
    router.go("/projects/p-1");
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    wt.next();
    expect(wt.canGoBack()).toBe(true);
    wt.back();
    expect(wt.current()?.step.id).toBe("intro");
    expect(wt.canGoBack()).toBe(false);
    expect(anchors.find("x")).toBeNull();
  });

  test("skip asks first, then keeps the tour as skipped at its step", async () => {
    const skips: string[] = [];
    const { wt, progress } = make({ hooks: { onSkip: (e) => skips.push(e.step.id) } });
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    wt.askSkip();
    expect(wt.getState().card).toBe("skip");
    wt.askSkip(false);
    expect(wt.getState().card).toBe("step");
    wt.skip();
    expect(wt.getState().run).toBeNull();
    await settle();
    expect((await progress.load()).tours[0]).toMatchObject({ status: "skipped", step: "open" });
    expect(skips).toEqual(["open"]);
  });

  test("a time limit is said once; skip step moves on", async () => {
    const { wt, router, tick } = make();
    await wt.load();
    router.go("/projects/p-1");
    wt.setContext({ project: "p-1" });
    wt.start("basics", { step: 3 });
    expect(wt.current()?.step.id).toBe("wait");
    tick(6000);
    wt.evaluate();
    expect(wt.getState().timedOut).toBe(true);
    wt.skipStep();
    expect(wt.current()?.step.id).toBe("last");
  });

  test("resume, restart, decline, rate and the switches", async () => {
    const { wt, router } = make();
    await wt.load();
    router.go("/projects/p-1");
    wt.setContext({ project: "p-1" });
    wt.start("basics", { step: 2 });
    wt.close();
    expect(wt.getState().progress?.tours[0]?.step).toBe("press");
    wt.resume("basics");
    expect(wt.current()?.step.id).toBe("press");
    wt.restart("basics");
    expect(wt.current()?.step.id).toBe("intro");
    wt.close();
    wt.decline("basics");
    expect(wt.getState().progress?.tours[0]?.status).toBe("declined");
    wt.rate(true, "basics");
    expect(wt.getState().progress?.tours[0]?.helpful).toBe(true);
    wt.setSwitch("offers", false);
    expect(wt.getState().progress?.switches).toEqual({ offers: false, marks: true });
  });

  test("a reload opens the same step; a changed tour starts again", async () => {
    const first = make();
    await first.wt.load();
    first.wt.setContext({ project: "p-1" });
    first.wt.start("basics", { step: 1 });
    const kept = first.active.load();
    expect(kept).toMatchObject({ tour: "basics", step: 1, params: { project: "p-1" } });

    const again = make({ active: first.active });
    await again.wt.load();
    expect(again.wt.getState().run?.step).toBe(1);

    const changed = make({ active: first.active, tours: [{ ...tour, version: 2 }] });
    await changed.wt.load();
    expect(changed.wt.getState()).toMatchObject({ restarted: true, run: { step: 0, version: 2 } });
  });

  test("a write that fails is kept and tried again, in order", async () => {
    let fail = true;
    const seen: string[] = [];
    const store: ProgressStore = {
      load: async () => ({ tours: [], switches: { offers: true, marks: true } }),
      save: async (c) => {
        if (fail) throw new Error("offline");
        seen.push(c.tour?.status ?? "switch");
      },
    };
    const errors: string[] = [];
    const { wt } = make({ progress: store });
    wt.on("error", (e) => errors.push(e.where));
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    wt.askSkip();
    wt.skip();
    await settle();
    expect(errors).toContain("save progress");
    expect(wt.pending()).toBe(2);
    fail = false;
    await new Promise((r) => setTimeout(r, 1100));
    expect(wt.pending()).toBe(0);
    expect(seen).toEqual(["started", "skipped"]);
  });

  test("beforeStep may pass a step; events reach listeners", async () => {
    const steps: string[] = [];
    const { wt, router } = make({
      hooks: { beforeStep: (e) => (e.step.id === "intro" ? false : undefined) },
    });
    wt.on("step", (e) => steps.push(e.stepId));
    await wt.load();
    router.go("/projects/p-1");
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    expect(wt.current()?.step.id).toBe("press");
    expect(steps).toEqual(["open", "press"]);
  });
});

describe("waits, state forms and fields (phase 2)", () => {
  const states: Tour = {
    id: "states",
    version: 1,
    title: "States",
    steps: [
      {
        id: "load",
        kind: "state",
        by: "phase",
        forms: {
          running: {
            kind: "click",
            anchor: "restart",
            until: { type: "context", field: "phase", in: ["running"], after: ["busy"] },
          },
          stopped: { kind: "show", anchor: "note" },
          busy: {
            kind: "wait",
            until: { type: "context", field: "phase", in: ["running", "stopped"] },
            timeout: 10,
            slow: "Still busy",
          },
        },
      },
      { id: "end", kind: "show" },
    ],
  };

  test("a state step follows the phase; each new form starts its time limit again", async () => {
    const { wt, tick } = make({ tours: [states] });
    await wt.load();
    wt.setContext({ phase: "busy" });
    wt.start("states", { params: {} });
    expect(wt.current()?.step.kind).toBe("wait");
    tick(11_000);
    wt.evaluate();
    expect(wt.getState().timedOut).toBe(true);
    expect(wt.getState().form).toBe("busy");
    // Busy, then running: the restart already happened, so it passes.
    wt.setContext({ phase: "running" });
    wt.evaluate();
    expect(wt.current()?.step.id).toBe("end");
  });

  test("running from the start waits for the press, or for a restart", async () => {
    const { wt } = make({ tours: [states] });
    await wt.load();
    wt.setContext({ phase: "running" });
    wt.start("states", { params: {} });
    expect(wt.current()?.step.kind).toBe("click");
    expect(wt.getState().form).toBe("running");
    wt.setContext({ phase: "busy" });
    expect(wt.current()?.step.kind).toBe("wait");
    expect(wt.getState().timedOut).toBe(false);
    wt.setContext({ phase: "running" });
    wt.evaluate();
    expect(wt.current()?.step.id).toBe("end");
  });

  test("a fill step on a password is passed and reported", async () => {
    const pw = document.createElement("input");
    pw.type = "password";
    const t: Tour = {
      id: "pw",
      version: 1,
      title: "PW",
      steps: [
        { id: "type", kind: "fill", anchor: "secret" },
        { id: "end", kind: "show" },
      ],
    };
    const errors: string[] = [];
    const { wt, anchors } = make({ tours: [t] });
    anchors.present.add("secret");
    anchors.els.set("secret", pw);
    wt.on("error", (e) => errors.push(e.where));
    await wt.load();
    wt.start("pw", { params: {} });
    expect(wt.current()?.step.id).toBe("end");
    expect(errors).toEqual(["sensitive field"]);
    // A host's own mark too.
    const marked = document.createElement("input");
    marked.setAttribute("data-redact", "");
    const host = make({ tours: [t], sensitive: (el) => el.matches("[data-redact]") });
    host.anchors.present.add("secret");
    host.anchors.els.set("secret", marked);
    await host.wt.load();
    host.wt.start("pw", { params: {} });
    expect(host.wt.current()?.step.id).toBe("end");
  });

  test("anchor_missing is counted only with an analytics sink", async () => {
    const plain = make();
    await plain.wt.load();
    plain.wt.setContext({ project: "p-1" });
    plain.wt.start("basics");
    expect(plain.wt.analytics).toBeNull();
    plain.wt.anchorMissing();
    const events: string[] = [];
    const counted = make({ analytics: { track: (e) => events.push(e.type) } });
    await counted.wt.load();
    counted.wt.setContext({ project: "p-1" });
    counted.wt.start("basics");
    counted.wt.anchorMissing();
    expect(events).toContain("anchor_missing");
  });

  test("stop asks to leave, as Skip does", async () => {
    const { wt } = make();
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics");
    wt.stop();
    expect(wt.getState().card).toBe("skip");
  });
});

describe("a click that replaces its control", () => {
  test("is decided at the press, and moves on after the page had it", async () => {
    const { wt, anchors } = make();
    await wt.load();
    wt.setContext({ project: "p-1" });
    wt.start("basics", { step: 2 });
    anchors.present.add("project.save");
    const save = anchors.find("project.save")!;
    let go: (() => void) | null = null;
    wt.clickThen(save, (g) => (go = g));
    // The page answers the press by drawing something else.
    anchors.present.delete("project.save");
    expect(wt.current()?.step.id).toBe("press");
    go!();
    expect(wt.current()?.step.id).toBe("wait");
  });
});
