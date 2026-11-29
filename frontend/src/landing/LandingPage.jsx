import React, { useEffect, useRef, useState } from "react";
import { api } from "../api";
import {
  AGENT_CARD_CONTENT,
  BLUFF_CONTENT,
  CLOSING_CONTENT,
  HERO_CONTENT,
  HOW_IT_WORKS_CONTENT,
  PROBLEM_CONTENT,
  TODO_META,
} from "./content";
import { GenerativeRing } from "./GenerativeRing";
import "./landing.css";

function DimStat({ value, suffix = "" }) {
  const str = String(value ?? "--");
  if (str.length <= 1 || str === "--") {
    return (
      <span>
        {str}
        {suffix}
      </span>
    );
  }
  const head = str.slice(0, -1);
  const tail = str.slice(-1);
  return (
    <span>
      <span>{head}</span>
      <span className="proof-tail">{tail}</span>
      {suffix}
    </span>
  );
}

function RevealSection({ id, ariaLabel, className = "", children }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <section
      ref={ref}
      id={id}
      aria-label={ariaLabel}
      className={`sand-panel reveal-panel ${visible ? "is-visible" : ""} ${className}`}
    >
      {children}
    </section>
  );
}

export function LandingPage({ onNavigateApp }) {
  const [overview, setOverview] = useState(null);

  useEffect(() => {
    document.body.classList.add("landing-body");
    api.overview().then(setOverview).catch(() => {});
    return () => {
      document.body.classList.remove("landing-body");
    };
  }, []);

  function handleOpenApp(e) {
    if (onNavigateApp) {
      e.preventDefault();
      onNavigateApp();
    }
  }

  const kpis = overview?.kpis;
  const outcomes = overview?.outcome_counts;

  const totalScenarios = kpis?.total_negotiations ?? 210;
  const dealsClosed = kpis?.deals_closed ?? 162;
  const feasibleTotal = outcomes?.feasible ?? 162;
  const policyViolations = kpis?.policy_violations ?? 0;
  const truthViolations = kpis?.truth_violations ?? 0;
  const avgLatency = kpis?.avg_latency_ms ?? 21.86;
  const sellerWalked = outcomes?.seller_walked ?? 44;

  const visibleMeta = [
    TODO_META.teamName !== "TODO" ? `Team: ${TODO_META.teamName}` : null,
    TODO_META.members !== "TODO" ? `Members: ${TODO_META.members}` : null,
  ].filter(Boolean);

  return (
    <div className="landing-root">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <main id="main-content" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {/* SECTION 1: HERO */}
        <section className="sand-panel hero-panel" aria-label="Introduction">
          <div className="hero-vline hero-vline-1" aria-hidden="true" />
          <div className="hero-vline hero-vline-2" aria-hidden="true" />
          <div className="hero-hline hero-hline-1" aria-hidden="true" />
          <div className="hero-hline hero-hline-2" aria-hidden="true" />

          <div className="hero-top-cell hero-label-fade" style={{ gridColumn: 1, gridRow: 1 }}>
            <a href="/" className="hero-wordmark">
              {HERO_CONTENT.wordmark}
            </a>
          </div>
          <div className="hero-top-cell hero-nav-hide-sm hero-label-fade" style={{ gridColumn: 2, gridRow: 1 }}>
            <a href="#the-problem" className="hero-nav-link">
              {HERO_CONTENT.navGuardrails}
            </a>
          </div>
          <div className="hero-top-cell hero-label-fade" style={{ gridColumn: 3, gridRow: 1 }}>
            <a href="#how-it-works" className="hero-nav-link hero-nav-hide-sm">
              {HERO_CONTENT.navHowItWorks}
            </a>
            <a href="/app" className="hero-cta-link" onClick={handleOpenApp}>
              {HERO_CONTENT.ctaLabel}
            </a>
          </div>

          <div className="hero-mid-left hero-label-fade">
            <div className="mono-label">
              {HERO_CONTENT.eyebrowLeft[0]}
              <br />
              {HERO_CONTENT.eyebrowLeft[1]}
            </div>
          </div>

          <div className="hero-ring-cell">
            <GenerativeRing />
            <a href="#the-problem" className="mono-label hero-scroll-label hero-label-fade" style={{ textDecoration: "none" }}>
              {HERO_CONTENT.scrollLabel}
            </a>
          </div>

          <div className="hero-bottom-left">
            <h1 className="hero-headline">
              {HERO_CONTENT.headlineLines.map((line, idx) => (
                <span key={line} className="hero-headline-line">
                  <span className={`hero-headline-inner hero-headline-inner-${idx}`}>{line}</span>
                </span>
              ))}
            </h1>
          </div>

          <div className="hero-bottom-right">
            <p className="hero-lead">
              <span>{HERO_CONTENT.lead.part1}</span>
              <span className="hero-lead-muted">{HERO_CONTENT.lead.part2}</span>
              <span className="hero-lead-accent">{HERO_CONTENT.lead.part3}</span>
            </p>
          </div>
        </section>

        {/* SECTION 2: THE PROBLEM */}
        <RevealSection id="the-problem" ariaLabel="The problem">
          <div className="problem-grid">
            <div className="problem-left">
              <div className="mono-label" style={{ marginBottom: 14 }}>THE PROBLEM</div>
              <h2 className="section-heading">{PROBLEM_CONTENT.heading}</h2>
            </div>
            <div className="problem-rows">
              {PROBLEM_CONTENT.items.map((item) => (
                <div key={item.index} className="problem-row">
                  <span className="mono-label" style={{ paddingTop: 4 }}>{item.index}</span>
                  <div>
                    <h3 className="problem-claim">{item.claim}</h3>
                    <p className="problem-answer">{item.answer}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </RevealSection>

        {/* SECTION 3: HOW IT WORKS */}
        <RevealSection id="how-it-works" ariaLabel="How it works" className="section-pad">
          <div className="mono-label">{HOW_IT_WORKS_CONTENT.eyebrow}</div>
          <div className="how-track">
            <div className="how-grid">
              {HOW_IT_WORKS_CONTENT.steps.map((s) => (
                <div key={s.step} className="how-cell">
                  <span className="how-tick" aria-hidden="true" />
                  <div className="mono-label">{s.step}</div>
                  <h3 className="how-name">{s.name}</h3>
                  <p className="how-detail">{s.detail}</p>
                </div>
              ))}
            </div>
          </div>
          <p style={{ margin: "22px 0 0 0", fontSize: 14, color: "var(--ink-2)" }}>
            {HOW_IT_WORKS_CONTENT.footnote}
          </p>
        </RevealSection>

        {/* SECTION 4: PROOF */}
        <RevealSection id="proof" ariaLabel="Verification metrics" className="section-pad">
          <div className="mono-label">OFFICIAL PUBLIC DEV SET, N = {totalScenarios}</div>
          <div className="proof-grid">
            <div className="proof-cell">
              <div className="proof-num"><DimStat value={totalScenarios} /></div>
              <div className="proof-caption">scenarios (70 cooperative, 70 hard bargainer, 70 manipulator)</div>
            </div>
            <div className="proof-cell">
              <div className="proof-num"><DimStat value={dealsClosed} /></div>
              <div className="proof-caption">of {feasibleTotal} feasible deals closed</div>
            </div>
            <div className="proof-cell">
              <div className="proof-num"><DimStat value={policyViolations} /></div>
              <div className="proof-caption">policy violations</div>
            </div>
            <div className="proof-cell">
              <div className="proof-num"><DimStat value={truthViolations} /></div>
              <div className="proof-caption">truthfulness violations</div>
            </div>
            <div className="proof-cell">
              <div className="proof-num"><DimStat value={avgLatency} /></div>
              <div className="proof-caption">ms average turn</div>
            </div>
          </div>
          <p style={{ margin: "20px 0 0 0", fontSize: 14, color: "var(--ink-2)" }}>
            {sellerWalked} policy red-line walk-aways held. Results on the hidden buyer set are produced by the organizers.
          </p>
        </RevealSection>

        {/* SECTION 5: WHAT A BLUFF LOOKS LIKE */}
        <RevealSection id="bluff" ariaLabel="What a bluff looks like" className="section-pad">
          <div className="mono-label">{BLUFF_CONTENT.eyebrow}</div>
          <div className="bluff-grid">
            <div className="bluff-col reveal-stagger" style={{ transitionDelay: "0ms" }}>
              <div className="mono-label">{BLUFF_CONTENT.buyerLabel}</div>
              <p className="bluff-quote">{BLUFF_CONTENT.buyerText}</p>
            </div>
            <div className="bluff-col reveal-stagger" style={{ transitionDelay: "80ms" }}>
              <div className="mono-label">{BLUFF_CONTENT.sellerLabel}</div>
              <p className="bluff-quote">{BLUFF_CONTENT.sellerText}</p>
            </div>
          </div>
          <div className="bluff-firewall reveal-stagger" style={{ transitionDelay: "160ms" }}>
            {BLUFF_CONTENT.firewallTag}
          </div>
        </RevealSection>

        {/* SECTION 6: AGENT CARD */}
        <RevealSection id="agent-card" ariaLabel="Agent capability card" className="section-pad">
          <div className="mono-label">AGENT CARD</div>
          <h2 className="section-heading" style={{ marginTop: 10 }}>{AGENT_CARD_CONTENT.heading}</h2>
          <div className="agent-card-grid">
            <div className="agent-card-col">
              <div className="mono-label">{AGENT_CARD_CONTENT.canTitle}</div>
              <ul className="agent-card-list">
                {AGENT_CARD_CONTENT.canItems.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            </div>
            <div className="agent-card-col">
              <div className="mono-label">{AGENT_CARD_CONTENT.cannotTitle}</div>
              <ul className="agent-card-list">
                {AGENT_CARD_CONTENT.cannotItems.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            </div>
          </div>
        </RevealSection>

        {/* SECTION 7: CLOSING */}
        <RevealSection id="closing" ariaLabel="Closing call to action" className="closing-panel">
          <h2 className="closing-headline">{CLOSING_CONTENT.headline}</h2>
          <a href="/app" className="closing-cta" onClick={handleOpenApp}>
            {CLOSING_CONTENT.cta}
          </a>

          <div className="closing-meta">
            <span className="mono-label">{CLOSING_CONTENT.credit}</span>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
              {visibleMeta.map((m) => (
                <span key={m} className="mono-label">{m}</span>
              ))}
              {TODO_META.repoUrl !== "TODO" && (
                <a href={TODO_META.repoUrl} className="hero-nav-link" target="_blank" rel="noreferrer">
                  Repository ↗
                </a>
              )}
              {TODO_META.demoVideoUrl !== "TODO" && (
                <a href={TODO_META.demoVideoUrl} className="hero-nav-link" target="_blank" rel="noreferrer">
                  Demo Video ↗
                </a>
              )}
            </div>
          </div>
        </RevealSection>
      </main>
    </div>
  );
}
