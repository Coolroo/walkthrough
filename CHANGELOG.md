# Changelog

All notable changes, by version. The project follows semantic versioning.

## 0.2.0 (unreleased)

- Dialogs: the layer draws inside the modal its control is in, or inside
  the modal open now when there is no control to stand beside; it corrects
  for a dialog that is a containing block; Esc inside a dialog is the
  dialog's. `Overlay` gains `openDialog` and `isSheet`; `defaultOverlay`
  has both. New `LAYER_ATTRIBUTE`, `fromWalkthrough(event)` and
  `ignoreWalkthroughOutside(handler)` for a host's dialog.
- `choose` reads custom controls (`aria-selected`, `aria-checked`,
  `data-state="checked"`) and takes `changed`; `fill` takes `settle` (ms the
  value must stay, default 800). A `choose` or `fill` step on a sensitive
  field is passed and reported (`sensitive` in the config,
  `defaultSensitive`). `fieldValue` and `fieldOf` are exported.
- Time limits: a step's `slow` words; the card's way out is Skip this step,
  Stop and Report a problem. A `state` step's time limit starts again when
  it changes form (`state.form`).
- Conditions: `context` takes `after`; `Env` gains `seen(field)`, `memo`
  and `now()`; `contextIn` for host conditions.
- A missing control: a centred card, "This part of the page is not here
  now", with Skip this step and Stop. `anchor_missing` is counted only when
  an analytics sink is given (`walkthrough.analytics` is `null` otherwise).
- Phone: the page scrolls the control above the docked card; a control in
  a bottom sheet puts the card at the top (`sheet` in `placeCard`); a
  control in a closed menu shows "Open the menu" first.
- Tours as data: read-only types; a tour's own `messages` per locale
  resolve its `{ key }` texts first (`textOf`'s new argument,
  `walkthrough.text(text, values, tour)`).
- Rich text as a tag set: `<b>`, `<i>`, `<code>`, `<kbd>` drawn in a body
  by default (`renderRich`, `plainText`, `RICH_TAGS`); `richText` gets the
  tour.
- `choose` reads a select drawn as a button (`role="combobox"`,
  `data-placeholder`), and a resolver's `readValue(el)` for any other.
- A click step is decided at the press (`clickThen`), so a control the
  page replaces at once (a dialog's next view) still ends it.
- `walkthrough.stop()`. New message keys: `wt.stop`, `wt.reportProblem`,
  `wt.missingBody`, `wt.heldTitle`, `wt.heldNext`; `wt.missing` is now a
  title (no full stop).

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
