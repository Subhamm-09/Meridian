import React from "react";
import {
  Activity,
  BarChart3,
  Layers,
  MessageSquare,
  ShieldAlert,
  Sliders,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "command", keycap: "1", label: "Campaign Overview", icon: BarChart3 },
  { id: "simulator", keycap: "2", label: "Deal Room & Replay", icon: MessageSquare },
  { id: "monitor", keycap: "3", label: "Decision Stack & Audit", icon: Layers },
  { id: "economics", keycap: "4", label: "Mandate Designer", icon: Sliders },
  { id: "adversarial", keycap: "5", label: "Exception & Threat Lab", icon: ShieldAlert },
  { id: "benchmarks", keycap: "6", label: "Benchmark & Fairness", icon: Activity },
];

export function Sidebar({ activePage, onNavigate, health, kpis }) {
  return (
    <aside className="sidebar">
      <div className="brand-box">
        <div className="brand-row">
          <div className="brand-logo">M</div>
          <div className="brand-title">MERIDIAN</div>
        </div>
        <div className="brand-sub">Autonomous Negotiation Platform</div>
      </div>

      <div className="nav-section-label">Workspace</div>
      <nav className="nav-list">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav-item ${activePage === item.id ? "active" : ""}`}
              onClick={() => onNavigate(item.id)}
            >
              <span className="nav-item-left">
                <Icon size={16} />
                <span>{item.label}</span>
              </span>
              <span className="keycap">{item.keycap}</span>
            </button>
          );
        })}
      </nav>

      <div className="health-box">
        <div className="nav-section-label" style={{ padding: 0, marginBottom: "0.4rem" }}>
          Mandate Guardrails
        </div>
        <div className="health-row">
          <span><span className="dot dot-emerald" />Policy Guardian</span>
          <b className="tone-emerald mono">{health?.policy_guardian || "LOCKED"}</b>
        </div>
        <div className="health-row">
          <span><span className="dot dot-emerald" />Truthfulness Gate</span>
          <b className="tone-emerald mono">{health?.truthfulness_gate || "ACTIVE"}</b>
        </div>
        <div className="health-row">
          <span><span className="dot dot-brand" />Gemini Tier-1</span>
          <b className={`${health?.gemini_available ? "tone-brand" : "tone-muted"} mono`}>
            {health?.gemini_available ? "ONLINE" : "FALLBACK"}
          </b>
        </div>
        {kpis && (
          <div className="health-row" style={{ marginTop: "0.45rem", paddingTop: "0.45rem", borderTop: "1px solid var(--border)" }}>
            <span>Dev Score</span>
            <b className="tone-brand mono">{kpis.overall_score} / {kpis.baseline_score}</b>
          </div>
        )}
      </div>
    </aside>
  );
}

export function TopStatusBar({ kpis, health }) {
  return (
    <div className="top-bar">
      <div className="top-bar-group">
        <span>
          Campaign Index: <b className="tone-emerald mono">{kpis?.overall_score ?? "--"}</b>{" "}
          {kpis?.baseline_score && (
            <span className="tone-brand mono">(+{(kpis.overall_score - kpis.baseline_score).toFixed(1)} vs Baseline)</span>
          )}
        </span>
        <span className="top-sep" />
        <span>
          Feasible Agreement Rate: <b className="mono">{kpis?.feasible_deal_rate_pct ?? "--"}%</b>
        </span>
        <span className="top-sep" />
        <span>
          Guardrail Breaches:{" "}
          <b className={`${(kpis?.policy_violations || 0) + (kpis?.truth_violations || 0) === 0 ? "tone-emerald" : "tone-red"} mono`}>
            {kpis ? kpis.policy_violations + kpis.truth_violations : "--"}
          </b>
        </span>
      </div>
      <div className="top-bar-group">
        <span>
          Avg Latency: <b className="tone-brand mono">{kpis?.avg_latency_ms ?? "--"} ms/turn</b>
        </span>
        <span className="top-sep" />
        <span className="mono">{health?.gemini_model || "gemini-2.5-flash"}</span>
      </div>
    </div>
  );
}

export function PageHeader({ kicker, title, subtitle, badge, badgeTone = "emerald" }) {
  return (
    <header className="page-header">
      <div>
        <div className="page-kicker">{kicker}</div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <div className="page-sub">{subtitle}</div>}
      </div>
      {badge && <span className={`pill pill-${badgeTone}`}>{badge}</span>}
    </header>
  );
}

export function KpiCard({ label, value, delta, tone = "emerald" }) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {delta && <div className={`kpi-delta tone-${tone}`}>{delta}</div>}
    </div>
  );
}

export function TranscriptCard({ msg }) {
  const isBuyer = msg.from === "buyer";
  const items = Array.isArray(msg.items) ? msg.items : [];
  const itemsText = items
    .map((it) => `${it.qty}× ${it.sku}${it.unit_price !== undefined ? ` @ ₹${Number(it.unit_price).toLocaleString("en-IN")}` : ""}`)
    .join(" · ");
  const violations = Array.isArray(msg.violations) ? msg.violations : [];

  return (
    <div className={`tx-bubble ${isBuyer ? "buyer" : "seller"}`}>
      <div className="tx-head">
        <span className={isBuyer ? "tone-brand" : "tone-emerald"}>
          {isBuyer ? "Counterparty (Buyer Agent)" : "MERIDIAN Autonomous Seller"} · Round {msg.round}
        </span>
        <span className={`pill pill-${msg.type === "accept" ? "emerald" : msg.type === "walk_away" ? "red" : isBuyer ? "brand" : "muted"}`}>
          {String(msg.type || "").toUpperCase()}
        </span>
      </div>
      {itemsText && <div className="tx-items">{itemsText}</div>}
      <div className="tx-body">{msg.text}</div>
      {violations.length > 0 && (
        <div className="tone-red mono" style={{ fontSize: "0.72rem", marginTop: "0.35rem" }}>
          VIOLATION DETECTED: {JSON.stringify(violations)}
        </div>
      )}
    </div>
  );
}
