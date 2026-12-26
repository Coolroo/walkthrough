import { containsText } from "./messages.js";
import { matchRoute, type ParamPatterns } from "./routes.js";
import type { ProgressSnapshot, Tour, TourProgress } from "./types.js";

const ID = /^[a-z0-9-]{1,64}$/;

/**
 * A tour, checked as it is defined: ids of the right shape and unique, a
 * version of at least 1, at least one step, a `go` step with a route and a
 * `wait` step with a condition. A broken tour throws at import, so its
 * test and the build fail, never a person's run. Kinds are not checked
 * here: a host registers its own on its walkthrough.
 */
export function defineTour<T extends Tour>(tour: T): T {
  const problems: string[] = [];
  if (!ID.test(tour.id)) problems.push(`id "${tour.id}"`);
  if (!Number.isInteger(tour.version) || tour.version < 1) {
    problems.push(`version ${tour.version}`);
  }
  if (tour.steps.length === 0) problems.push("no steps");
  const seen = new Set<string>();
  for (const s of tour.steps) {
    if (!ID.test(s.id) || seen.has(s.id)) problems.push(`step "${s.id}"`);
    seen.add(s.id);
    if (s.kind === "go" && typeof s.route !== "string") {
      problems.push(`go step "${s.id}" has no route`);
    }
    if (s.kind === "wait" && !s.until) {
      problems.push(`wait step "${s.id}" has no condition`);
    }
    if (s.timeout !== undefined && !(s.timeout > 0)) {
      problems.push(`step "${s.id}" timeout`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`walkthrough: tour ${tour.id}: ${problems.join(", ")}`);
  }
  return tour;
}

/** What a panel row shows for one tour, and the buttons it offers. */
export type RowState =
  | { at: "new" }
  /** Left part way: Resume (at `step`, an index) and Start over. */
  | { at: "started"; step: number }
  /** Finished; `marked`: marked as completed without a run. */
  | { at: "done"; marked?: boolean }
  | { at: "skipped" };

/** The saved row of `tour`, of any version, or `null`. */
export function rowOf(
  tour: Pick<Tour, "id">,
  rows: readonly TourProgress[],
): TourProgress | null {
  return rows.find((r) => r.id === tour.id) ?? null;
}

/**
 * Where the person is in `tour`. A row of another version is a tour whose
 * steps changed: it is new again. "Not now" (`declined`) reads as new.
 */
export function rowState(
  tour: Pick<Tour, "id" | "version" | "steps">,
  rows: readonly TourProgress[],
): RowState {
  const row = rowOf(tour, rows);
  if (!row || row.version !== tour.version) return { at: "new" };
  switch (row.status) {
    case "done":
      return row.marked ? { at: "done", marked: true } : { at: "done" };
    case "skipped":
      return { at: "skipped" };
    case "started": {
      const i = tour.steps.findIndex((s) => s.id === row.step);
      return { at: "started", step: Math.max(0, i) };
    }
    case "declined":
      return { at: "new" };
  }
}

/** "n of m done": tours finished (run or marked) at their current version. */
export function doneCount(
  tours: readonly Tour[],
  rows: readonly TourProgress[],
): { done: number; total: number } {
  const done = tours.filter((t) => rowState(t, rows).at === "done").length;
  return { done, total: tours.length };
}

/** The tours for the page at `path` ("For this page"). */
export function forPage(
  tours: readonly Tour[],
  path: string,
  patterns: ParamPatterns = {},
): Tour[] {
  return tours.filter((t) => !!t.page && matchRoute(t.page, path, {}, patterns));
}

/** Whether any tour has no row yet: a launcher's dot. */
export function anyNew(
  tours: readonly Tour[],
  rows: readonly TourProgress[],
): boolean {
  return tours.some((t) => rowOf(t, rows) === null);
}

/**
 * The tour to offer on the page at `path`, or `null`. A tour never starts
 * by itself: it is offered, with the offers switch on, nothing running,
 * and no row for it at all. Once started, finished, marked as completed,
 * skipped or declined ("Not now"), it is never offered again.
 */
export function offerFor(input: {
  tours: readonly Tour[];
  path: string;
  progress: ProgressSnapshot | null;
  running: boolean;
  patterns?: ParamPatterns;
}): Tour | null {
  const p = input.progress;
  if (!p?.switches.offers || input.running) return null;
  return (
    forPage(input.tours, input.path, input.patterns).find(
      (t) => rowOf(t, p.tours) === null,
    ) ?? null
  );
}

/**
 * The tours whose words hold every word of `query`, compared as `locale`
 * reads them, case and accents ignored; `words` gives a tour's words in
 * the person's language. An empty query finds them all.
 */
export function searchTours(
  tours: readonly Tour[],
  query: string,
  words: (t: Tour) => string,
  locale = "en",
): Tour[] {
  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...tours];
  return tours.filter((t) => {
    const text = words(t);
    return terms.every((term) => containsText(text, term, locale));
  });
}
