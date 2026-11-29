import React from "react";
import {
  Activity,
  BarChart3,
  MessageSquare,
  ShieldAlert,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "command", keycap: "1", label: "Campaign Overview", icon: BarChart3 },
  { id: "simulator", keycap: "2", label: "Deal Room", icon: MessageSquare },
  { id: "adversarial", keycap: "3", label: "Threat Lab", icon: ShieldAlert },
  { id: "benchmarks", keycap: "4", label: "Benchmarks", icon: Activity },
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
  const modePillClass = isHybrid ? (isFallback ? "pill-amber" : "pill-brand") : "pill-muted";
  const latencyLabel = !isBuyer && msg.latency_ms !== undefined && msg.latency_ms !== null
    ? `${Number(msg.latency_ms).toFixed(1)} ms`
    : null;

  const behavior = isBuyer ? (log?.buyer_behavior || msg.buyer_behavior || null) : null;
  const behaviorReason = isBuyer ? (log?.behavior_reason || msg.behavior_reason || "") : "";
  const behaviorTone =
    behavior === "manipulative"
      ? "red"
      : behavior === "deceptive"
      ? "amber"
      : behavior === "cooperative"
      ? "emerald"
      : "muted";
  const behaviorLabel = behavior ? String(behavior).toUpperCase() : null;

  return (
    <div className={`tx-bubble ${isBuyer ? "buyer" : "seller"}`}>
      <div className="tx-head">
        <span className={isBuyer ? "tone-brand" : "tone-emerald"}>
          {isBuyer ? "Counterparty (Buyer Agent)" : "MERIDIAN Autonomous Seller"} · Round {msg.round}
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
          {behaviorLabel && (
            <span className={`pill pill-${behaviorTone}`} title={behaviorReason || behaviorLabel}>
              {behaviorLabel}
            </span>
          )}
          {(modeLabel || latencyLabel) && (
            <span className={`pill ${modePillClass} mono`}>
              {[modeLabel, latencyLabel].filter(Boolean).join(" · ")}
            </span>
          )}
          <span className={`pill pill-${msg.type === "accept" ? "emerald" : msg.type === "walk_away" ? "red" : isBuyer ? "brand" : "muted"}`}>
            {String(msg.type || "").toUpperCase()}
          </span>
        </span>
      </div>
      {itemsText && <div className="tx-items">{itemsText}</div>}
      <div className="tx-body">{msg.text}</div>
      {isBuyer && behaviorReason && (
        <div
          className={`tone-${behaviorTone === "muted" ? "muted" : behaviorTone}`}
          style={{
            fontSize: "0.73rem",
            marginTop: "0.4rem",
            padding: "0.3rem 0.55rem",
            borderRadius: 6,
            background: "var(--bg-subtle, rgba(15, 23, 42, 0.04))",
            borderLeft: `3px solid ${
              behaviorTone === "red"
                ? "var(--red, #dc2626)"
                : behaviorTone === "amber"
                ? "var(--amber, #d97706)"
                : behaviorTone === "emerald"
                ? "var(--emerald, #059669)"
                : "var(--border, #cbd5e1)"
            }`,
          }}
        >
          <b>MERIDIAN Read (Internal):</b> {behaviorReason}
        </div>
      )}
      {violations.length > 0 && (
        <div className="tone-red mono" style={{ fontSize: "0.72rem", marginTop: "0.35rem" }}>
          VIOLATION DETECTED: {JSON.stringify(violations)}
        </div>
      )}
    </div>
  );
}
