"use client";

// @coolroo/walkthrough/next: the Next.js app router adapter.
import { usePathname, useRouter } from "next/navigation.js";
import { useEffect, useState } from "react";

import type { Router } from "../core/adapters.js";
import { matchRoute, type ParamPatterns } from "../core/routes.js";

/** A {@link Router} that Next.js's hooks keep current through `sync`. */
export type NextRouter = Router & {
  /** The path now and how to go somewhere: from `useNextRouterSync`. */
  sync(path: string, push: (to: string) => void): void;
};

/**
 * A router for Next.js's app router, made once (at module scope, say), so
 * one walkthrough can outlive the layouts it is used in. Every client root
 * that shows walkthrough UI calls {@link useNextRouterSync} with it.
 */
export function createNextRouter(patterns: ParamPatterns = {}): NextRouter {
  let path = typeof window === "undefined" ? "/" : window.location.pathname;
  let push: (to: string) => void = (to) => {
    if (typeof window !== "undefined") window.location.assign(to);
  };
  const listeners = new Set<() => void>();
  return {
    path: () => path,
    navigate: (to) => push(to),
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    matches: (pattern, p, params) => matchRoute(pattern, p, params, patterns),
    sync(next, nextPush) {
      push = nextPush;
      if (next === path) return;
      path = next;
      for (const l of listeners) l();
    },
  };
}

/** Keep `router` on Next.js's path and its `router.push`. */
export function useNextRouterSync(router: NextRouter): void {
  const pathname = usePathname();
  const next = useRouter();
  useEffect(() => {
    router.sync(pathname, (to) => next.push(to));
  }, [router, pathname, next]);
}

/**
 * The simple case, one component that owns the walkthrough: a router made
 * for it and kept in sync. Give the result to `createWalkthrough` once.
 */
export function useNextRouter(patterns: ParamPatterns = {}): NextRouter {
  const [router] = useState(() => createNextRouter(patterns));
  useNextRouterSync(router);
  return router;
}
