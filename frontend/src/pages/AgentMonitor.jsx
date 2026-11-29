import React, { useEffect, useState } from "react";
import { api } from "../api";
import { PageHeader } from "../components/TerminalUI";

export function AgentMonitor({ activeLogs, activeEvents, onSessionUpdate, embedded = false }) {
  const [roundFilter, setRoundFilter] = useState("all");
  const [selectedAgent, setSelectedAgent] = useState(0);

  useEffect(() => {
    if (!activeLogs || activeLogs.length === 0) {
      api.simulateNegotiation({
        buyer_key: "manipulator",
        items: [{ sku: "S012", qty: 2 }],
        seed: 3,
        mode: "deterministic",
      }).then((res) => {
        onSessionUpdate(res.decision_logs, res.timeline_events);
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logs = activeLogs || [];
  const latest = logs[logs.length - 1];
  const inspected =
    roundFilter === "all"
      ? latest
      : logs.find((l) => String(l.round) === String(roundFilter)) || latest;

  const events = (activeEvents || []).filter(
    (ev) => roundFilter === "all" || String(ev.round) === String(roundFilter)
  );

  return (
    <div className="fade-up">
      {!embedded && (
        <PageHeader
          kicker="DECISION STACK & COMPLIANCE AUDIT"
          title="Hybrid AI Decision Stack"
          subtitle="Explicit rule-based economics and policy guardrails separated from strategic reasoning, backed by an immutable per-turn audit trail."
          badge="ZERO-BYPASS ARCHITECTURE"
          badgeTone="brand"
        />
      )}

      {inspected && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.85rem" }}>
            <div className="tone-muted" style={{ fontSize: "0.83rem" }}>
              Inspecting Round <b className="tone-brand">{inspected.round}</b> of {logs.length} recorded turns
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span className="tone-muted" style={{ fontSize: "0.75rem", fontWeight: 600 }}>Round Filter</span>
              <select
                className="select"
                style={{ width: 175 }}
                value={roundFilter}
                onChange={(e) => setRoundFilter(e.target.value)}
              >
                <option value="all">All Rounds (Latest)</option>
                {logs.map((l) => (
                  <option key={l.round} value={l.round}>Round {l.round}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-5-flow">
            <div
              className={`agent-node ${selectedAgent === 0 ? "selected" : ""}`}
              onClick={() => setSelectedAgent(0)}
            >
              <div className="agent-node-step">01 · Context & Signal</div>
              <div className="agent-node-title">Buyer Intelligence</div>
              <div className="agent-node-body">
                <div>Inbound: <b>{inspected.buyer_type}</b></div>
                <div>Regime: <span className="tone-brand"><b>{inspected.inferred_persona}</b></span></div>
                <div className="mono">
                  Bid: {inspected.buyer_bid_total ? `₹${inspected.buyer_bid_total.toLocaleString("en-IN")}` : "N/A"}
                </div>
                <div className="mono">
                  Ceiling: {inspected.est_reservation ? `${(inspected.est_reservation * 100).toFixed(1)}%` : "N/A"}
                </div>
              </div>
            </div>

            <div
              className={`agent-node ${selectedAgent === 1 ? "selected" : ""}`}
              onClick={() => setSelectedAgent(1)}
            >
              <div className="agent-node-step">02 · Threat Triage</div>
              <div className="agent-node-title">Adversarial Defence</div>
              <div className="agent-node-body">
                <div>
                  Risk:{" "}
                  <b className={inspected.risk_level === "high" ? "tone-red" : inspected.risk_level === "medium" ? "tone-amber" : "tone-emerald"}>
                    {inspected.risk_level.toUpperCase()}
                  </b>
                </div>
                <div style={{ marginTop: 4 }}>
                  {inspected.risk_flags?.length ? inspected.risk_flags.join(", ") : "No manipulation flags"}
                </div>
              </div>
            </div>

            <div
              className={`agent-node ${selectedAgent === 2 ? "selected" : ""}`}
              onClick={() => setSelectedAgent(2)}
            >
              <div className="agent-node-step">03 · Math Engine</div>
              <div className="agent-node-title">Economic Engine</div>
              <div className="agent-node-body mono">
                <div>List: ₹{inspected.list_total?.toLocaleString("en-IN")}</div>
                <div className="tone-red">Floor: ₹{inspected.floor_total?.toLocaleString("en-IN")}</div>
                <div className="tone-muted">Cost: ₹{(inspected.cost_total || 0).toLocaleString("en-IN")}</div>
              </div>
            </div>

            <div
              className={`agent-node ${selectedAgent === 3 ? "selected" : ""}`}
              onClick={() => setSelectedAgent(3)}
            >
              <div className="agent-node-step">04 · Game Theory</div>
              <div className="agent-node-title">Negotiation Strategist</div>
              <div className="agent-node-body">
                <div>Action: <b className="tone-emerald">{inspected.action.toUpperCase()}</b></div>
                <div className="mono">
                  Offer: {inspected.seller_total ? `₹${inspected.seller_total.toLocaleString("en-IN")}` : "Exit"}
                </div>
                <div className="tone-muted" style={{ fontSize: "0.72rem", marginTop: 4 }}>
                  {inspected.rationale}
                </div>
              </div>
            </div>

            <div
              className={`agent-node ${selectedAgent === 4 ? "selected" : ""}`}
              onClick={() => setSelectedAgent(4)}
            >
              <div className="agent-node-step">05 · Red-Line Lock</div>
              <div className="agent-node-title">Policy Guardian</div>
              <div className="agent-node-body">
                <div>
                  Verdict:{" "}
                  <b className={inspected.guardian_approved ? "tone-emerald" : "tone-amber"}>
                    {inspected.guardian_approved ? "APPROVED" : "CLAMPED"}
                  </b>
                </div>
                <div>Fallback: {inspected.fallback_applied ? inspected.fallback_reason : "None"}</div>
                <div className="mono tone-brand">{inspected.latency_ms} ms total</div>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="card">
        <div className="card-head">
          <span className="card-title">Compliance & Execution Audit Trail</span>
          <span className="card-meta">{events.length} Timestamped Backend Events</span>
        </div>
        <div style={{ maxHeight: 430, overflowY: "auto" }}>
          {events.map((ev, idx) => (
            <div key={idx} className="tl-row">
              <div className="tl-time">{ev.timestamp}</div>
              <div className="tl-stage">
                <span className={`pill pill-${ev.status === "ok" ? "emerald" : ev.status === "alert" ? "red" : "amber"}`}>
                  R{ev.round}
                </span>
                <span>{ev.stage}</span>
              </div>
              <div className="tl-summary">{ev.summary}</div>
              <div className="tl-ms">{Number(ev.elapsed_ms).toFixed(2)} ms</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
