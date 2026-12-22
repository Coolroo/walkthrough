# Changelog

All notable changes, by version. The project follows semantic versioning.

## 0.1.0 (unreleased)

The first version.

- Core: the tour model and `defineTour`; step kinds `show`, `click`, `go`,
  `wait`, `choose`, `fill`, `state` and `done` in a registry a host extends;
  conditions `visible`, `dialog`, `route`, `signal`, `context`, `all`, `any`
  and `not` in a registry; the state machine with typed events and hooks;
  progress writes kept in order and tried again with backoff.
- Adapters with defaults: anchors (with closed-menu holders), router
  (History), progress (memory, localStorage), active step (sessionStorage),
  messages (a map, i18next, next-intl), audience, analytics, feedback and
  overlay.
- React: provider, tour host, launcher, panel, offer, switches; every piece
  replaceable; headless hooks; theme tokens, light and dark, unstyled mode.
- Next.js app router adapter.
- Localization: every string a message key with English shipped, ICU
  plurals and select, right to left, a language change at run time.
