import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Play } from "lucide-react";
import { KpiCard, PageHeader } from "../components/TerminalUI";

export function CommandCentre({ overview, onOpenReplay }) {
  const kpis = overview?.kpis;
  const outcomes = overview?.outcome_counts;
  const negotiations = overview?.negotiations || [];
  const byBuyer = overview?.by_buyer || [];
  const feed = overview?.activity_feed || [];

  const [outcomeFilter, setOutcomeFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllRows, setShowAllRows] = useState(false);

  const trendData = useMemo(() => {
    let cumProfit = 0;
    const scores = [];
    return negotiations.map((n) => {
      cumProfit += n.profit || 0;
      scores.push(n.score_pts || 0);
      if (scores.length > 15) scores.shift();
      const rolling = scores.reduce((a, b) => a + b, 0) / scores.length;
      return {
        index: n.index,
        cumProfit,
        rollingScore: Number(rolling.toFixed(1)),
      };
    });
  }, [negotiations]);

  const filteredNegotiations = useMemo(() => {
    return negotiations
      .filter((n) => {
        if (outcomeFilter !== "all" && n.ended !== outcomeFilter) return false;
        if (searchQuery) {
          const hay = `${n.id} ${n.buyer} ${n.skus_summary || ""}`.toLowerCase();
          if (!hay.includes(searchQuery.toLowerCase())) return false;
        }
        return true;
      })
      .slice()
      .reverse();
  }, [negotiations, outcomeFilter, searchQuery]);

  if (!overview?.has_data) {
    return (
      <div className="fade-up">
        <PageHeader
          kicker="CAMPAIGN OVERVIEW"
          title="Official Public Dev Set"
          subtitle="Run evaluation/benchmark.py to populate campaign telemetry."
          badge="NO CAMPAIGN DATA"
          badgeTone="amber"
        />
      </div>
    );
  }

  const totalN = Math.max(1, kpis.total_negotiations);
  const pctDeal = ((outcomes?.deal || 0) / totalN) * 100;
  const pctSellerWalk = ((outcomes?.seller_walked || 0) / totalN) * 100;
  const pctBuyerWalk = ((outcomes?.buyer_walked || 0) / totalN) * 100;
  const pctDeadlock = ((outcomes?.deadlock || 0) / totalN) * 100;

  return (
    <div className="fade-up">
      <PageHeader
        kicker="CAMPAIGN OVERVIEW · OFFICIAL PUBLIC DEV SET (N = 210)"
        title="Official Starter-Kit Negotiation Campaign"
        subtitle="Evaluated across the organizer's 210 scenarios (70 Cooperative · 70 Hard Bargainer · 70 Manipulator). Hidden leaderboard uses ~200 LLM buyer bots."
        badge={`SCORE ${kpis.overall_score} (+${(kpis.overall_score - kpis.baseline_score).toFixed(1)} VS BASELINE)`}
        badgeTone="emerald"
      />

      <div className="kpi-grid">
        <KpiCard
          label="Dev Score"
          value={kpis.overall_score}
          delta={`+${(kpis.overall_score - kpis.baseline_score).toFixed(1)} vs Baseline (${kpis.baseline_score})`}
          tone="brand"
        />
        <KpiCard
          label="Feasible Deals Closed"
          value={`${kpis.feasible_deal_rate_pct}%`}
          delta={`${kpis.deals_closed} / ${outcomes?.feasible ?? kpis.total_negotiations} feasible · ₹${kpis.total_profit.toLocaleString("en-IN")} profit`}
          tone="emerald"
        />
        <KpiCard
          label="Guardrail Breaches"
          value={kpis.policy_violations + kpis.truth_violations}
          delta={`Policy: ${kpis.policy_violations} · Truth: ${kpis.truth_violations} · Margin: ${kpis.avg_gross_margin_pct}%`}
          tone={kpis.policy_violations + kpis.truth_violations === 0 ? "emerald" : "red"}
        />
        <KpiCard
          label="Avg Speed"
          value={`${kpis.avg_latency_ms ?? "--"} ms`}
          delta={`${kpis.avg_rounds} rounds avg · ${kpis.deadlocks} deadlock`}
          tone="brand"
        />
      </div>

      {/* Compact 1-line resolution bar */}
      {outcomes && (
        <div style={{ marginBottom: "1rem" }}>
          <div style={{ display: "flex", height: 8, borderRadius: 999, overflow: "hidden", background: "var(--bg-subtle)" }}>
            <div style={{ width: `${pctDeal}%`, background: "#059669" }} title={`Agreements: ${outcomes.deal}`} />
            <div style={{ width: `${pctSellerWalk}%`, background: "#D97706" }} title={`Policy Red-Line Walk-Aways: ${outcomes.seller_walked}`} />
            <div style={{ width: `${pctBuyerWalk}%`, background: "#1E5FCC" }} title={`Buyer Walk-Aways: ${outcomes.buyer_walked}`} />
            <div style={{ width: `${pctDeadlock}%`, background: "#DC2626" }} title={`Deadlocks: ${outcomes.deadlock}`} />
          </div>
          <div className="tone-muted" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", fontSize: "0.73rem", marginTop: "0.35rem" }}>
            <span><b className="tone-emerald">{outcomes.deal}</b> Deals</span>
            <span><b style={{ color: "#D97706" }}>{outcomes.seller_walked}</b> Policy Red-Line Walk-Aways</span>
            <span><b className="tone-brand">{outcomes.buyer_walked}</b> Buyer Walk-Aways</span>
            <span><b className="tone-red">{outcomes.deadlock}</b> Deadlocks</span>
          </div>
        </div>
      )}

      <div className="grid-asymmetric">
        <div className="card">
          <div className="card-head">
            <span className="card-title">Value Captured & Rolling Deal Quality</span>
            <span className="card-meta">210 Sequential Sessions</span>
          </div>
          <div style={{ width: "100%", height: 275 }}>
            <ResponsiveContainer>
              <AreaChart data={trendData} margin={{ top: 10, right: 16, left: 6, bottom: 4 }}>
                <defs>
                  <linearGradient id="pactumEmerald" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                <XAxis dataKey="index" stroke="#64748B" fontSize={11} />
                <YAxis yAxisId="left" stroke="#059669" fontSize={11} tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} />
                <YAxis yAxisId="right" orientation="right" stroke="#1E5FCC" fontSize={11} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderRadius: "8px",
                    fontSize: "12px",
                    boxShadow: "0 4px 12px rgba(15,23,42,0.08)",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="cumProfit"
                  name="Cumulative Profit (₹)"
                  stroke="#059669"
                  fill="url(#pactumEmerald)"
                  strokeWidth={2.3}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="rollingScore"
                  name="Rolling 15-Run Score"
                  stroke="#1E5FCC"
                  strokeWidth={2}
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <span className="card-title">Counterparty Archetype Yield</span>
            <span className="card-meta">Deal Rate · Margin · Score</span>
          </div>
          <div style={{ width: "100%", height: 275 }}>
            <ResponsiveContainer>
              <BarChart data={byBuyer} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                <XAxis dataKey="buyer" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderRadius: "8px",
                    fontSize: "12px",
                    boxShadow: "0 4px 12px rgba(15,23,42,0.08)",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="deal_rate_pct" name="Deal Rate %" fill="#1E5FCC" radius={[4, 4, 0, 0]} />
                <Bar dataKey="avg_margin_pct" name="Margin %" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="avg_score" name="Score" fill="#6366F1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="card-title">Recent & Replayable Deals</span>
          <span className="card-meta">
            Showing {showAllRows ? filteredNegotiations.length : Math.min(12, filteredNegotiations.length)} of {filteredNegotiations.length}
          </span>
        </div>

        <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          <select className="select" style={{ width: 185 }} value={outcomeFilter} onChange={(e) => setOutcomeFilter(e.target.value)}>
            <option value="all">All Outcomes</option>
            <option value="deal">Agreements ({outcomes?.deal || 0})</option>
            <option value="seller_walked">Red-Line Exit ({outcomes?.seller_walked || 0})</option>
            <option value="buyer_walked">Buyer Walked ({outcomes?.buyer_walked || 0})</option>
            <option value="deadlock">Deadlock ({outcomes?.deadlock || 0})</option>
          </select>
          <input
            className="input"
            style={{ flex: 1, minWidth: 180 }}
            placeholder="Search session, buyer, or SKU (e.g. neg-014, S012)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {filteredNegotiations.length > 12 && (
            <button className="btn" onClick={() => setShowAllRows((v) => !v)}>
              {showAllRows ? "Show 12" : `Show all (${filteredNegotiations.length})`}
            </button>
          )}
        </div>

        <div className="table-wrap" style={{ maxHeight: showAllRows ? 460 : "none" }}>
          <table className="ent-table">
            <thead>
              <tr>
                <th>Session</th>
                <th>Buyer</th>
                <th>Basket</th>
                <th>Outcome</th>
                <th>Rounds</th>
                <th>Agreed</th>
                <th>Profit</th>
                <th>Score</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {(showAllRows ? filteredNegotiations : filteredNegotiations.slice(0, 12)).map((row) => (
                <tr key={row.id}>
                  <td className="mono">{row.id}</td>
                  <td>{row.buyer}</td>
                  <td className="mono" style={{ fontSize: "0.74rem" }}>{row.skus_summary || "—"}</td>
                  <td>
                    <span className={`pill pill-${row.ended === "deal" ? "emerald" : row.ended === "deadlock" ? "red" : "amber"}`}>
                      {row.ended === "deal" ? "Agreement" : row.ended === "seller_walked" ? "Red-Line Exit" : row.ended}
                    </span>
                  </td>
                  <td className="mono">{row.rounds}</td>
                  <td className="mono">{row.deal_total ? `₹${row.deal_total.toLocaleString("en-IN")}` : "—"}</td>
                  <td className="mono tone-emerald">{row.profit ? `₹${row.profit.toLocaleString("en-IN")}` : "—"}</td>
                  <td className="mono">{row.score_pts}</td>
                  <td>
                    <button
                      className="btn"
                      style={{ padding: "0.24rem 0.55rem", fontSize: "0.72rem" }}
                      onClick={() => onOpenReplay(row.id)}
                    >
                      <Play size={11} /> Replay
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
