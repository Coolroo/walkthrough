/**
 * Tour sources: where a walkthrough's tours come from at run time, so a new
 * tutorial needs no new build of the app. A source lists the tours it has
 * and gives each document; the built-in ones are here (static, HTTP, merge,
 * filter), and the server-only ones (files, S3, SQL) are in
 * `@coolroo/walkthrough/sources/node`.
 *
 * **A source never breaks the page.** A document that fails its checks is
 * dropped and reported; a fetch that fails keeps the last good copy and is
 * reported. Content is data only (JSON), so a source can never run code.
 */
import { validateTour, type TourProblem, type ValidateOptions } from "./validate.js";
import type { Tour } from "./types.js";

/** What a source may read about who asks: to filter, or to pick words. */
export type SourceContext = {
  /** The reader's locale (`fr-CA`). */
  locale?: string;
  /** Facts about the reader a source may filter on (roles, plan). */
  audience?: Readonly<Record<string, unknown>>;
  /** The environment the app runs in (`dev`, `staging`, `production`). */
  environment?: string;
};

/**
 * A tour without its steps and words: what an index lists. A source's
 * index may carry more fields (`audience`, `group`), and a filter may read
 * them.
 */
export type TourSummary = Omit<Tour, "steps" | "messages"> & Record<string, unknown>;

/** Where tours come from. */
export interface TourSource {
  /** The tours this source has now. */
  list(context?: SourceContext): Promise<TourSummary[]>;
  /** One tour's document, or `null` when the source does not have it. */
  get(id: string, context?: SourceContext): Promise<Tour | null>;
  /** Called when the tours may have changed (a file was saved); returns stop. */
  subscribe?(onChange: () => void): () => void;
}

/** What a source tells its host about a tour it dropped or a fetch that failed. */
export type SourceReport =
  | {
      type: "invalid";
      source: string;
      /** The tour's id, when the document had a readable one. */
      id: string | null;
      problems: TourProblem[];
    }
  | {
      type: "failed";
      source: string;
      /** What failed: the index, or a tour's document by id. */
      what: string;
      error: unknown;
      /** A last good copy was used in its place. */
      stale: boolean;
    };

/** Options every built-in source takes. */
export type SourceOptions = {
  /** A name for reports. */
  name?: string;
  /**
   * How documents are checked (`validateTour`). Default: the shape only,
   * as a source does not know the host's kinds, conditions or anchors.
   * `false`: no check (a static list the host typed itself).
   */
  validate?: ValidateOptions | false;
  /** Told about every dropped tour and failed fetch. Default: none. */
  onReport?: (report: SourceReport) => void;
};

/** A tour's summary: everything but its steps and words. */
export function summarize(tour: Tour): TourSummary {
  const { steps: _steps, messages: _messages, ...rest } = tour;
  return rest as TourSummary;
}

function check(
  doc: unknown,
  opts: SourceOptions,
  source: string,
): Tour | null {
  if (opts.validate === false) return doc as Tour;
  const result = validateTour(doc, opts.validate ?? {});
  if (result.ok) return result.tour;
  const raw = doc as { id?: unknown } | null;
  opts.onReport?.({
    type: "invalid",
    source,
    id: typeof raw?.id === "string" ? raw.id : null,
    problems: result.problems,
  });
  return null;
}

// ----------------------------------------------------------------- static

/** Tours in the app's bundle: today's way, and a fallback under the others. */
export function staticSource(
  tours: readonly Tour[],
  opts: SourceOptions = {},
): TourSource {
  const name = opts.name ?? "static";
  const list = tours
    .map((t) => check(t, { validate: false, ...opts }, name))
    .filter((t): t is Tour => t !== null);
  return {
    list: async () => list.map(summarize),
    get: async (id) => list.find((t) => t.id === id) ?? null,
  };
}

// ---------------------------------------------------------- data sources

/**
 * What a data source's loader gives: an index of summaries (its documents
 * are fetched one by one, when asked), or the documents themselves.
 */
export type Loaded =
  | { tours: unknown[]; documents?: undefined }
  | { documents: unknown[]; tours?: undefined };

export type DataSourceOptions = SourceOptions & {
  /** Milliseconds a fetched index or document is used before asking again. Default 60000. */
  ttl?: number;
  /** Unix milliseconds; for tests. */
  now?: () => number;
};

type Kept<T> = { value: T; at: number };

/**
 * The cache every built-in data source shares: an index and documents,
 * each used for `ttl`, and the last good copy kept when a fetch fails or a
 * new copy fails its checks. Build your own source on it: give `load` (the
 * index, or every document at once) and `document` (one by id).
 */
export function dataSource(
  spec: {
    name: string;
    load(context?: SourceContext): Promise<Loaded>;
    document?(summary: TourSummary, context?: SourceContext): Promise<unknown>;
    subscribe?(onChange: () => void): () => void;
  },
  opts: DataSourceOptions = {},
): TourSource & { invalidate(): void } {
  const ttl = opts.ttl ?? 60_000;
  const now = opts.now ?? Date.now;
  const report = opts.onReport ?? (() => {});
  let index: Kept<TourSummary[]> | null = null;
  let loading: Promise<TourSummary[]> | null = null;
  const docs = new Map<string, Kept<Tour>>();

  const readIndex = async (context?: SourceContext): Promise<TourSummary[]> => {
    const loaded = await spec.load(context);
    if (loaded.documents) {
      const seen = new Set<string>();
      const at = now();
      const summaries: TourSummary[] = [];
      for (const raw of loaded.documents) {
        const tour = check(raw, opts, spec.name);
        const id = (raw as { id?: unknown } | null)?.id;
        if (!tour) {
          // A bad new copy: the last good one stays, if there is one.
          const old = typeof id === "string" ? docs.get(id) : undefined;
          if (old && !seen.has(old.value.id)) {
            seen.add(old.value.id);
            summaries.push(summarize(old.value));
          }
          continue;
        }
        if (seen.has(tour.id)) {
          report({
            type: "invalid",
            source: spec.name,
            id: tour.id,
            problems: [{ code: "shape", path: "id", message: `id "${tour.id}" twice` }],
          });
          continue;
        }
        seen.add(tour.id);
        docs.set(tour.id, { value: tour, at });
        summaries.push(summarize(tour));
      }
      return summaries;
    }
    const summaries: TourSummary[] = [];
    const seen = new Set<string>();
    for (const raw of loaded.tours) {
      const s = raw as Partial<TourSummary> | null;
      if (
        !s || typeof s !== "object" || typeof s.id !== "string" ||
        !Number.isInteger(s.version) || seen.has(s.id)
      ) {
        report({
          type: "invalid",
          source: spec.name,
          id: typeof s?.id === "string" ? s.id : null,
          problems: [
            { code: "shape", path: "index", message: "an index entry needs a unique id and a version" },
          ],
        });
        continue;
      }
      seen.add(s.id);
      summaries.push(s as TourSummary);
    }
    return summaries;
  };

  const list = async (context?: SourceContext): Promise<TourSummary[]> => {
    if (index && now() - index.at < ttl) return index.value;
    loading ??= readIndex(context)
      .then((value) => {
        index = { value, at: now() };
        return value;
      })
      .catch((error: unknown) => {
        report({ type: "failed", source: spec.name, what: "index", error, stale: index !== null });
        if (index) {
          // Try again after another ttl, not at every call.
          index = { value: index.value, at: now() };
          return index.value;
        }
        throw error;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  };

  const get = async (id: string, context?: SourceContext): Promise<Tour | null> => {
    const summaries = await list(context);
    const summary = summaries.find((s) => s.id === id);
    if (!summary) return null;
    const kept = docs.get(id);
    if (kept && kept.value.version === summary.version &&
        (now() - kept.at < ttl || !spec.document)) {
      return kept.value;
    }
    if (!spec.document) return kept?.value ?? null;
    let raw: unknown;
    try {
      raw = await spec.document(summary, context);
    } catch (error) {
      report({ type: "failed", source: spec.name, what: id, error, stale: !!kept });
      return kept?.value ?? null;
    }
    const tour = check(raw, opts, spec.name);
    if (tour && tour.id !== id) {
      report({
        type: "invalid",
        source: spec.name,
        id,
        problems: [{ code: "shape", path: "id", message: `the document for "${id}" says "${tour.id}"` }],
      });
      return kept?.value ?? null;
    }
    if (!tour) return kept?.value ?? null;
    docs.set(id, { value: tour, at: now() });
    return tour;
  };

  return {
    list,
    get,
    subscribe: spec.subscribe,
    invalidate: () => {
      if (index) index = { value: index.value, at: -Infinity };
      for (const [id, d] of docs) docs.set(id, { value: d.value, at: -Infinity });
    },
  };
}

/** An index file's tours: `{ "tours": [...] }`, or the list itself. */
export function indexTours(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  const tours = (body as { tours?: unknown } | null)?.tours;
  if (Array.isArray(tours)) return tours;
  throw new Error("walkthrough: an index is { tours: [...] } or a list");
}

// ------------------------------------------------------------------- http

export type HttpSourceOptions = DataSourceOptions & {
  /** The index: JSON `{ "tours": [summary, ...] }`. */
  url: string;
  /** Headers for every request (a token), or a function of the context. */
  headers?: Record<string, string> | ((context?: SourceContext) => Record<string, string>);
  /** A document's address. Default `tours/<id>.json` beside the index. */
  documentUrl?: (summary: TourSummary) => string;
  /** The fetch to use. Default the global one (browsers, Node 18+, Bun, Deno). */
  fetch?: typeof fetch;
};

/**
 * Tours over HTTP: an index and one document per tour, cached for `ttl`
 * and asked again with `If-None-Match`, so an unchanged file costs a 304.
 * Works in the browser and on the server.
 */
export function httpSource(opts: HttpSourceOptions): TourSource & { invalidate(): void } {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const tags = new Map<string, { etag: string; body: unknown }>();
  const getJson = async (url: string, context?: SourceContext): Promise<unknown> => {
    const headers: Record<string, string> = {
      accept: "application/json",
      ...(typeof opts.headers === "function" ? opts.headers(context) : opts.headers),
    };
    const kept = tags.get(url);
    if (kept) headers["if-none-match"] = kept.etag;
    const res = await doFetch(url, { headers });
    if (res.status === 304 && kept) return kept.body;
    if (!res.ok) throw new Error(`walkthrough: GET ${url}: ${res.status}`);
    const body: unknown = await res.json();
    const etag = res.headers.get("etag");
    if (etag) tags.set(url, { etag, body });
    return body;
  };
  return dataSource(
    {
      name: opts.name ?? `http ${opts.url}`,
      load: async (context) => ({ tours: indexTours(await getJson(opts.url, context)) }),
      document: (summary, context) =>
        getJson(
          opts.documentUrl?.(summary) ??
            new URL(`tours/${encodeURIComponent(summary.id)}.json`, opts.url).toString(),
          context,
        ),
    },
    opts,
  );
}

// ------------------------------------------------------- merge and filter

/**
 * Several sources as one, in priority order: for the same id, a later
 * source wins unless an earlier one has a higher version. A source that
 * fails is reported and passed over; the merge fails only when all do.
 */
export function mergeSources(
  sources: readonly TourSource[],
  opts: Pick<SourceOptions, "onReport" | "name"> = {},
): TourSource {
  const name = opts.name ?? "merge";
  let winners = new Map<string, number>();
  const list = async (context?: SourceContext): Promise<TourSummary[]> => {
    const results = await Promise.allSettled(sources.map((s) => s.list(context)));
    const byId = new Map<string, { summary: TourSummary; from: number }>();
    let failed = 0;
    results.forEach((r, from) => {
      if (r.status === "rejected") {
        failed++;
        opts.onReport?.({ type: "failed", source: `${name}[${from}]`, what: "index", error: r.reason, stale: false });
        return;
      }
      for (const summary of r.value) {
        const old = byId.get(summary.id);
        if (!old || summary.version >= old.summary.version) byId.set(summary.id, { summary, from });
      }
    });
    if (sources.length > 0 && failed === sources.length) {
      throw new Error("walkthrough: every source failed");
    }
    winners = new Map([...byId].map(([id, w]) => [id, w.from]));
    return [...byId.values()].map((w) => w.summary);
  };
  return {
    list,
    async get(id, context) {
      if (!winners.has(id)) await list(context).catch(() => []);
      const first = winners.get(id);
      const order = [
        ...(first === undefined ? [] : [first]),
        ...sources.map((_, i) => sources.length - 1 - i).filter((i) => i !== first),
      ];
      for (const i of order) {
        try {
          const tour = await sources[i]!.get(id, context);
          if (tour) return tour;
        } catch (error) {
          opts.onReport?.({ type: "failed", source: `${name}[${i}]`, what: id, error, stale: false });
        }
      }
      return null;
    },
    subscribe(onChange) {
      const stops = sources.map((s) => s.subscribe?.(onChange));
      return () => stops.forEach((stop) => stop?.());
    },
  };
}

/**
 * Only the tours `keep` lets through: by side, by audience, by locale. It
 * sees the summary in `list` and the whole document in `get`.
 */
export function filterSource(
  source: TourSource,
  keep: (tour: TourSummary | Tour, context?: SourceContext) => boolean,
): TourSource {
  return {
    list: async (context) => (await source.list(context)).filter((s) => keep(s, context)),
    async get(id, context) {
      const tour = await source.get(id, context);
      return tour && keep(tour, context) ? tour : null;
    },
    subscribe: source.subscribe?.bind(source),
  };
}

// ---------------------------------------------------------------- loading

/**
 * Every tour of `source` for `context`, each document fetched (a few at a
 * time) and checked with `validate`. A tour that fails is dropped and
 * reported; the list never fails for one tour. Throws only when the list
 * itself cannot be read.
 */
export async function loadTours(
  source: TourSource,
  context: SourceContext = {},
  opts: SourceOptions & { concurrency?: number } = {},
): Promise<Tour[]> {
  const name = opts.name ?? "source";
  const summaries = await source.list(context);
  const out: (Tour | null)[] = new Array(summaries.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < summaries.length) {
      const i = next++;
      const id = summaries[i]!.id;
      try {
        const doc = await source.get(id, context);
        out[i] = doc ? (opts.validate === undefined ? doc : check(doc, opts, name)) : null;
      } catch (error) {
        opts.onReport?.({ type: "failed", source: name, what: id, error, stale: false });
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(opts.concurrency ?? 6, summaries.length) }, worker),
  );
  return out.filter((t): t is Tour => t !== null);
}
