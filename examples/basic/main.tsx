/**
 * The basic example: "Notebook", a small notes app with two tours, using
 * every interface the library has, a dialog the tour steps into, and a
 * custom theme. Serve it with any bundler, such as `bunx vite examples/basic`
 * or `bun build examples/basic/main.tsx`.
 *
 * The page's hash picks what it shows, for the README's pictures:
 * `#step=2` opens the first tour at its third step, `#panel` the tutorials
 * panel (`#panel&marked`: with "Keep notebooks tidy" marked as completed),
 * `#offer` the first-visit offer, `#done` the done card, `#share`
 * the share dialog; `#dark`, `#brand` (the theme below), `#rtl` and
 * `#custom` (a replaced step card) change how it looks.
 */
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";

import {
  anchorProps,
  createWalkthrough,
  dataAttributeAnchors,
  defaultSensitive,
  defineTour,
  fromMap,
  historyRouter,
  memoryProgress,
  sessionActiveStep,
  type Analytics,
  type Audience,
  type Feedback,
  type Overlay,
} from "@coolroo/walkthrough/core";
import {
  TourHost,
  TutorialOffer,
  TutorialsLauncher,
  TutorialsPanel,
  WalkthroughProvider,
  type StepCardProps,
  type Theme,
} from "@coolroo/walkthrough/react";
import "@coolroo/walkthrough/styles.css";

const scene = new Set(location.hash.slice(1).split("&").filter(Boolean));
const stepArg = [...scene].find((s) => s.startsWith("step="));

// ---- the tours: data only, every word a key in the catalogue below
const firstNote = defineTour({
  id: "first-note",
  version: 1,
  group: "start",
  title: { key: "tour.note.title" },
  summary: { key: "tour.note.summary" },
  done: { key: "tour.note.done" },
  minutes: 2,
  page: "/notes/[notebook]",
  needs: ["notebook"],
  steps: [
    { id: "open", kind: "go", route: "/notes/[notebook]", anchor: "nav.notebooks",
      title: { key: "tour.note.open.title" }, body: { key: "tour.note.open.body" } },
    { id: "title", kind: "fill", anchor: "note.title",
      title: { key: "tour.note.name.title" }, body: { key: "tour.note.name.body" } },
    { id: "editor", kind: "show", anchor: "note.body",
      title: { key: "tour.note.editor.title" }, body: { key: "tour.note.editor.body" } },
    { id: "save", kind: "click", anchor: "note.save",
      title: { key: "tour.note.save.title" }, body: { key: "tour.note.save.body" } },
    // A host condition: the app says when the save landed.
    { id: "synced", kind: "wait", anchor: "note.status", timeout: 30,
      until: { type: "synced" }, slow: { key: "tour.note.synced.slow" },
      title: { key: "tour.note.synced.title" }, body: { key: "tour.note.synced.body" } },
    { id: "share", kind: "click", anchor: "note.share",
      title: { key: "tour.note.share.title" }, body: { key: "tour.note.share.body" } },
    // Inside the share dialog: the card draws in it, so its focus trap keeps it.
    { id: "who", kind: "choose", anchor: "share.role",
      title: { key: "tour.note.who.title" }, body: { key: "tour.note.who.body" } },
  ],
});

const tidyUp = defineTour({
  id: "tidy-up",
  version: 1,
  group: "organise",
  title: { key: "tour.tidy.title" },
  summary: { key: "tour.tidy.summary" },
  done: { key: "tour.tidy.done" },
  minutes: 1,
  steps: [
    { id: "list", kind: "show", anchor: "nav.notebooks",
      title: { key: "tour.tidy.list.title" }, body: { key: "tour.tidy.list.body" } },
  ],
});

// ---- messages: a plain map in one language (i18next and next-intl adapters exist too)
const words: Record<string, string> = {
  "tour.note.title": "Write your first note",
  "tour.note.summary": "Name a note, save it and share it with your team.",
  "tour.note.done": "You wrote a note, saved it and chose who can read it.",
  "tour.note.open.title": "Open a notebook",
  "tour.note.open.body": "Pick a notebook in the list.",
  "tour.note.name.title": "Give it a title",
  "tour.note.name.body": "Type a title. The tour never types for you.",
  "tour.note.editor.title": "Write here",
  "tour.note.editor.body": "Everything you write is kept as you go. Press <kbd>Ctrl</kbd> + <kbd>B</kbd> for bold.",
  "tour.note.save.title": "Save it",
  "tour.note.save.body": "Press <b>Save</b>. The tour goes on when you do.",
  "tour.note.synced.title": "Saving",
  "tour.note.synced.body": "It goes on when the note is saved.",
  "tour.note.synced.slow": "The save is slow. Your network may be down.",
  "tour.note.share.title": "Share it",
  "tour.note.share.body": "Press <b>Share</b> to choose who can read this note.",
  "tour.note.who.title": "Choose what they can do",
  "tour.note.who.body": "Pick a role. Nobody is invited until you press <b>Send</b>.",
  "tour.tidy.title": "Keep notebooks tidy",
  "tour.tidy.summary": "Rename, sort and archive your notebooks.",
  "tour.tidy.done": "You know where your notebooks live.",
  "tour.tidy.list.title": "Your notebooks",
  "tour.tidy.list.body": "Drag a notebook to sort it.",
  "group.start": "Getting started",
  "group.organise": "Organise",
};

// ---- the other interfaces, each with a small host implementation
const audience: Audience = {
  canSee: () => true,
  blocked: () => null,
};
const analytics: Analytics = {
  // Codes only: send them to your own counter.
  track: (e) => console.debug("walkthrough", e.type, e.tour, e.step),
};
const feedback: Feedback = {
  rate: ({ tour, helpful }) => console.debug("rated", tour.id, helpful),
  report: ({ tour, step }) => window.alert(`feedback for ${tour.id} at ${step ?? "end"}`),
};
let menuOpen = false;
const overlay: Overlay = {
  // Your dialogs: the card draws inside the one its control is in, or the
  // one open now. These are the defaults, written out.
  dialogOf: (el) => el.closest<HTMLElement>('[role="dialog"]'),
  openDialog: () => document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]'),
  hidden: () => menuOpen,
  subscribe: (l) => {
    window.addEventListener("menu", l);
    return () => window.removeEventListener("menu", l);
  },
};

const NOTEBOOK = /^nb-\d+$/;
const wt = createWalkthrough({
  tours: [firstNote, tidyUp],
  anchors: dataAttributeAnchors(),
  router: historyRouter({ notebook: NOTEBOOK }),
  // `localStorageProgress("example.progress")` keeps it across reloads.
  progress: memoryProgress(),
  active: sessionActiveStep("example.active"),
  messages: fromMap(words, scene.has("rtl") ? { dir: "rtl" } : {}),
  audience,
  analytics,
  feedback,
  overlay,
  patterns: { notebook: NOTEBOOK },
  params: () => ({ notebook: "nb-1" }),
  // Never lead a person into a secret: the app's own mark, and passwords.
  sensitive: (el) => el.closest("[data-secret]") !== null || defaultSensitive(el),
  conditions: {
    synced: (_c, env) => env.context.synced === true,
  },
  hooks: {
    onError: ({ where, error }) => console.warn("walkthrough", where, error),
  },
});

// ---- theming through the tokens: the app's accent, and a whole theme (`#brand`)
const APP: Theme = { accent: "var(--accent)", ring: "var(--accent)" };

const BRAND: Theme = {
  accent: "#0f766e",
  "accent-fg": "#ffffff",
  ring: "#14b8a6",
  radius: "4px",
  bg: "#fffbf2",
  fg: "#1c1917",
  muted: "#57534e",
  border: "#e7dcc4",
  "spotlight-color": "15, 40, 38",
  "spotlight-opacity": "0.55",
  font: "Georgia, serif",
};

// ---- a replaced piece: the step card, with the app's own look (`#custom`)
function MyStepCard(p: StepCardProps) {
  return (
    <div className="my-card">
      <strong id={p.titleId}>{p.title}</strong>
      <p>{p.body}</p>
      {p.manual ? <button onClick={p.onNext}>{p.t("wt.next")}</button> : null}
      <button onClick={p.onSkip}>{p.t("wt.skip")}</button>
    </div>
  );
}

const NOTEBOOKS = [
  ["nb-1", "Team handbook", 12],
  ["nb-2", "Meeting notes", 31],
  ["nb-3", "Recipes", 8],
] as const;

function ShareDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="scrim">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <h2 id="share-title">Share “Onboarding checklist”</h2>
        <label className="field">
          <span>People</span>
          <input defaultValue="design-team@example.com" />
        </label>
        <label className="field" {...anchorProps("share.role")}>
          <span>They can</span>
          <select defaultValue="">
            <option value="" disabled>Choose a role</option>
            <option value="read">Read</option>
            <option value="comment">Comment</option>
            <option value="edit">Edit</option>
          </select>
        </label>
        <div className="row end">
          <button className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary">Send</button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const [title, setTitle] = useState(stepArg || scene.has("share") ? "Onboarding checklist" : "");
  const [saved, setSaved] = useState(false);
  const [sharing, setSharing] = useState(scene.has("share"));
  const dark = scene.has("dark");
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dir = scene.has("rtl") ? "rtl" : "ltr";
  }, [dark]);
  return (
    <WalkthroughProvider
      walkthrough={wt}
      mode={dark ? "dark" : "light"}
      // The app's own accent; `#brand` shows a whole theme of its own.
      theme={scene.has("brand") ? BRAND : APP}
      components={scene.has("custom") ? { StepCard: MyStepCard } : undefined}
      options={{ groupText: (g) => ({ key: `group.${g}` }), helpHref: () => "#help" }}
    >
      <div className="app">
        <aside className="side">
          <p className="brand">Notebook</p>
          <nav {...anchorProps("nav.notebooks")}>
            {NOTEBOOKS.map(([id, name, n]) => (
              <a key={id} href={`/notes/${id}`} className={id === "nb-1" ? "on" : ""} onClick={(e) => {
                e.preventDefault();
                wt.router.navigate(`/notes/${id}`);
              }}>
                {name}<span>{n}</span>
              </a>
            ))}
          </nav>
        </aside>
        <main className="main">
          <header className="row">
            <input className="title" {...anchorProps("note.title")} placeholder="Untitled note"
              value={title} onChange={(e) => setTitle(e.target.value)} />
            <span className="status" {...anchorProps("note.status")}>{saved ? "Saved" : "Draft"}</span>
            <button className="ghost" {...anchorProps("note.share")} onClick={() => setSharing(true)}>Share</button>
            <button className="primary" {...anchorProps("note.save")} onClick={() => {
              setSaved(true);
              setTimeout(() => wt.setContext({ synced: true }), 500);
            }}>Save</button>
          </header>
          <div className="body" {...anchorProps("note.body")}>
            <p><b>First week</b></p>
            <p>☐ Set up your laptop and sign in to the shared drive.</p>
            <p>☐ Read the team handbook and the style guide.</p>
            <p>☐ Book a coffee with your buddy.</p>
          </div>
          <button className="ghost menu" onClick={() => { menuOpen = !menuOpen; window.dispatchEvent(new Event("menu")); }}>Menu</button>
        </main>
      </div>
      {sharing ? <ShareDialog onClose={() => setSharing(false)} /> : null}
      <TutorialsLauncher />
      <TutorialsPanel />
      <TutorialOffer />
      <TourHost />
    </WalkthroughProvider>
  );
}

// What the hash asks for, once progress is loaded.
void wt.load().then(() => {
  wt.router.navigate("/notes/nb-1");
  const at = { params: { notebook: "nb-1" } };
  if (scene.has("panel")) {
    wt.start("first-note", { ...at, step: 3 });
    wt.close();
    if (scene.has("marked")) wt.markDone("tidy-up");
    wt.setPanel(true);
  } else if (scene.has("done")) {
    wt.start("first-note", { ...at, step: 6 });
    wt.finish();
  } else if (stepArg) {
    wt.start("first-note", { ...at, step: Number(stepArg.slice(5)) });
  }
});

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
