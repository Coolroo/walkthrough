# Changelog

All notable changes, by version. The project follows semantic versioning.

## 0.4.0

- "Mark as completed" in the tutorials panel: a person sets a tutorial
  aside as done without running it, with one press and no confirm. A
  done tutorial (run or marked) keeps Replay and gets "Mark as not
  completed", which clears its progress. One button does both, so focus
  stays on it; a live region says "Marked as completed".
- `markDone(id)` saves the tour's row as `status: "done"` with
  `marked: true`, at the tour's version now (a new version clears it, as
  it does any progress). A run of it on screen ends first, without the
  done card. A marked tour counts as done everywhere: "n of m done", no
  first-visit offer, no "new" dot. `unmark(id)` clears a done tour's row.
- `TourProgress.marked` (optional: a row an older version wrote reads as
  before) and `RowState`'s `{ at: "done", marked }`. `ProgressChange`
  takes `remove` (a tour's id), which `applyChange` handles: a store that
  writes changes itself must remove that row.
- Counts: `marked_done` and `unmarked`, never `finished`. Events
  `markDone` (`{ tour, ended }`) and `unmark`; hooks `onMarkDone` and
  `onUnmark`.
- `PanelRowProps` gets `onMarkDone` and `onUnmark` (`null` when not
  offered); `useTour` gets `markDone`, `unmark` and `canMark`. The option
  `markDone` (default `true`) hides both actions when `false`.
- New message keys, with English: `wt.markDone` ("Mark as completed"),
  `wt.unmark` ("Mark as not completed") and `wt.rowMarked` ("Marked as
  completed", for screen readers).
- `examples/basic`: `#panel&marked` shows a marked tutorial.

## 0.3.1

- The card and the spotlight keep to their control when the page
  scrolls or resizes: they are placed again in the frame of the scroll
  (a `requestAnimationFrame` and a synchronous render), and they slide
  (`--wt-motion`) only to a new step's control, not after a scroll, so
  they no longer trail it and catch up. The layer has `data-wt-glide`
  while they may slide; `useAnchor` returns `scrolled`. Reduced motion
  is as before.

## 0.3.0 (unreleased)

- Tour sources: tutorials as data, loaded at run time. `TourSource`
  (`list`, `get`, `subscribe`), `staticSource`, `httpSource` (an index and
  documents, a TTL cache, `If-None-Match`), `mergeSources` (later wins by
  id unless an earlier one has a higher version), `filterSource`,
  `loadTours`, and `dataSource` to build a source on the same cache. A
  failed fetch keeps the last good copy; an invalid document is dropped
  and reported (`onReport`).
- `@coolroo/walkthrough/sources/node`: `fsSource({ dir, watch })`,
  `s3Source({ client, bucket, prefix })` with a two-method client the
  host implements, and `sqlSource({ query })`. No SDK or driver
  dependency.
- `@coolroo/walkthrough/schema`: `TOUR_SCHEMA` (also
  `tour.schema.json`) and `validateTour(doc, { kinds, conditions, anchors,
  locales, tags, previous, hostKey })`, which never throws and returns
  each problem with a code and a path. `textKeys(tour)`.
- The walkthrough takes `source`, `sourceContext` and `validate`
  (`tours` is now optional); it checks a source's tours against its own
  registry, keeps its tours when a load fails, loads again on a change or
  a new locale, and restarts or ends a run whose tour changed or went.
  New: `loadTours()`, `setSource()`, `setTours()`, `allTours()`,
  `state.tours`, and the events `tours` and `invalid`. A kept run waits
  for the source before it is restored.
- `WalkthroughProvider` takes `source`.
- A tour's `messages` may be nested (`{ steps: { open: { title } } }`);
  `lookupMessage`.
- `groupText(group, tour)` gets the group's first tour, and its `{ key }`
  resolves in that tour's own words.

## 0.2.0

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
