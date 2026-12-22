/**
 * Route patterns: a path whose `[name]` (or `:name`) segments stand for a
 * run's parameters, such as `/projects/[project]/settings`.
 */

/** Per parameter, what a segment must look like to be one. */
export type ParamPatterns = Record<string, RegExp>;

function paramName(segment: string): string | null {
  const m = /^\[(\w+)\]$/.exec(segment) ?? /^:(\w+)$/.exec(segment);
  return m ? m[1]! : null;
}

/** A path without its query, hash and trailing slash. */
export function cleanPath(path: string): string {
  return (path.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";
}

/**
 * Whether `path` is the page `pattern` names. A parameter segment matches
 * the run's value when `params` has one, else any segment its pattern in
 * `patterns` accepts (any non-empty segment without one).
 */
export function matchRoute(
  pattern: string,
  path: string,
  params: Record<string, string> = {},
  patterns: ParamPatterns = {},
): boolean {
  const want = cleanPath(pattern).split("/");
  const have = cleanPath(path).split("/");
  if (want.length !== have.length) return false;
  return want.every((part, i) => {
    const seg = have[i] ?? "";
    const name = paramName(part);
    if (name === null) return part === seg;
    const value = params[name];
    if (value !== undefined) return seg === value;
    return patterns[name] ? patterns[name].test(seg) : seg !== "";
  });
}

/** The parameters `path` gives `pattern`, or `null` when it does not match. */
export function routeParams(
  pattern: string,
  path: string,
  patterns: ParamPatterns = {},
): Record<string, string> | null {
  if (!matchRoute(pattern, path, {}, patterns)) return null;
  const want = cleanPath(pattern).split("/");
  const have = cleanPath(path).split("/");
  const out: Record<string, string> = {};
  want.forEach((part, i) => {
    const name = paramName(part);
    if (name !== null) out[name] = have[i] ?? "";
  });
  return out;
}

/** `pattern` as a path with `params` filled in; `null` when one is missing. */
export function routeFor(
  pattern: string,
  params: Record<string, string>,
): string | null {
  let missing = false;
  const path = cleanPath(pattern)
    .split("/")
    .map((part) => {
      const name = paramName(part);
      if (name === null) return part;
      const value = params[name];
      if (value === undefined) missing = true;
      return encodeURIComponent(value ?? "");
    })
    .join("/");
  return missing ? null : path;
}
