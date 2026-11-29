import React, { useEffect, useState } from "react";
import { api } from "../api";
import { HERO_CONTENT } from "./content";
import "./landing.css";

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

  return (
    <div className="landing-root" data-overview-loaded={Boolean(overview)}>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <main id="main-content">
        <section className="sand-panel hero-panel" aria-label="Introduction">
          <div className="hero-vline hero-vline-1" aria-hidden="true" />
          <div className="hero-vline hero-vline-2" aria-hidden="true" />
          <div className="hero-hline hero-hline-1" aria-hidden="true" />
          <div className="hero-hline hero-hline-2" aria-hidden="true" />

          {/* Top Row */}
          <div className="hero-top-cell" style={{ gridColumn: 1, gridRow: 1 }}>
            <a href="/" className="hero-wordmark">
              {HERO_CONTENT.wordmark}
            </a>
          </div>
          <div className="hero-top-cell hero-nav-hide-sm" style={{ gridColumn: 2, gridRow: 1 }}>
            <a href="#the-problem" className="hero-nav-link">
              {HERO_CONTENT.navGuardrails}
            </a>
          </div>
          <div className="hero-top-cell" style={{ gridColumn: 3, gridRow: 1 }}>
            <a href="#how-it-works" className="hero-nav-link hero-nav-hide-sm">
              {HERO_CONTENT.navHowItWorks}
            </a>
            <a href="/app" className="hero-cta-link" onClick={handleOpenApp}>
              {HERO_CONTENT.ctaLabel}
            </a>
          </div>

          {/* Left-middle */}
          <div className="hero-mid-left">
            <div className="mono-label">
              {HERO_CONTENT.eyebrowLeft[0]}
              <br />
              {HERO_CONTENT.eyebrowLeft[1]}
            </div>
          </div>

          {/* Centre-left / right ring slot (Phase 2) */}
          <div className="hero-ring-cell">
            <div
              style={{
                width: 260,
                height: 260,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
              aria-hidden="true"
            />
            <a href="#the-problem" className="mono-label hero-scroll-label" style={{ textDecoration: "none" }}>
              {HERO_CONTENT.scrollLabel}
            </a>
          </div>

          {/* Bottom-left: Giant Headline */}
          <div className="hero-bottom-left">
            <h1 className="hero-headline">
              {HERO_CONTENT.headlineLines.map((line) => (
                <span key={line} className="hero-headline-line">
                  <span>{line}</span>
                </span>
              ))}
            </h1>
          </div>

          {/* Bottom-right: Three-tone lead */}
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
