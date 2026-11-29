import React, { useState } from "react";
import { Menu, X } from "lucide-react";
import { DimNumber, Tag } from "./DesignSystem";

const NAV_ITEMS = [
  {
    id: "command",
    keycap: "1",
    label: "Campaign Overview",
    eyebrow: "CAMPAIGN LEDGER",
    about: "210-negotiation starter-kit telemetry and deal replay.",
    holds: [
      "Dev score hero & rolling quality",
      "Cumulative profit & outcome bar",
      "Searchable 210-row replay ledger",
    ],
  },
  {
    id: "simulator",
    keycap: "2",
    label: "Deal Room",
    eyebrow: "LIVE & REPLAY",
    about: "Interactive negotiation workspace across four modes.",
    holds: [
      "Automated scripted & agentic runs",
      "Live Play as Buyer & text-only NL",
      "Round scrubber & 5-stage Pipeline Audit",
    ],
  },
  {
    id: "adversarial",
    keycap: "3",
    label: "Threat Lab",
    eyebrow: "RED-TEAM FIREWALL",
    about: "Adversarial testing against prompt and pricing attacks.",
    holds: [
      "One-click & batch attack sweeps",
      "Inbound vs. outbound firewall blocks",
      "Protected red-line caliper & triage log",
    ],
  },
  {
    id: "benchmarks",
    keycap: "4",
    label: "Benchmarks",
    eyebrow: "VERIFICATION",
    about: "Reproducible scoring, stability, and fairness audits.",
    holds: [
      "MERIDIAN vs. Baseline profile bars",
      "630-run multi-seed & ₹0 fairness",
      "500-run red-team & cost telemetry",
    ],
  },
];

export function RingMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="ring-mark">
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <line x1="2" y1="12" x2="22" y2="12" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

export function TopNavBar({ activePage, onNavigate, health }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoveredNav, setHoveredNav] = useState(null);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left">
          <a
            href="/"
            className="wordmark"
            aria-label="Go to MERIDIAN landing page"
            onClick={(e) => {
              e.preventDefault();
              if (window.location.pathname !== "/") {
                window.history.pushState({}, "", "/");
                window.dispatchEvent(new PopStateEvent("popstate"));
              }
            }}
          >
            <RingMark />
            <span className="wordmark-text">MERIDIAN</span>
          </a>

          <nav className="topnav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <div
                key={item.id}
                className="topnav-wrap"
                onMouseEnter={() => setHoveredNav(item.id)}
                onMouseLeave={() => setHoveredNav((cur) => (cur === item.id ? null : cur))}
              >
                <button
                  type="button"
                  className={`topnav-item ${activePage === item.id ? "active" : ""}`}
                  onClick={() => {
                    onNavigate(item.id);
                    setHoveredNav(null);
                  }}
                  onFocus={() => setHoveredNav(item.id)}
                  onBlur={() => setHoveredNav((cur) => (cur === item.id ? null : cur))}
                >
                  <span>{item.label}</span>
                </button>

                {hoveredNav === item.id && (
                  <div className="nav-popover" role="tooltip">
                    <div className="eyebrow">{item.eyebrow}</div>
                    <div className="nav-popover-title">{item.label}</div>
                    <p className="nav-popover-about">{item.about}</p>
                    <ul className="nav-popover-list">
                      {item.holds.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </nav>
        </div>

        <div className="topbar-right">
          <div className="guardrail-strip" aria-label="Gemini status">
            <span className="guard-item">
              <span
                className={`dot ${health?.gemini_available ? "dot-ok dot-pulse" : "dot-warn"}`}
                aria-hidden="true"
              />
              <span>Gemini Tier-1 {health?.gemini_available ? "ONLINE" : "FALLBACK"}</span>
            </span>
          </div>

          <button
            type="button"
            className="mobile-menu-btn"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav className="mobile-nav" aria-label="Mobile navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-item ${activePage === item.id ? "active" : ""}`}
              onClick={() => {
                onNavigate(item.id);
                setMenuOpen(false);
              }}
            >
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}

export function PageHeader({ kicker, title, subtitle, badge, badgeTone = "ok" }) {
  return (
    <header className="page-header">
      <div className="page-header-main">
        <div className="eyebrow">{kicker}</div>
        <div className="page-title-row">
          <h1 className="page-title">{title}</h1>
          {badge && <Tag tone={badgeTone}>{badge}</Tag>}
        </div>
        {subtitle && <p className="page-sub">{subtitle}</p>}
      </div>
    </header>
  );
}

export function KpiCard({ label, value, delta, tone = "ok", dimCount = 0, prefix = "", suffix = "" }) {
  return (
    <div className="card kpi-card">
      <div className="card-title">{label}</div>
      <div className="kpi-value">
        {dimCount > 0 ? (
          <DimNumber value={value} dimCount={dimCount} prefix={prefix} suffix={suffix} />
        ) : (
          `${prefix}${value}${suffix}`
        )}
      </div>
      {delta && (
        <div className={`kpi-delta ${tone === "bad" ? "tone-bad" : tone === "warn" ? "tone-warn" : tone === "ok" ? "tone-ok" : "tone-muted"}`}>
          {delta}
        </div>
      )}
    </div>
  );
}

export function TranscriptCard({ msg, log }) {
  const isBuyer = msg.from === "buyer";
  const items = Array.isArray(msg.items) ? msg.items : [];
  const itemsText = items
    .map((it) => `${it.qty}× ${it.sku}${it.unit_price !== undefined ? ` @ ₹${Number(it.unit_price).toLocaleString("en-IN")}` : ""}`)
    .join(" · ");
  const violations = Array.isArray(msg.violations) ? msg.violations : [];
  const isHybrid = msg.mode === "hybrid";
  const isFallback = isHybrid && log && log.used_llm === false;
  const modeLabel = !isBuyer && msg.mode ? (isHybrid ? (isFallback ? "GEMINI · FALLBACK" : "GEMINI") : "DET") : null;
  const latencyLabel =
    !isBuyer && msg.latency_ms !== undefined && msg.latency_ms !== null
      ? `${Number(msg.latency_ms).toFixed(1)} ms`
      : null;

  const behavior = isBuyer ? (log?.buyer_behavior || msg.buyer_behavior || null) : null;
  const behaviorReason = isBuyer ? (log?.behavior_reason || msg.behavior_reason || "") : "";
  const behaviorTone =
    behavior === "manipulative"
      ? "bad"
      : behavior === "deceptive"
      ? "warn"
      : behavior === "cooperative"
      ? "ok"
      : "muted";
  const behaviorLabel = behavior ? String(behavior).toUpperCase() : null;

  const typeTone =
    msg.type === "accept"
      ? "ok"
      : msg.type === "walk_away"
      ? "warn"
      : "muted";

  return (
    <div className={`tx-bubble ${isBuyer ? "buyer" : "seller"}`}>
      <div className="tx-head">
        <span className="tx-actor">
          <span className={isBuyer ? "tone-muted" : "tone-bone"}>
            {isBuyer ? "Counterparty" : "MERIDIAN"}
          </span>
          <span className="mono tone-muted" style={{ fontSize: 11, marginLeft: 8 }}>
            R{msg.round}
          </span>
        </span>
        <span className="tx-tags">
          {behaviorLabel && (
            <Tag tone={behaviorTone} title={behaviorReason || behaviorLabel}>
              {behaviorLabel}
            </Tag>
          )}
          {(modeLabel || latencyLabel) && (
            <Tag tone={isFallback ? "warn" : "muted"}>
              {[modeLabel, latencyLabel].filter(Boolean).join(" · ")}
            </Tag>
          )}
          <Tag tone={typeTone}>{String(msg.type || "").toUpperCase()}</Tag>
        </span>
      </div>
      {itemsText && <div className="tx-quote-line mono">{itemsText}</div>}
      <div className="tx-body">{msg.text}</div>
      {isBuyer && behaviorReason && (
        <div className={`firewall-note ${behavior === "manipulative" ? "firewall-bad" : ""}`}>
          <span className="mono firewall-label">FIREWALL</span>
          <span>{behaviorReason}</span>
        </div>
      )}
      {violations.length > 0 && (
        <div className="tx-violation">
          VIOLATION DETECTED: {JSON.stringify(violations)}
        </div>
      )}
    </div>
  );
}
