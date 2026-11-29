import React, { useEffect } from "react";
import { HERO_CONTENT } from "./content";
import { GenerativeRing } from "./GenerativeRing";
import "./landing.css";

export function LandingPage({ onNavigateApp }) {
  useEffect(() => {
    document.body.classList.add("landing-body");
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

  return (
    <div className="landing-root">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <main id="main-content">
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
            <span className="mono-label">{HERO_CONTENT.navGuardrails}</span>
          </div>
          <div className="hero-top-cell hero-label-fade" style={{ gridColumn: 3, gridRow: 1 }}>
            <span className="mono-label hero-nav-hide-sm">{HERO_CONTENT.navHowItWorks}</span>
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
      </main>
    </div>
  );
}
