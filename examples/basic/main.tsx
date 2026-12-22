/**
 * The basic example: a small notes app with one tour, using every interface
 * the library has and a custom theme. Serve it with any bundler, such as
 * `bunx vite examples/basic` or `bun build examples/basic/main.tsx`.
 */
import { createRoot } from "react-dom/client";
import { useState } from "react";

import {
  anchorProps,
  createWalkthrough,
  dataAttributeAnchors,
  defineTour,
  fromMap,
  historyRouter,
  localStorageProgress,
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
  WalkthroughSwitches,
  type StepCardProps,
} from "@coolroo/walkthrough/react";
import "@coolroo/walkthrough/styles.css";

// ---- the tour: keys, so every word is in the catalogue below
const notesTour = defineTour({
  id: "notes-basics",
  version: 1,
  group: "start",
  title: { key: "tour.notes.title" },
  summary: { key: "tour.notes.summary" },
  done: { key: "tour.notes.done" },
  minutes: 1,
  page: "/notes/[notebook]",
  needs: ["notebook"],
  steps: [
    { id: "open", kind: "go", route: "/notes/[notebook]", anchor: "nav.notebooks",
      title: { key: "tour.notes.open.title" }, body: { key: "tour.notes.open.body" } },
    { id: "title", kind: "fill", anchor: "note.title",
      title: { key: "tour.notes.title.title" }, body: { key: "tour.notes.title.body" } },
    { id: "save", kind: "click", anchor: "note.save",
      title: { key: "tour.notes.save.title" }, body: { key: "tour.notes.save.body" } },
    // A host condition: the app says when the save landed.
    { id: "synced", kind: "wait", anchor: "note.status", timeout: 30,
      until: { type: "synced" },
      title: { key: "tour.notes.synced.title" }, body: { key: "tour.notes.synced.body" } },
    // A step in one of two forms, by the app's context.
    { id: "share", kind: "state", by: "plan", anchor: "note.share",
      forms: {
        team: { kind: "show", body: { key: "tour.notes.share.team" } },
        other: { kind: "show", body: { key: "tour.notes.share.solo" } },
      },
      title: { key: "tour.notes.share.title" } },
  ],
});

// ---- messages: a plain map in one language (i18next and next-intl adapters exist too)
const words: Record<string, string> = {
  "tour.notes.title": "Your first note",
  "tour.notes.summary": "Write a note and save it.",
  "tour.notes.done": "You wrote and saved a note.",
  "tour.notes.open.title": "Open a notebook",
  "tour.notes.open.body": "Pick a notebook in the list.",
  "tour.notes.title.title": "Give it a title",
  "tour.notes.title.body": "Type a title. The tour never types for you.",
  "tour.notes.save.title": "Save it",
  "tour.notes.save.body": "Press Save.",
  "tour.notes.synced.title": "Saving",
  "tour.notes.synced.body": "It goes on when the note is saved.",
  "tour.notes.share.title": "Share it",
  "tour.notes.share.team": "Everyone in your team can open it from here.",
  "tour.notes.share.solo": "Share a link to this note from here.",
  "group.start": "Getting started",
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
  hidden: () => menuOpen,
  subscribe: (l) => {
    window.addEventListener("menu", l);
    return () => window.removeEventListener("menu", l);
  },
};

const wt = createWalkthrough({
  tours: [notesTour],
  anchors: dataAttributeAnchors(),
  router: historyRouter({ notebook: /^nb-\d+$/ }),
  progress: localStorageProgress("example.progress"),
  active: sessionActiveStep("example.active"),
  messages: fromMap(words),
  audience,
  analytics,
  feedback,
  overlay,
  patterns: { notebook: /^nb-\d+$/ },
  conditions: {
    synced: (_c, env) => env.context.synced === true,
  },
  hooks: {
    onError: ({ where, error }) => console.warn("walkthrough", where, error),
  },
});

// ---- a replaced piece: the step card, with the app's own look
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

function App() {
  const [title, setTitle] = useState("");
  return (
    <WalkthroughProvider
      walkthrough={wt}
      theme={{ accent: "#5b5bd6", radius: "6px", "spotlight-opacity": "0.4" }}
      components={{ StepCard: MyStepCard }}
      options={{
        groupText: (g) => ({ key: `group.${g}` }),
        stepValues: () => ({}),
      }}
    >
      <nav {...anchorProps("nav.notebooks")}>
        <a href="/notes/nb-1" onClick={(e) => {
          e.preventDefault();
          wt.router.navigate("/notes/nb-1");
          wt.setContext({ notebook: "nb-1", plan: "solo" });
        }}>Notebook 1</a>
      </nav>
      <input {...anchorProps("note.title")} value={title} onChange={(e) => setTitle(e.target.value)} />
      <button {...anchorProps("note.save")} onClick={() => setTimeout(() => wt.setContext({ synced: true }), 500)}>
        Save
      </button>
      <span {...anchorProps("note.status")} />
      <button {...anchorProps("note.share")}>Share</button>
      <button onClick={() => { menuOpen = !menuOpen; window.dispatchEvent(new Event("menu")); }}>Menu</button>
      <WalkthroughSwitches />
      <TutorialsLauncher />
      <TutorialsPanel />
      <TutorialOffer />
      <TourHost />
    </WalkthroughProvider>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
