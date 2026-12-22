// @coolroo/walkthrough/sources/node: tour sources for a server (Node, Bun,
// Deno): files, an S3 bucket through the host's own client, and SQL through
// the host's own query. No cloud SDK and no database driver: the host
// brings its own.
import { readdir, readFile } from "node:fs/promises";
import { watch as fsWatch } from "node:fs";
import { join } from "node:path";

import {
  dataSource,
  indexTours,
  type DataSourceOptions,
  type SourceContext,
  type SourceReport,
  type TourSource,
} from "../../core/sources.js";

type Report = ((r: SourceReport) => void) | undefined;

/** JSON text as a value; text that is not JSON is reported and skipped. */
function parse(text: string, where: string, source: string, report: Report): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    report?.({
      type: "invalid",
      source,
      id: null,
      problems: [{ code: "shape", path: where, message: `not JSON: ${String(error)}` }],
    });
    return undefined;
  }
}

/** Every value but `undefined` (the documents that were not JSON). */
function present(values: unknown[]): unknown[] {
  return values.filter((v) => v !== undefined);
}

// -------------------------------------------------------------------- files

export type FsSourceOptions = DataSourceOptions & {
  /**
   * The folder. With an `index.json` in it, the index and `tours/<id>.json`
   * (the layout an HTTP or S3 source reads); without one, every `*.json`
   * file in it is a tour.
   */
  dir: string;
  /** Load again when a file in the folder changes. */
  watch?: boolean;
};

/** Tours in a folder on the server's disk. */
export function fsSource(opts: FsSourceOptions): TourSource & { invalidate(): void; close(): void } {
  const name = opts.name ?? `files ${opts.dir}`;
  const readJson = async (path: string) => parse(await readFile(path, "utf8"), path, name, opts.onReport);
  const hasIndex = async () => (await readdir(opts.dir)).includes("index.json");
  const listeners = new Set<() => void>();
  let watcher: ReturnType<typeof fsWatch> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const source = dataSource(
    {
      name,
      async load() {
        if (await hasIndex()) {
          return { tours: indexTours(await readJson(join(opts.dir, "index.json"))) };
        }
        const files = (await readdir(opts.dir))
          .filter((f) => f.endsWith(".json"))
          .sort();
        return { documents: present(await Promise.all(files.map((f) => readJson(join(opts.dir, f))))) };
      },
      async document(summary) {
        return readJson(join(opts.dir, "tours", `${summary.id}.json`));
      },
      subscribe(onChange) {
        listeners.add(onChange);
        if (opts.watch && !watcher) {
          watcher = fsWatch(opts.dir, { recursive: true }, () => {
            // An editor saves in several writes: one reload for them all.
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              source.invalidate();
              for (const l of listeners) l();
            }, 100);
          });
        }
        return () => listeners.delete(onChange);
      },
    },
    opts,
  );
  return {
    ...source,
    close() {
      watcher?.close();
      watcher = null;
      if (timer) clearTimeout(timer);
    },
  };
}

// ----------------------------------------------------------------------- S3

/**
 * The two calls an S3 source needs, which the host implements with its own
 * SDK, a presigned fetch, or any store with keys.
 */
export interface S3Client {
  /** The keys under `prefix`. */
  list(input: { bucket: string; prefix: string }): Promise<{ key: string }[]>;
  /** The object's body as text, or `null` when there is no such key. */
  get(input: { bucket: string; key: string }): Promise<string | null>;
}

export type S3SourceOptions = DataSourceOptions & {
  client: S3Client;
  bucket: string;
  /**
   * The folder in the bucket, ending in `/` (`tutorials/dev/`). It holds
   * `index.json` and `tours/<id>.json`; without an index, every
   * `tours/*.json` is read.
   */
  prefix?: string;
};

/** Tours in an S3 bucket (or any object store with keys). */
export function s3Source(opts: S3SourceOptions): TourSource & { invalidate(): void } {
  const prefix = opts.prefix ?? "";
  const name = opts.name ?? `s3 ${opts.bucket}/${prefix}`;
  const { client, bucket } = opts;
  const getJson = async (key: string): Promise<unknown> => {
    const body = await client.get({ bucket, key });
    return body === null ? null : parse(body, key, name, opts.onReport);
  };
  return dataSource(
    {
      name,
      async load() {
        const index = await getJson(`${prefix}index.json`);
        if (index !== null && index !== undefined) return { tours: indexTours(index) };
        const keys = (await client.list({ bucket, prefix: `${prefix}tours/` }))
          .map((o) => o.key)
          .filter((k) => k.endsWith(".json"))
          .sort();
        return { documents: present(await Promise.all(keys.map(getJson))).filter((d) => d !== null) };
      },
      async document(summary) {
        const doc = await getJson(`${prefix}tours/${summary.id}.json`);
        if (doc === null) throw new Error(`walkthrough: no ${prefix}tours/${summary.id}.json`);
        return doc;
      },
    },
    opts,
  );
}

// ---------------------------------------------------------------------- SQL

/** A row the host's query gives: the document as JSON text or as an object. */
export type SqlRow = string | object | { document: string | object };

export type SqlSourceOptions = DataSourceOptions & {
  /**
   * Every tour document for `context`: the host runs its own SQL with its
   * own driver (`SELECT document FROM tours WHERE ...`).
   */
  query: (context?: SourceContext) => Promise<readonly SqlRow[]>;
};

/** Tours in a database, through the host's own query. */
export function sqlSource(opts: SqlSourceOptions): TourSource & { invalidate(): void } {
  const name = opts.name ?? "sql";
  return dataSource(
    {
      name,
      async load(context) {
        const rows = await opts.query(context);
        return {
          documents: present(
            rows.map((row, i) => {
              const doc =
                typeof row === "object" && row !== null && "document" in row ? row.document : row;
              return typeof doc === "string" ? parse(doc, `rows[${i}]`, name, opts.onReport) : doc;
            }),
          ),
        };
      },
    },
    opts,
  );
}
