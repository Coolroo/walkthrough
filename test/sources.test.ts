import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createWalkthrough,
  filterSource,
  fromMap,
  httpSource,
  loadTours,
  memoryActiveStep,
  memoryProgress,
  mergeSources,
  staticSource,
  textOf,
  TOUR_SCHEMA,
  validateTour,
  type SourceReport,
  type Tour,
  type TourSource,
} from "../src/core/index.js";
import { fsSource, s3Source, sqlSource, type S3Client } from "../src/sources/node/index.js";
import { fakeAnchors, fakeRouter, settle } from "./helpers.js";

/** A tour as a source would hold it: pure data, its words inside. */
function doc(id: string, version = 1, over: Partial<Tour> = {}): Tour {
  return {
    id,
    version,
    title: { key: "title" },
    group: "start",
    steps: [
      { id: "one", kind: "show", anchor: "a", title: { key: "steps.one.title" } },
      { id: "two", kind: "wait", until: { type: "visible", anchor: "b" } },
    ],
    messages: {
      en: { title: `Tour ${id}`, steps: { one: { title: "First <b>part</b>" } } },
      "fr-CA": { title: `Visite ${id}`, steps: { one: { title: "Première <b>partie</b>" } } },
    },
    ...over,
  };
}

const reports = () => {
  const got: SourceReport[] = [];
  return { got, onReport: (r: SourceReport) => got.push(r) };
};

describe("validateTour", () => {
  test("a good document passes, nested words included", () => {
    const r = validateTour(doc("good"), {
      kinds: [],
      conditions: [],
      anchors: ["a", "b"],
      locales: ["en", "fr-CA"],
    });
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
  });

  test("unknown kinds, conditions and anchors are errors when the host gives its registry", () => {
    const bad = doc("bad", 1, {
      steps: [
        { id: "one", kind: "hover", anchor: "zz" },
        { id: "two", kind: "wait", until: { type: "all", of: [{ type: "serverPhase" }, { type: "moon" }] } },
      ],
    });
    const r = validateTour(bad, { kinds: [], conditions: ["serverPhase"], anchors: ["a"] });
    expect(r.ok).toBe(false);
    expect(r.problems.map((p) => `${p.code} ${p.path}`)).toEqual([
      "kind steps[0].kind",
      "anchor steps[0].anchor",
      "condition steps[1].until.of[1].type",
    ]);
    // A source that does not know the host's registry checks the shape only.
    expect(validateTour(bad).ok).toBe(true);
  });

  test("words missing in a locale, a tag that is not allowed, and broken braces", () => {
    const d = doc("words");
    const fr = d.messages!["fr-CA"] as Record<string, unknown>;
    delete fr.title;
    (d.messages!.en as Record<string, unknown>).title = "Go <a href=x>here</a> {name";
    const r = validateTour(d, { locales: ["en", "fr-CA", "de"] });
    const lines = r.problems.map((p) => `${p.code} ${p.message}`);
    expect(lines).toContain('words "title" has no words in fr-CA');
    expect(lines).toContain('words "title" has no words in de');
    expect(lines).toContain("tag tag <a> is not allowed in words");
    expect(lines).toContain("words braces do not match");
    expect(lines).toContain("words no words in de");
  });

  test("shape: ids, version, steps, routes, waits and state forms", () => {
    const r = validateTour({
      id: "Bad Id",
      version: 0,
      title: "x",
      steps: [
        { id: "a", kind: "go" },
        { id: "a", kind: "wait" },
        { id: "s", kind: "state", by: "phase", forms: { on: { kind: "state" } } },
      ],
    });
    expect(r.problems.map((p) => p.path)).toEqual([
      "id",
      "version",
      "steps[0].route",
      "steps[1].id",
      "steps[1].until",
      "steps[2].forms.on.kind",
    ]);
    expect(validateTour("not a tour").ok).toBe(false);
  });

  test("a changed tour needs a higher version, and a version never goes down", () => {
    const v1 = doc("v", 2);
    const changed = doc("v", 2, { steps: [{ id: "only", kind: "show" }] });
    expect(validateTour(changed, { previous: v1 }).problems[0]?.code).toBe("version");
    expect(validateTour(doc("v", 1), { previous: v1 }).problems[0]?.message).toContain("below");
    expect(validateTour(doc("v", 3, { steps: changed.steps }), { previous: v1 }).ok).toBe(true);
    // Words alone may change at the same version.
    expect(validateTour(doc("v", 2, { title: "New words" }), { previous: v1 }).ok).toBe(true);
  });

  test("a document with no words of its own names the host's keys", () => {
    const host = doc("host", 1, { messages: undefined });
    expect(validateTour(host, { locales: ["en"] }).ok).toBe(true);
    const own = validateTour(doc("own"), { hostKey: (k) => k === "title", locales: ["en"] });
    expect(own.ok).toBe(true);
  });

  test("the JSON Schema names what every tour must have", () => {
    expect(TOUR_SCHEMA.required).toEqual(["id", "version", "title", "steps"]);
    expect(JSON.parse(JSON.stringify(TOUR_SCHEMA)).$defs.step.allOf.length).toBe(5);
  });
});

describe("a tour's own words", () => {
  test("resolve flat or nested, in the reader's locale, then its language, then English", () => {
    const d = doc("w");
    const fr = fromMap({}, { locale: "fr-CA" });
    expect(textOf(fr, { key: "steps.one.title" }, {}, d.messages)).toBe("Première <b>partie</b>");
    expect(textOf(fromMap({}, { locale: "de" }), { key: "title" }, {}, d.messages)).toBe("Tour w");
    expect(textOf(fr, { key: "x.y" }, {}, { en: { "x.y": "flat" } })).toBe("flat");
  });
});

describe("staticSource, mergeSources, filterSource", () => {
  test("a later source wins for the same id unless an earlier one has a higher version", async () => {
    const base = staticSource([doc("a", 1), doc("b", 3), doc("c", 1)]);
    const top = staticSource([doc("a", 1, { group: "top" }), doc("b", 2, { group: "top" })]);
    const merged = mergeSources([base, top]);
    const list = await merged.list();
    expect(list.map((s) => `${s.id}@${s.version}:${s.group}`).sort()).toEqual([
      "a@1:top",
      "b@3:start",
      "c@1:start",
    ]);
    expect((await merged.get("a"))?.group).toBe("top");
    expect((await merged.get("b"))?.version).toBe(3);
    expect(await merged.get("zz")).toBeNull();
  });

  test("a source that fails is reported and passed over", async () => {
    const broken: TourSource = {
      list: () => Promise.reject(new Error("down")),
      get: () => Promise.reject(new Error("down")),
    };
    const { got, onReport } = reports();
    const merged = mergeSources([staticSource([doc("a")]), broken], { onReport });
    expect((await merged.list()).map((s) => s.id)).toEqual(["a"]);
    expect((await merged.get("a"))?.id).toBe("a");
    expect(got[0]).toMatchObject({ type: "failed", what: "index" });
    await expect(mergeSources([broken]).list()).rejects.toThrow("every source failed");
  });

  test("a filter sees the summary in list and the document in get", async () => {
    const src = staticSource([
      doc("dev", 1, { audience: { environments: ["dev"] } }),
      doc("all"),
    ]);
    const onSide = filterSource(src, (t, ctx) => {
      const envs = (t.audience as { environments?: string[] } | undefined)?.environments;
      return !envs || envs.includes(ctx?.environment ?? "");
    });
    expect((await onSide.list({ environment: "staging" })).map((s) => s.id)).toEqual(["all"]);
    expect(await onSide.get("dev", { environment: "staging" })).toBeNull();
    expect((await onSide.get("dev", { environment: "dev" }))?.id).toBe("dev");
  });

  test("loadTours drops an invalid tour, reports it, and keeps the rest", async () => {
    const { got, onReport } = reports();
    const tours = await loadTours(
      staticSource([doc("ok"), doc("bad", 1, { steps: [{ id: "x", kind: "hover" }] })]),
      {},
      { validate: { kinds: [] }, onReport },
    );
    expect(tours.map((t) => t.id)).toEqual(["ok"]);
    expect(got).toMatchObject([{ type: "invalid", id: "bad" }]);
  });
});

/** A fake server: files by path, an ETag per file, and a switch to fail. */
function fakeHttp(files: Record<string, unknown>) {
  const calls: { url: string; inm: string | null }[] = [];
  let down = false;
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, inm: headers.get("if-none-match") });
    if (down) throw new Error("connection refused");
    const path = new URL(url).pathname;
    if (!(path in files)) return new Response("", { status: 404 });
    const body = JSON.stringify(files[path]);
    const etag = `"${body.length}-${Bun.hash(body)}"`;
    if (headers.get("if-none-match") === etag) return new Response(null, { status: 304 });
    return new Response(body, { status: 200, headers: { etag } });
  }) as typeof fetch;
  return {
    fetch: f,
    calls,
    files,
    set down(v: boolean) {
      down = v;
    },
  };
}

describe("httpSource", () => {
  test("an index and documents, kept for the TTL, then asked with If-None-Match", async () => {
    const http = fakeHttp({
      "/t/index.json": { tours: [{ id: "a", version: 1 }] },
      "/t/tours/a.json": doc("a"),
    });
    let now = 0;
    const src = httpSource({ url: "https://x.test/t/index.json", fetch: http.fetch, ttl: 1000, now: () => now });
    expect((await loadTours(src)).map((t) => t.id)).toEqual(["a"]);
    expect(http.calls.length).toBe(2);
    await loadTours(src);
    expect(http.calls.length).toBe(2);
    now = 2000;
    expect((await loadTours(src))[0]?.title).toEqual({ key: "title" });
    expect(http.calls.slice(2).map((c) => c.inm !== null)).toEqual([true, true]);
  });

  test("a failing fetch keeps the last good copy, and says so", async () => {
    const http = fakeHttp({
      "/t/index.json": { tours: [{ id: "a", version: 1 }] },
      "/t/tours/a.json": doc("a"),
    });
    let now = 0;
    const { got, onReport } = reports();
    const src = httpSource({ url: "https://x.test/t/index.json", fetch: http.fetch, ttl: 10, now: () => now, onReport });
    await loadTours(src);
    http.down = true;
    now = 100;
    expect((await loadTours(src)).map((t) => t.id)).toEqual(["a"]);
    expect(got.map((r) => r.type === "failed" && `${r.what} ${r.stale}`)).toEqual(["index true", "a true"]);
    // With nothing good yet, the source fails, and a merge passes over it.
    const fresh = httpSource({ url: "https://x.test/t/index.json", fetch: http.fetch });
    await expect(fresh.list()).rejects.toThrow("connection refused");
  });

  test("an invalid document is dropped with a report; a bad new copy keeps the good one", async () => {
    const http = fakeHttp({
      "/t/index.json": { tours: [{ id: "a", version: 1 }, { id: "b", version: 1 }, { version: 2 }] },
      "/t/tours/a.json": doc("a"),
      "/t/tours/b.json": { id: "b", version: 1, title: "B", steps: [] },
    });
    let now = 0;
    const { got, onReport } = reports();
    const src = httpSource({ url: "https://x.test/t/index.json", fetch: http.fetch, ttl: 10, now: () => now, onReport });
    expect((await loadTours(src)).map((t) => t.id)).toEqual(["a"]);
    expect(got.map((r) => r.type === "invalid" && r.id)).toEqual([null, "b"]);
    http.files["/t/tours/a.json"] = { id: "a", version: 1, steps: "broken" };
    now = 100;
    expect((await loadTours(src)).map((t) => t.id)).toEqual(["a"]);
  });
});

describe("server sources", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const folder = () => {
    const d = mkdtempSync(join(tmpdir(), "wt-src-"));
    dirs.push(d);
    return d;
  };

  test("fsSource: every *.json in a folder, a bad file dropped and reported", async () => {
    const dir = folder();
    writeFileSync(join(dir, "a.json"), JSON.stringify(doc("a")));
    writeFileSync(join(dir, "b.json"), "{ not json");
    writeFileSync(join(dir, "c.json"), JSON.stringify({ id: "c", version: 1 }));
    writeFileSync(join(dir, "notes.txt"), "ignored");
    const { got, onReport } = reports();
    const tours = await loadTours(fsSource({ dir, onReport }));
    expect(tours.map((t) => t.id)).toEqual(["a"]);
    expect(got.map((r) => r.type === "invalid" && (r.id ?? r.problems[0]?.path))).toEqual([
      join(dir, "b.json"),
      "c",
    ]);
  });

  test("fsSource: the published layout, index.json and tours/<id>.json", async () => {
    const dir = folder();
    mkdirSync(join(dir, "tours"));
    writeFileSync(join(dir, "index.json"), JSON.stringify({ tours: [{ id: "a", version: 1 }] }));
    writeFileSync(join(dir, "tours", "a.json"), JSON.stringify(doc("a")));
    const src = fsSource({ dir });
    expect((await src.get("a"))?.id).toBe("a");
  });

  test("s3Source: the index through the host's two-method client, the last good copy on a failure", async () => {
    const objects = new Map<string, string>([
      ["tutorials/dev/index.json", JSON.stringify({ tours: [{ id: "a", version: 1 }] })],
      ["tutorials/dev/tours/a.json", JSON.stringify(doc("a"))],
    ]);
    let down = false;
    const asked: string[] = [];
    const client: S3Client = {
      list: async ({ prefix }) => [...objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      get: async ({ bucket, key }) => {
        asked.push(`${bucket}/${key}`);
        if (down) throw new Error("503");
        return objects.get(key) ?? null;
      },
    };
    let now = 0;
    const { got, onReport } = reports();
    const src = s3Source({ client, bucket: "bp", prefix: "tutorials/dev/", ttl: 10, now: () => now, onReport });
    expect((await loadTours(src)).map((t) => t.id)).toEqual(["a"]);
    expect(asked).toEqual(["bp/tutorials/dev/index.json", "bp/tutorials/dev/tours/a.json"]);
    down = true;
    now = 100;
    expect((await loadTours(src)).map((t) => t.id)).toEqual(["a"]);
    expect(got.every((r) => r.type === "failed" && r.stale)).toBe(true);
    // No index: every tours/*.json is read.
    objects.delete("tutorials/dev/index.json");
    down = false;
    const noIndex = s3Source({ client, bucket: "bp", prefix: "tutorials/dev/" });
    expect((await loadTours(noIndex)).map((t) => t.id)).toEqual(["a"]);
  });

  test("sqlSource: rows as text, objects or { document }, through the host's query", async () => {
    const { got, onReport } = reports();
    const src = sqlSource({
      query: async (ctx) => [
        JSON.stringify(doc("a")),
        doc("b"),
        { document: JSON.stringify(doc("c", 1, { group: ctx?.locale })) },
        "{ nope",
      ],
      onReport,
    });
    const tours = await loadTours(src, { locale: "fr-CA" });
    expect(tours.map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(tours[2]?.group).toBe("fr-CA");
    expect(got.length).toBe(1);
  });
});

describe("a walkthrough on a source", () => {
  function make(source: TourSource, over: Record<string, unknown> = {}) {
    const anchors = fakeAnchors();
    anchors.present.add("a");
    return createWalkthrough({
      source,
      anchors,
      router: fakeRouter("/"),
      progress: memoryProgress(),
      active: memoryActiveStep(),
      ...over,
    });
  }

  test("loads its tours, drops one its registry does not know, and tells why", async () => {
    const wt = make(
      staticSource([doc("a"), doc("b", 1, { steps: [{ id: "x", kind: "hover" }] })]),
    );
    const invalid: string[] = [];
    wt.on("invalid", (e) => invalid.push(`${e.id}: ${e.problems[0]?.message}`));
    expect(wt.getState().tours).toBe("loading");
    await wt.load();
    expect(wt.getState().tours).toBe("ready");
    expect(wt.tours().map((t) => t.id)).toEqual(["a"]);
    expect(invalid).toEqual(['b: unknown kind "hover"']);
    expect(wt.text(wt.tour("a")!.title, undefined, wt.tour("a"))).toBe("Tour a");
  });

  test("a host condition is known once registered", async () => {
    const t = doc("h", 1, { steps: [{ id: "w", kind: "wait", until: { type: "serverPhase", in: ["running"] } }] });
    const without = make(staticSource([t]));
    await without.load();
    expect(without.tours()).toEqual([]);
    const withIt = make(staticSource([t]), { conditions: { serverPhase: () => false } });
    await withIt.load();
    expect(withIt.tours().map((x) => x.id)).toEqual(["h"]);
  });

  test("a failed load keeps the tours it had, and the bundled ones until then", async () => {
    let fail = false;
    let changed: (() => void) | null = null;
    const src: TourSource = {
      list: async () => {
        if (fail) throw new Error("down");
        return [{ id: "a", version: 1, title: "x" }];
      },
      get: async (id) => (id === "a" ? doc("a") : null),
      subscribe: (fn) => {
        changed = fn;
        return () => {};
      },
    };
    const errors: string[] = [];
    const wt = make(src, { tours: [doc("bundled")] });
    wt.on("error", (e) => errors.push(e.where));
    expect(wt.tours().map((t) => t.id)).toEqual(["bundled"]);
    await wt.load();
    expect(wt.tours().map((t) => t.id)).toEqual(["a"]);
    fail = true;
    changed!();
    await settle();
    expect(wt.tours().map((t) => t.id)).toEqual(["a"]);
    expect(errors).toEqual(["tour source"]);
  });

  test("asks the source again in the new language, and restores a kept run", async () => {
    const asked: (string | undefined)[] = [];
    const src: TourSource = {
      list: async (ctx) => {
        asked.push(ctx?.locale);
        return [{ id: "a", version: 1, title: "x" }];
      },
      get: async () => doc("a"),
    };
    const active = memoryActiveStep();
    active.save({ tour: "a", version: 1, step: 1, params: {} });
    const wt = make(src, { active, messages: fromMap({}, { locale: "en" }) });
    await wt.load();
    expect(wt.getState().run?.step).toBe(1);
    wt.setMessages(fromMap({}, { locale: "fr-CA" }));
    await settle();
    expect(asked).toEqual(["en", "fr-CA"]);
  });

  test("a new version from the source starts the run again; a tour gone ends it", async () => {
    let version = 1;
    let gone = false;
    let changed: (() => void) | null = null;
    const src: TourSource = {
      list: async () => (gone ? [] : [{ id: "a", version, title: "x" }]),
      get: async () => doc("a", version),
      subscribe: (fn) => ((changed = fn), () => {}),
    };
    const wt = make(src);
    await wt.load();
    wt.start("a", { params: {} });
    wt.next();
    version = 2;
    changed!();
    await settle();
    await settle();
    expect(wt.getState().run).toMatchObject({ version: 2, step: 0 });
    expect(wt.getState().restarted).toBe(true);
    gone = true;
    changed!();
    await settle();
    await settle();
    expect(wt.getState().run).toBeNull();
  });
});
