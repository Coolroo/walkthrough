"use client";

import type { CSSProperties } from "react";

import type {
  ArrowProps,
  Components,
  DoneCardProps,
  LauncherProps,
  OfferCardProps,
  PanelProps,
  PanelRowProps,
  ProgressProps,
  SkipConfirmProps,
  SpotlightProps,
  StepCardProps,
  SwitchesProps,
} from "./types.js";

/**
 * The default UI. Each piece is plain markup with `wt-*` classes, styled by
 * `styles.css` through the `--wt-*` tokens; replace any of them through
 * the provider's `components`.
 */

const PAD = 6;

export function Spotlight({ rect, pulse }: SpotlightProps) {
  if (!rect) return <div className="wt-dim" aria-hidden />;
  const style: CSSProperties = {
    top: rect.top - PAD,
    left: rect.left - PAD,
    width: rect.width + PAD * 2,
    height: rect.height + PAD * 2,
  };
  return (
    <div
      className={pulse ? "wt-spotlight wt-pulse" : "wt-spotlight"}
      style={style}
      aria-hidden
    />
  );
}

export function Arrow({ placement }: ArrowProps) {
  if (!placement.side || placement.arrow === null) return null;
  const along =
    placement.side === "top" || placement.side === "bottom" ? "left" : "top";
  return (
    <span
      className={`wt-arrow wt-arrow-${placement.side}`}
      style={{ [along]: placement.arrow }}
      aria-hidden
    />
  );
}

export function Progress({ index, total, t }: ProgressProps) {
  return (
    <div className="wt-progress">
      <span className="wt-step-of">{t("wt.stepOf", { n: index + 1, total })}</span>
      <span
        className="wt-bar"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index + 1}
      >
        <span style={{ width: `${((index + 1) / total) * 100}%` }} />
      </span>
    </div>
  );
}

function cardStyle(p: { top: number; left: number; width: number }): CSSProperties {
  return { top: p.top, left: p.left, width: p.width };
}

export function StepCard(p: StepCardProps) {
  const { t } = p;
  // A missing control, or a step past its time limit: the way out, Skip
  // this step, Stop and Report a problem, in place of the usual buttons.
  const missing = p.status === "missing";
  const stuck = missing || p.slow;
  const held = p.status === "held";
  return (
    <>
      <p className="wt-title" id={p.titleId}>
        {missing ? t("wt.missing") : held ? t("wt.heldTitle") : p.title}
      </p>
      {p.restarted ? <p className="wt-note">{t("wt.restarted")}</p> : null}
      {missing ? (
        <p className="wt-body">{t("wt.missingBody", { step: p.title })}</p>
      ) : held ? (
        <>
          <p className="wt-body">{t("wt.held")}</p>
          <p className="wt-note">{t("wt.heldNext", { step: p.title })}</p>
        </>
      ) : (
        <p className="wt-body">{p.body}</p>
      )}
      {p.status === "looking" ? <p className="wt-note">{t("wt.looking")}</p> : null}
      {p.waiting && !stuck && !held ? (
        <p className="wt-waiting" aria-live="polite">
          <span className="wt-clock" aria-hidden />
          {p.waiting}
        </p>
      ) : null}
      {p.slow && !missing ? (
        <p className="wt-slow" role="status">
          {p.slowText}
        </p>
      ) : null}
      {stuck ? (
        <div className="wt-actions">
          {p.onReport ? (
            <button type="button" className="wt-link" onClick={p.onReport}>
              {t("wt.reportProblem")}
            </button>
          ) : null}
          <span className="wt-grow" />
          <button type="button" className="wt-button" onClick={p.onStop}>
            {t("wt.stop")}
          </button>
          <button type="button" className="wt-button wt-primary" onClick={p.onSkipStep}>
            {t("wt.skipStep")}
          </button>
        </div>
      ) : (
        <div className="wt-actions">
          <button type="button" className="wt-link" onClick={p.onSkip}>
            {t("wt.skip")}
          </button>
          <span className="wt-grow" />
          {p.canBack ? (
            <button type="button" className="wt-button" onClick={p.onBack}>
              {t("wt.back")}
            </button>
          ) : null}
          {p.onGo ? (
            <button type="button" className="wt-button wt-primary" onClick={p.onGo}>
              {t("wt.takeMeThere")}
            </button>
          ) : null}
          {p.manual ? (
            <button type="button" className="wt-button wt-primary" onClick={p.onNext}>
              {p.index + 1 === p.total ? t("wt.done") : t("wt.next")}
            </button>
          ) : null}
        </div>
      )}
      {p.onReport && !stuck ? (
        <button type="button" className="wt-link wt-report" onClick={p.onReport}>
          {t("wt.wrong")}
        </button>
      ) : null}
    </>
  );
}

export function SkipConfirm({ title, onStay, onLeave, t, titleId }: SkipConfirmProps) {
  return (
    <>
      <p className="wt-title" id={titleId}>
        {t("wt.skipTitle")}
      </p>
      <p className="wt-body">{t("wt.skipBody")}</p>
      <p className="wt-note">{title}</p>
      <div className="wt-actions">
        <span className="wt-grow" />
        <button type="button" className="wt-button" onClick={onStay} autoFocus>
          {t("wt.stay")}
        </button>
        <button type="button" className="wt-button wt-primary" onClick={onLeave}>
          {t("wt.leave")}
        </button>
      </div>
    </>
  );
}

export function DoneCard(p: DoneCardProps) {
  const { t } = p;
  return (
    <>
      <span className="wt-tick" aria-hidden />
      <p className="wt-title" id={p.titleId}>
        {t("wt.doneTitle", { title: p.title })}
      </p>
      {p.body ? <p className="wt-body">{p.body}</p> : null}
      {p.onRate ? (
        <div className="wt-rate">
          {p.helpful === null ? (
            <>
              <span>{t("wt.helpful")}</span>
              <button type="button" className="wt-button" onClick={() => p.onRate?.(true)}>
                {t("wt.yes")}
              </button>
              <button type="button" className="wt-button" onClick={() => p.onRate?.(false)}>
                {t("wt.no")}
              </button>
            </>
          ) : (
            <span>{t("wt.thanks")}</span>
          )}
          {p.onTellMore ? (
            <button type="button" className="wt-link" onClick={p.onTellMore}>
              {t("wt.tellMore")}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="wt-actions">
        {p.learnMore ? (
          <a className="wt-link" href={p.learnMore}>
            {t("wt.learnMore")}
          </a>
        ) : null}
        <span className="wt-grow" />
        {p.next ? (
          <button type="button" className="wt-button" onClick={p.next.start}>
            {t("wt.nextTutorial", { title: p.next.title })}
          </button>
        ) : null}
        <button type="button" className="wt-button wt-primary" onClick={p.onClose}>
          {t("wt.close")}
        </button>
      </div>
    </>
  );
}

export function Launcher({ open, dot, onClick, t, className }: LauncherProps) {
  return (
    <button
      type="button"
      className={["wt-launcher", className].filter(Boolean).join(" ")}
      aria-expanded={open}
      onClick={onClick}
    >
      <span className="wt-launcher-icon" aria-hidden />
      {t("wt.launcher")}
      {dot ? <span className="wt-dot" aria-hidden /> : null}
    </button>
  );
}

export function PanelRow(p: PanelRowProps) {
  const { t, state } = p;
  const mark = state.at === "done" ? p.onUnmark : p.onMarkDone;
  const marked = state.at === "done" && state.marked === true;
  const meta =
    state.at === "started"
      ? t("wt.rowStarted", { n: state.step + 1, total: p.tour.steps.length })
      : state.at === "done"
        ? t("wt.rowDone")
        : state.at === "skipped"
          ? t("wt.rowSkipped")
          : t("wt.rowNew", { minutes: p.tour.minutes ?? 1, steps: p.tour.steps.length });
  return (
    <li className="wt-row" data-state={state.at}>
      <span className={`wt-row-mark wt-row-${state.at}`} aria-hidden>
        {state.at === "started" ? state.step + 1 : null}
      </span>
      <div className="wt-row-text">
        <p className="wt-row-title">{p.title}</p>
        {p.summary ? <p className="wt-row-summary">{p.summary}</p> : null}
        <p className="wt-row-meta">{p.blocked ?? meta}</p>
        {p.onFeedback ? (
          <button type="button" className="wt-link" onClick={p.onFeedback}>
            {t("wt.feedback")}
          </button>
        ) : null}
      </div>
      <div className="wt-row-actions">
        {p.blocked ? null : state.at === "started" ? (
          <>
            <button type="button" className="wt-button wt-primary" onClick={p.onResume}>
              {t("wt.resume")}
            </button>
            <button type="button" className="wt-link" onClick={p.onRestart}>
              {t("wt.startOver")}
            </button>
          </>
        ) : state.at === "done" ? (
          <button type="button" className="wt-button" onClick={p.onRestart}>
            {t("wt.replay")}
          </button>
        ) : (
          <button type="button" className="wt-button" onClick={p.onStart}>
            {t("wt.start")}
          </button>
        )}
        {mark ? (
          // One button for both, so focus stays on it after the press.
          <button key="mark" type="button" className="wt-link wt-row-mark-action" onClick={mark}>
            {t(state.at === "done" ? "wt.unmark" : "wt.markDone")}
          </button>
        ) : null}
      </div>
      <span className="wt-live" role="status">
        {marked ? t("wt.rowMarked") : ""}
      </span>
    </li>
  );
}

export function Panel(p: PanelProps) {
  const { t } = p;
  if (!p.open) return null;
  return (
    <>
      <div className="wt-panel-scrim" onClick={p.onClose} aria-hidden />
      <section
        className="wt-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wt-panel-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") p.onClose();
        }}
      >
        <header className="wt-panel-head">
          <h2 id="wt-panel-title" className="wt-title">
            {t("wt.panelTitle")}
          </h2>
          <span className="wt-note">{t("wt.doneOf", p.done)}</span>
          <button type="button" className="wt-close" onClick={p.onClose} aria-label={t("wt.close")}>
            <span className="wt-close-icon" aria-hidden />
          </button>
        </header>
        <input
          className="wt-search"
          type="search"
          value={p.query}
          placeholder={t("wt.search")}
          aria-label={t("wt.search")}
          onChange={(e) => p.onQuery(e.target.value)}
          autoFocus
        />
        <div className="wt-panel-body">
          {p.empty ? <p className="wt-note">{t("wt.noMatch")}</p> : null}
          {p.sections.map((s) => (
            <section key={s.id} className="wt-section">
              <h3 className="wt-section-head">{s.heading}</h3>
              <ul className="wt-rows">{s.rows}</ul>
            </section>
          ))}
        </div>
        <footer className="wt-panel-foot">{p.switches}</footer>
      </section>
    </>
  );
}

export function OfferCard({ tour, title, onStart, onLater, t }: OfferCardProps) {
  return (
    <>
      <p className="wt-title">{t("wt.offerTitle")}</p>
      <p className="wt-body">
        {t("wt.offerBody", { minutes: tour.minutes ?? 1, title })}
      </p>
      <div className="wt-actions wt-end">
        <button type="button" className="wt-button" onClick={onLater}>
          {t("wt.offerLater")}
        </button>
        <button type="button" className="wt-button wt-primary" onClick={onStart}>
          {t("wt.offerStart")}
        </button>
      </div>
    </>
  );
}

export function Switches({ switches, onChange, show, t }: SwitchesProps) {
  const label = { offers: "wt.offersSwitch", marks: "wt.marksSwitch" } as const;
  return (
    <div className="wt-switches">
      {show.map((name) => {
        const on = switches?.[name] ?? true;
        return (
          <label key={name} className="wt-switch-row">
            <span>{t(label[name])}</span>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={t(label[name])}
              disabled={!switches}
              className="wt-switch"
              onClick={() => onChange(name, !on)}
            >
              <span aria-hidden />
            </button>
          </label>
        );
      })}
    </div>
  );
}

export const DEFAULT_COMPONENTS: Components = {
  StepCard,
  Spotlight,
  Arrow,
  Progress,
  SkipConfirm,
  DoneCard,
  Launcher,
  Panel,
  PanelRow,
  OfferCard,
  Switches,
};

export { cardStyle };
