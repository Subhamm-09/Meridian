import React, { useEffect, useState } from "react";
import { api } from "../api";
import { Card, EmptyState, Tag } from "../components/DesignSystem";
import { PageHeader } from "../components/TerminalUI";

export function AgentMonitor({ activeLogs, activeEvents, onSessionUpdate, embedded = false }) {
  const [roundFilter, setRoundFilter] = useState("all");
  const [selectedAgent, setSelectedAgent] = useState(0);

  useEffect(() => {
    if (!activeLogs || activeLogs.length === 0) {
      api
        .simulateNegotiation({
          buyer_key: "manipulator",
          items: [{ sku: "S012", qty: 2 }],
          seed: 3,
          mode: "deterministic",
        })
        .then((res) => {
          onSessionUpdate(res.decision_logs, res.timeline_events);
        })
        .catch(() => {});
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
          title="Decision stack"
          subtitle="Rule-based economics and guardrails separated from strategic reasoning, backed by per-turn audit."
          badge="ZERO-BYPASS"
          badgeTone="ok"
        />
      )}

      {!inspected ? (
        <EmptyState title="No audit logs yet" detail="Run a negotiation or replay a session to inspect turn telemetry." />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, gap: 12, flexWrap: "wrap" }}>
            <div className="mono tone-muted" style={{ fontSize: 13 }}>
              Inspecting Round <span className="tone-bone">{inspected.round}</span> of {logs.length} recorded turns
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="eyebrow">Round Filter</span>
              <select
                className="select mono"
                style={{ width: 185 }}
                aria-label="Filter audit by round"
                value={roundFilter}
                onChange={(e) => setRoundFilter(e.target.value)}
              >
                <option value="all">All Rounds (Latest)</option>
                {logs.map((l) => (
                  <option key={l.round} value={l.round}>
                    Round {l.round}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 16,
              marginBottom: 16,
            }}
          >
            {[
              {
                idx: 0,
                step: "01 · SIGNAL",
                title: "Buyer Intelligence",
                rows: [
                  ["Inbound", inspected.buyer_type],
                  ["Regime", inspected.inferred_persona],
                  ["Bid", inspected.buyer_bid_total ? `₹${inspected.buyer_bid_total.toLocaleString("en-IN")}` : "N/A"],
                  ["Ceiling", inspected.est_reservation ? `${(inspected.est_reservation * 100).toFixed(1)}%` : "N/A"],
                ],
              },
              {
                idx: 1,
                step: "02 · TRIAGE",
                title: "Adversarial Defence",
                rows: [
                  ["Risk", inspected.risk_level.toUpperCase()],
                  ["Flags", inspected.risk_flags?.length ? inspected.risk_flags.join(", ") : "None"],
                ],
              },
              {
                idx: 2,
                step: "03 · MATH",
                title: "Economic Engine",
                rows: [
                  ["List", `₹${inspected.list_total?.toLocaleString("en-IN")}`],
                  ["Floor", `₹${inspected.floor_total?.toLocaleString("en-IN")}`],
                  ["Cost", `₹${(inspected.cost_total || 0).toLocaleString("en-IN")}`],
                ],
              },
              {
                idx: 3,
                step: "04 · STRATEGY",
                title: "Negotiation Strategist",
                rows: [
                  ["Action", inspected.action.toUpperCase()],
                  ["Offer", inspected.seller_total ? `₹${inspected.seller_total.toLocaleString("en-IN")}` : "Exit"],
                ],
              },
              {
                idx: 4,
                step: "05 · LOCK",
                title: "Policy Guardian",
                rows: [
                  ["Verdict", inspected.guardian_approved ? "APPROVED" : "CLAMPED"],
                  ["Fallback", inspected.fallback_applied ? inspected.fallback_reason : "None"],
                  ["Latency", `${inspected.latency_ms} ms`],
                ],
              },
            ].map((node) => (
              <Card
                key={node.idx}
                onClick={() => setSelectedAgent(node.idx)}
                style={{
                  cursor: "pointer",
                  padding: 20,
                  borderColor: selectedAgent === node.idx ? "var(--bone)" : "var(--line)",
                }}
              >
                <div className="eyebrow">{node.step}</div>
                <div style={{ fontSize: 15, fontWeight: 500, marginTop: 4, marginBottom: 12 }}>{node.title}</div>
                <dl className="dl-grid">
                  {node.rows.map(([k, v]) => (
                    <div key={k} className="dl-row">
                      <dt className="dl-term">{k}</dt>
                      <dd
                        className={`dl-val ${
                          v === "APPROVED" || v === "ACCEPT"
                            ? "tone-ok"
                            : v === "HIGH" || v === "CLAMPED"
                            ? "tone-bad"
                            : v === "MEDIUM"
                            ? "tone-warn"
                            : ""
                        }`}
                      >
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ))}
          </div>
        </>
      )}

      <Card>
        <div className="card-head">
          <span className="card-title">Compliance &amp; execution audit trail</span>
          <span className="card-meta">{events.length} Timestamped Backend Events</span>
        </div>
        {events.length === 0 ? (
          <EmptyState title="No events" detail="No backend events recorded for this round filter." />
        ) : (
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Round</th>
                  <th>Stage</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev, i) => (
                  <tr key={i}>
                    <td className="mono">R{ev.round}</td>
                    <td className="mono">{ev.stage}</td>
                    <td>
                      <Tag tone={ev.status === "alert" ? "bad" : ev.status === "warn" ? "warn" : "ok"}>
                        {String(ev.status || "ok").toUpperCase()}
                      </Tag>
                    </td>
                    <td style={{ whiteSpace: "normal" }}>{ev.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
