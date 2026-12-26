# walkthrough

In-app tutorials that point at the real controls of your app. A step lights
the control, says what it does, and goes on when the person does it: presses
it, opens the page, fills the field, or waits for something to finish.

![A step card beside a note's editor: "Write here, step 3 of 7", with Next and Skip tutorial, the rest of the page dimmed](docs/images/hero.webp)

- **A framework-free core** (`@coolroo/walkthrough/core`): the tour model,
  registries for step kinds and conditions, a state machine with events and
  hooks, and the adapters below.
- **Adapters for everything your app owns**: how a control is found, the
  router, where progress is kept, words and languages, who sees a tour,
  counts, feedback, and where the layer draws. Each has a small default.
- **A React UI** (`@coolroo/walkthrough/react`) where every piece can be
  replaced, themed by CSS custom properties, or turned off for your own CSS;
  plus headless hooks for a UI of your own.
- **A Next.js adapter** (`@coolroo/walkthrough/next`).
- **Tours from anywhere at run time**: a JSON Schema and a validator for
  tour documents, and sources for a bundle, HTTP, files, an S3 bucket or a
  database (`@coolroo/walkthrough/schema`,
  `@coolroo/walkthrough/sources/node`), so a new tutorial needs no new
  build of your app.
- **Localized from the start**: no word is in the code; every string is a
  message key with English shipped, ICU plurals and select, right-to-left
  layouts, and a language change at run time.

Everything is configured by the developer through the API, props, adapters
and tokens. The people who use your app get only what a tutorial needs:
skip, resume, replay, and two switches (offers on a first visit, marks on
new things).

## Install

```sh
npm install @coolroo/walkthrough
```

React 18 or 19 is a peer dependency of the React UI; Next.js 14 or newer of
the Next adapter. The core needs neither.

## Quick start

```tsx
import { createWalkthrough, defineTour, anchorProps } from "@coolroo/walkthrough/core";
import {
  WalkthroughProvider, TourHost, TutorialsLauncher, TutorialsPanel, TutorialOffer,
} from "@coolroo/walkthrough/react";
import "@coolroo/walkthrough/styles.css";

const basics = defineTour({
  id: "basics",
  version: 1,
  title: "Get to know the editor",
  page: "/editor",
  steps: [
    { id: "save", kind: "click", anchor: "editor.save",
      title: "Save your work", body: "Press Save. The tutorial goes on when you do." },
    { id: "done", kind: "show", anchor: "editor.status",
      title: "Saved", body: "The status says when your work is saved." },
  ],
});

const walkthrough = createWalkthrough({ tours: [basics] });

export function App() {
  return (
    <WalkthroughProvider walkthrough={walkthrough}>
      <button {...anchorProps("editor.save")}>Save</button>
      <span {...anchorProps("editor.status")}>Saved</span>
      <TutorialsLauncher />
      <TutorialsPanel />
      <TutorialOffer />
      <TourHost />
    </WalkthroughProvider>
  );
}
```

`examples/basic` uses every interface and a custom theme; the pictures in
this README are taken from it (`docs/images`).

## Tours

A tour is data: an id, a version, a title and steps in order. A new
`version` starts saved progress again, because the steps changed.
`defineTour` checks a tour when it is defined, so a broken one fails your
build and never a person's run.

| Field | What it is |
|---|---|
| `id` | Lowercase letters, digits and `-`. Never changes. |
| `version` | 1 or more. |
| `title`, `summary`, `done` | Text (see Words). `done` is what the done card says the person did. |
| `page` | The route it is for: "For this page" in the panel, and where it is offered. |
| `needs` | Route parameters it needs to run (`["project"]`). |
| `group`, `minutes`, `help` | For the panel and the done card's "Learn more". |
| `audience` | Anything your `Audience` adapter reads. |
| `messages` | The tour's own words per locale, flat (`{ en: { "open.title": "…" } }`) or nested (`{ en: { open: { title: "…" } } }`). A `{ key }` text looks here first, then in your messages, so a tour stored as data needs no keys in your catalogue. |
| `steps` | The steps. |

**Tours are data.** A tour holds no functions and no elements: kinds and
conditions are named, and live in registries; text is a key, words per
locale, or the tour's own `messages`. So a tour survives
`JSON.parse(JSON.stringify(tour))`, and can be stored and loaded like any
document. The types are read-only.

Every step has `id`, `kind`, and usually `anchor` (an id, never a CSS
selector), `key` (one of several anchors with the same id), `title`, `body`,
`until` (a condition that ends it early), `timeout` (seconds before the
card says "This takes longer than usual" and offers the way out: Skip this
step, Stop, and Report a problem when you gave a feedback sink) and `slow`
(the step's own words for that moment, with the same values as its body).

### Step kinds

| Kind | The person sees | It goes on when |
|---|---|---|
| `show` | The control lit, Back and Next | Next is pressed |
| `click` | "Waiting for you to press it" | The control is pressed |
| `go` | The link lit, "Take me there" | The path matches `route` |
| `wait` | "Waiting…" | `until` holds |
| `choose` | The field lit, "Waiting for your choice" | A valid value is picked; with `changed: true`, one other than the value it had when the step began |
| `fill` | The field lit, "Waiting for you to fill it in" | The field is valid, not empty, and kept its value for `settle` ms (800) |
| `state` | One of `forms`, by a context value `by` | As that form's kind |
| `done` | The done card | Close |

A step whose condition already holds passes at once.

| A `click` step waits for the press | A `choose` step inside a dialog |
|---|---|
| ![A click step: the Save button lit, and the card says "Waiting for you to press it"](docs/images/click-step.webp) | ![A choose step inside a share dialog: the role field lit, the card drawn inside the dialog](docs/images/dialog-step.webp) |

**`choose` and `fill` never act for the person.** The tour never types or
picks a value. A field is an `input`, `select` or `textarea` (the anchor or
the first inside it); a select drawn as a button (`role="combobox"`, such
as Radix's `Select.Trigger`, with `data-placeholder` while nothing is
picked); or a custom control whose picked option carries
`aria-selected="true"`, `aria-checked="true"` or `data-state="checked"`.
For any other control, give your anchor resolver `readValue(el)`.
A step never points at a sensitive field: `sensitive(el)` in the config
(default: password, one-time-code and card-number inputs) passes such a
step and reports an error through `onError`.

**A `state` step** takes one of its `forms` by a context value, and
changes form when that value changes; each new form's `timeout` starts
again. With `{ type: "context", field, in, after }` a step can wait for
"running again, after it was busy":

```ts
{
  id: "load",
  kind: "state",
  by: "phase",
  forms: {
    running: { kind: "click", anchor: "restart-now" },
    stopped: { kind: "show", anchor: "pending-note" },
    other: {
      kind: "wait",
      anchor: "status",
      until: { type: "context", field: "phase", in: ["running", "stopped"] },
      timeout: 180,
      slow: { key: "app.serverSlow" },
    },
  },
}
```

**Add a kind** with `kinds` in the config, or `walkthrough.registry.registerStepKind`:

```ts
createWalkthrough({
  tours,
  kinds: [{
    kind: "upload",
    advance: "auto",
    isDone: (step, env) => env.context.uploaded === true,
    waiting: "app.waitingUpload", // a message key
  }],
});
```

### Conditions

`visible { anchor, key? }`, `dialog { open }`, `route { route }`,
`signal { name }` (fired with `walkthrough.signal(name)`), `context { field,
in, after? }` (`after`: the field held one of those values since the step
began), and `all`, `any`, `not` over others (`{ type: "all", of: [...] }`).
A condition of your own reads `env.seen(field)` for the same history, and
`contextIn(env, field, values, after)` does the test for you.
Add your own:

```ts
createWalkthrough({
  tours,
  conditions: { jobDone: (c, env) => env.context.job === "done" },
});
walkthrough.setContext({ job: "done" }); // the open step is checked again
```

## The walkthrough

`createWalkthrough(config)` makes the controller. Its methods: `load`,
`start(id, { step?, params? })`, `resume`, `restart`, `next`, `back`,
`askSkip`, `skip`, `skipStep`, `stop`, `finish`, `close`, `decline`,
`markDone`, `unmark`, `rate`,
`report`, `setSwitch`, `setPanel`, `setContext`, `signal`, `setMessages`,
`evaluate`, `click`, `clickThen`, `current`, `canStart`, `getState`, `subscribe`, and
`on(event, listener)` for the typed events `start`, `step`, `skip`,
`finish`, `close`, `decline`, `markDone`, `unmark`, `rate`, `timeout`,
`progress`, `error`,
`tours` (the tours changed) and `invalid` (a source's tour was dropped).

**Mark as completed.** `markDone(id)` makes a tour done without a run:
its row is saved as `status: "done"` with `marked: true`, at the tour's
version now, so a new version clears it as it does any progress. A run of
it on screen ends first, without the done card. A marked tour counts as
done everywhere ("n of m done", no first-visit offer, no "new" dot), and
is counted as `marked_done`, never `finished`. `unmark(id)` clears the
row of a done tour, run or marked (`unmarked`): it is new again. Both
answer `false` when there is nothing to do.
For tour sources: `loadTours`, `setSource`, `setTours`, `allTours`,
`sourceContext`, and `getState().tours` (`none`, `loading`, `ready`,
`failed`).

Hooks run around each move: `beforeStep` (answer `false` to pass a step),
`afterStep`, `onSkip`, `onFinish`, `onMarkDone`, `onUnmark`, `onError`.

Progress writes go to your store in order. One that fails is tried again
with exponential backoff (up to a minute apart) and is never dropped while
the page is open.

## Tour sources: tutorials as data, loaded at run time

Tours can come from outside your bundle: a folder, a URL, a bucket, a
database. Add or change a tutorial by publishing a JSON file; the app
loads it, with no new build and no deploy.

```tsx
import { createWalkthrough, httpSource, mergeSources, staticSource } from "@coolroo/walkthrough/core";

const walkthrough = createWalkthrough({
  // Bundled tours first, then the published ones over them.
  source: mergeSources([
    staticSource(bundledTours),
    httpSource({ url: "https://cdn.example.com/tutorials/index.json", ttl: 60_000 }),
  ]),
  // Check the documents against your anchors and your languages too.
  validate: { anchors: Object.keys(myAnchors), locales: ["en", "fr"] },
});
```

Or give the provider a source: `<WalkthroughProvider walkthrough={wt}
source={source}>`. The walkthrough loads the tours at `load()`, again when
the source says they changed (`subscribe`), and again when the locale
changes (a source may send words in the reader's language only). Until the
first load ends, `config.tours` show.

### A tour document

A tour document is JSON: the tour as above, with its words inside.

```json
{
  "id": "export",
  "version": 1,
  "title": { "key": "title" },
  "page": "/reports",
  "steps": [
    { "id": "open", "kind": "click", "anchor": "reports.export",
      "title": { "key": "open.title" }, "body": { "key": "open.body" } },
    { "id": "wait", "kind": "wait", "until": { "type": "visible", "anchor": "reports.file" },
      "timeout": 60, "title": { "key": "wait.title" } }
  ],
  "messages": {
    "en": { "title": "Export a report", "open": { "title": "Export", "body": "Press <b>Export</b>." },
            "wait": { "title": "Your file is on its way" } },
    "fr": { "title": "Exporter un rapport", "open": { "title": "Exporter", "body": "Appuyez sur <b>Exporter</b>." },
            "wait": { "title": "Votre fichier arrive" } }
  }
}
```

**The schema and the checks.** `@coolroo/walkthrough/schema` exports
`TOUR_SCHEMA` (JSON Schema draft 2020-12, also the file
`@coolroo/walkthrough/tour.schema.json`, for editors) and
`validateTour(doc, options)`. The schema holds the shape; `validateTour`
also checks what a schema cannot:

| Option | Checks |
|---|---|
| `kinds`, `conditions` | Every kind and condition a document names is a built-in one or one of these. Not given: not checked (a source does not know your registry; the walkthrough checks against its own). |
| `anchors` | Every anchor is in your registry. |
| `locales` | Every key a document names has words in each of these locales (and in each locale it declares). |
| `tags` | The rich-text tags its words may hold (default `b`, `i`, `code`, `kbd`). A link or any other tag is an error. |
| `previous` | The copy in use until now: a tour whose steps changed needs a higher version, and a version never goes down. |
| `hostKey` | Keys your catalogue holds, which a document may name without words of its own. |

`validateTour` never throws. It returns `{ ok, tour, problems }`, each
problem with a `code` (`shape`, `kind`, `condition`, `anchor`, `words`,
`tag`, `version`), a JSON `path` and a message.

**Safety.** A document is data: it names kinds, conditions and anchors that
your code registered, and it cannot run code or draw HTML. Its only link
is `help`, which your `helpHref` turns into an address (or not).

### Writing a source

A source is two methods and an optional third:

```ts
interface TourSource {
  list(context?: SourceContext): Promise<TourSummary[]>; // the tours it has now
  get(id: string, context?: SourceContext): Promise<Tour | null>;
  subscribe?(onChange: () => void): () => void; // tell when they changed
}
```

`context` carries `locale`, `audience` (facts about the reader) and
`environment`; set it with `sourceContext` in the config. A summary is a
tour without `steps` and `messages`; an index file lists summaries.

**A source never breaks the page.** Every built-in source checks each
document (`validate`, default the shape only), drops one that fails and
tells `onReport({ type: "invalid", id, problems })`. A fetch that fails
keeps the last good copy and tells `onReport({ type: "failed", what,
stale: true })`; with no good copy yet, `list` fails, and a merge passes
over it. The walkthrough then checks every tour against its own kinds and
conditions, drops a bad one with the `invalid` event, and keeps the tours
it had when a load fails. To build your own source with the same cache,
use `dataSource({ name, load, document })`.

### Built-in sources

**`staticSource(tours)`**: tours in your bundle, today's way, and the
fallback under the others.

**`httpSource({ url, headers?, ttl?, documentUrl?, fetch? })`**: an index
(`{ "tours": [summary, …] }`) and one document per tour, by default
`tours/<id>.json` beside the index. Each response is kept for `ttl` (60 s)
and asked for again with `If-None-Match`, so an unchanged file costs a
304. Works in the browser and on the server. `headers` may be a function
of the context.

```ts
httpSource({ url: "/api/tutorials/index.json", headers: { authorization: `Bearer ${token}` } });
```

**`mergeSources([a, b, …])`**: in priority order. For the same id a later
source wins, unless an earlier one has a higher version (an old published
copy never hides a newer bundled one).

**`filterSource(source, keep)`**: only the tours `keep(tour, context)`
lets through; it sees the summary in `list` and the document in `get`.

```ts
filterSource(source, (t, ctx) => !t.audience?.environments || t.audience.environments.includes(ctx?.environment));
```

### Server-only sources

`@coolroo/walkthrough/sources/node` (Node 20, Bun, Deno). None needs a
cloud SDK or a database driver: you bring your own. Serve their tours to
the browser through your API, so the browser never holds a key.

**`fsSource({ dir, watch? })`**: a folder. With an `index.json`, the
published layout (`index.json`, `tours/<id>.json`); without one, every
`*.json` in it is a tour. `watch: true` loads again when a file changes
(`close()` stops it).

```ts
const source = fsSource({ dir: "./tutorials", watch: process.env.NODE_ENV === "development" });
```

**`s3Source({ client, bucket, prefix })`**: a bucket folder with
`index.json` and `tours/<id>.json` (without an index, every
`tours/*.json`). `client` is two methods you implement with your own SDK
or a signed fetch:

```ts
import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

const s3 = new S3Client({});
const source = s3Source({
  bucket: "my-tutorials",
  prefix: "production/",
  ttl: 60_000,
  client: {
    async list({ bucket, prefix }) {
      const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
      return (out.Contents ?? []).map((o) => ({ key: o.Key! }));
    },
    async get({ bucket, key }) {
      try {
        const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return await out.Body!.transformToString();
      } catch (e) {
        if ((e as { name?: string }).name === "NoSuchKey") return null;
        throw e;
      }
    },
  },
});
```

**`sqlSource({ query })`**: your query gives the documents, as JSON text,
objects, or rows with a `document` column.

```ts
const source = sqlSource({
  query: async () => (await pool.query("SELECT document FROM tours WHERE published")).rows,
});
```

The caches of these sources are per source, not per context: when the
documents differ by reader (a locale, a side), make one source for each,
or filter after (`filterSource`).

## Adapters

| Interface | Default | What you give it |
|---|---|---|
| `AnchorResolver` | `dataAttributeAnchors()`: `[data-tour="id"]`, `[data-tour-key]` | Another way to find a control. `holder` and `reveal` handle a control inside a closed menu (below). |
| `Router` | `historyRouter()` | `useNextRouter()` from `/next`, or your router: `path`, `navigate`, `subscribe`, `matches?`. |
| `ProgressStore` | `memoryProgress()`; also `localStorageProgress(key)` | `load()` and `save(change)` to your API, so progress follows the person. A change may carry `remove` (a tour's id, "Mark as not completed"): remove that row, or write changes with `applyChange`. |
| `ActiveStepStore` | `sessionActiveStep(key)` | Where the open step is kept across a reload. |
| `Messages` | `defaultMessages()` (English) | `fromMap`, `fromI18next`, `fromNextIntl`, or your own `t(key, values)`. |
| `Audience` | `everyone` | `canSee(tour)` and `blocked(tour)` from your roles. |
| `Analytics` | none: nothing is counted | `track(event)`: codes only (`started`, `step_shown`, `skipped`, `finished`, `marked_done`, `unmarked`, `anchor_missing`, `timed_out`, …). |
| `Feedback` | none | `rate({ tour, helpful })`, and `report({ tour, step, helpful })` to open your feedback form. Its links show only when given. |
| `Overlay` | `defaultOverlay`: `document.body`, `[role="dialog"]` | `container`, `dialogOf(el)`, `openDialog()`, `isSheet(dialog)`, `zIndex`, and `hidden()`/`subscribe()` to hide the layer while another one is open. |

**Route parameters.** A pattern's `[name]` (or `:name`) segment is a
parameter. `patterns` says what one looks like (`{ project: /^p-\d+$/ }`),
and `params(tour, { path, context })` gives a run its values; a tour that
`needs` one without a value cannot start, and the panel says why
(`needsText`).

**A control inside a closed menu.** Give the menu's trigger
`data-tour-holds="id1 id2"`. While the control is not drawn, a step lights
the trigger; with `dataAttributeAnchors({ reveal: (id) => openMenu(id) })`
a `show` step opens the menu itself.

**A control inside a modal dialog.** The card draws inside the dialog
(`dialogOf`), so the dialog's focus trap and its outside-click rule keep it,
and a screen reader still reaches it. A card with no control to stand
beside (none named, or one missing) draws inside the dialog open now
(`openDialog`). Esc there is the dialog's: it closes first. Your dialog
should also ignore "outside" presses that come from the layer, for the
moments the card is outside it:

```tsx
import { ignoreWalkthroughOutside } from "@coolroo/walkthrough/core";

<Dialog.Content
  onPointerDownOutside={ignoreWalkthroughOutside()}
  onFocusOutside={ignoreWalkthroughOutside()}
  onInteractOutside={ignoreWalkthroughOutside(myHandler)}
/>
```

A dialog centred with a CSS `transform` is the containing block of
`position: fixed`: the layer measures where its origin is and moves the
card and the spotlight to match, but such a dialog with `overflow: hidden`
also clips them. Centre dialogs without a transform (`inset: 0; margin:
auto; height: fit-content`) where tours point into them.

**A control that is missing.** The card says "Looking for this part of
the page…", and after `missingAfter` (8 s) moves to the middle of the
screen: "This part of the page is not here now", with Skip this step and
Stop. The `anchor_missing` count goes to your analytics sink, once per
step, only when you gave one.

![On a phone, the step card docked at the bottom of the screen, the lit note above it](docs/images/phone-docked.webp)

**On a phone** the card docks at the bottom, and the page scrolls so the
control is above it. A control in a sheet that rises from the bottom
(`isSheet`) puts the card at the top. A control inside a closed menu lights
the menu's trigger (`data-tour-holds`) with "Open the menu" first.

## Words and languages

No word is in the library's code. Every string, aria label and live-region
text is a message key (`wt.next`, `wt.stepOf`, …) with English shipped in
`DEFAULT_MESSAGES`; give those keys in your languages, and any key you do
not give falls back to English. A tour's text is a key
(`{ key: "tour.title", values }`), words per language
(`{ locales: { en: "…", fr: "…" } }`), or text you already chose.

- `fromMap(words, { locale, dir })`: a map, ICU placeholders, `plural`,
  `select` and `number`, formatted with `Intl` in the locale.
- `fromI18next(i18n)`: i18next (with its ICU plugin for plurals).
- `fromNextIntl(t, { locale, prefix: "tutorials.ui." })`: next-intl or
  FormatJS; `prefix` puts the library's keys under yours.
- Rich text in a body is a small tag set, never HTML: `<b>`, `<i>`,
  `<code>` and `<kbd>` are drawn (`renderRich`); any other tag stays as
  text, so words from a stored tour can not inject markup. Titles, the
  live region and search use the words without tags (`plainText`). For
  your own elements, pass `options.richText(text, values, tour)`.
- Right to left: `dir` from your messages or the document. Placement,
  arrows, docking, the launcher and the arrow keys mirror.

![A right-to-left step: the page and the card mirrored, Next on the left and the launcher on the left edge](docs/images/rtl-step.webp)
- `walkthrough.setMessages(m)` after a language change draws the open step
  again in the new language.
- Search in the panel is locale-aware and ignores case and accents.

## React UI

`WalkthroughProvider` takes `walkthrough` (or `config`), `theme`, `mode`
(`light`, `dark`, `auto`), `unstyled`, `className`, `components` and
`options`. Mount `TourHost` once; put `TutorialsLauncher`
(`placement="edge" | "inline"`), `TutorialsPanel`, `TutorialOffer` and
`WalkthroughSwitches` where you want them.

The panel lists each tour with its state and Start, Resume and Start
over, or Replay. Each tour that is not done has "Mark as completed"; a
done one, run or marked, has "Mark as not completed". One press, no
confirm; the option `markDone: false` hides both.

| The tutorials panel | A first-visit offer | The done card |
|---|---|---|
| ![The tutorials panel: search, "For this page" with a tutorial at step 4 of 7, Resume and Mark as completed, another group with a tutorial marked as completed, Replay and Mark as not completed, and the switches](docs/images/panel.webp) | ![A small card offering a tutorial on a first visit, with Not now and Start tutorial](docs/images/offer.webp) | ![The done card: "You finished", what the person did, "Was this helpful?" with Yes and No](docs/images/done-card.webp) |

**Replace any piece** through `components`: `StepCard`, `Spotlight`,
`Arrow`, `Progress`, `SkipConfirm`, `DoneCard`, `Launcher`, `Panel`,
`PanelRow`, `OfferCard`, `Switches`. Each gets typed props
(`StepCardProps`, …) with the words already made and the moves as
callbacks. For a UI of your own, use the hooks: `useWalkthrough`,
`useWalkthroughState`, `useStep`, `useTour` (its state, `start`, `resume`,
`restart`, `markDone`, `unmark`, and `canMark` from the option),
`useTutorials`, `useAnchor`.

**Options:** `cardStyle` (`beside`, `docked`), `dock`
(`bottom-right`, `bottom-left`, `bottom`, `top`), `phoneBreakpoint` (768),
`missingAfter` (ms, 8000), `pollEvery` (ms, 250), `stepValues` (values every
step's words receive), `groupText`, `groupOrder`, `helpHref`, `switches`,
`markDone` (`true`: "Mark as completed" in the panel), `richText`.

### Theme tokens

Set `--wt-<token>` in your CSS, or pass `theme={{ accent: "var(--brand)" }}`.

| Light, with the app's accent | Dark | A theme of its own |
|---|---|---|
| ![A step card in the light mode, in the app's indigo accent](docs/images/hero.webp) | ![The same step card in the dark mode](docs/images/show-step-dark.webp) | ![A step card in a custom theme: serif font, cream card, teal accent and square corners, set only through tokens](docs/images/custom-theme.webp) |

| Token | Sets |
|---|---|
| `bg`, `fg`, `muted`, `border` | Card and panel colours |
| `accent`, `accent-fg` | Primary buttons, progress, the dot |
| `success` | The done tick |
| `radius`, `shadow` | Cards and buttons |
| `spotlight-color` (an `r, g, b` triple), `spotlight-opacity` | The dimmed page |
| `ring`, `ring-width` | The ring around the control |
| `card-width`, `panel-width` | Sizes |
| `z` | The layer's z-index |
| `font`, `motion` | Font family; transition time (0 under reduced motion) |

`unstyled` keeps only the `wt-*` classes for your own CSS. The layer has
`data-wt-glide` while the card and the spotlight may slide to a new
step's control; after a scroll or a resize it is off, and they keep to
the control with no transition.

### Accessibility

The card is a non-modal dialog labelled by its title; a live region reads
each new step. A `show` step takes focus; on a `click` step focus stays on
the page so Tab reaches the control. Esc asks to leave (a page dialog that
is open closes first). The arrow keys move between steps. Motion follows
`prefers-reduced-motion`.

## Next.js

`useNextRouter()` makes a router kept on Next's path for one component that
owns the walkthrough:

```tsx
"use client";
import { useState } from "react";
import { createWalkthrough } from "@coolroo/walkthrough/core";
import { useNextRouter } from "@coolroo/walkthrough/next";
import { WalkthroughProvider, TourHost } from "@coolroo/walkthrough/react";

export function Tutorials({ children }: { children: React.ReactNode }) {
  const router = useNextRouter();
  const [walkthrough] = useState(() => createWalkthrough({ tours, router }));
  return (
    <WalkthroughProvider walkthrough={walkthrough}>
      {children}
      <TourHost />
    </WalkthroughProvider>
  );
}
```

A walkthrough shared by several layouts (made once at module scope) uses
`createNextRouter()` once, and `useNextRouterSync(router)` in every client
root that shows walkthrough UI.

## Versions

Semantic versioning; see CHANGELOG.md. Contributing and releases:
CONTRIBUTING.md.

## Licence

MIT.
