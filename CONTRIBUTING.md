# Contributing

- `npm install`, then `npm run typecheck` and `npm test` (bun test, with
  happy-dom and React Testing Library).
- Every word a person reads is a message key in `DEFAULT_MESSAGES`
  (`src/core/messages.ts`); a test fails on a key used and not shipped, or
  shipped and not used.
- Nothing about a particular app belongs here: an app's words, routes,
  rules and looks go through the adapters, the registries and the tokens.

## Releases

1. Update `version` in package.json and CHANGELOG.md, and merge to `main`.
2. Tag `vX.Y.Z` on `main`. The `release` workflow builds, tests and runs
   `npm publish --access public --provenance`.

Publishing uses npm trusted publishing (OIDC): the workflow has
`id-token: write` and no stored token. **The first publish is a one-time
manual step:** npm can set up trusted publishing only on a package that
exists, so a maintainer publishes the first version once by hand
(`npm publish --access public`), then adds this repository's `release`
workflow as the package's trusted publisher on npmjs.com. Every later
version goes through a tag.
