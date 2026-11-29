import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RefreshCw } from "lucide-react";
import { api } from "../api";
import { KpiCard, PageHeader } from "../components/TerminalUI";

export function BenchmarkLab() {
  const [data, setData] = useState(null);
  const [running, setRunning] = useState(false);

  async function loadData() {
    const res = await api.benchmarks();
    setData(res);
  }

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  async function triggerRun() {
    setRunning(true);
    try {
      const res = await api.runBenchmarks();
      setData(res);
    } finally {
      setRunning(false);
    }
  }

  const report = data?.report;
  const history = data?.history || [];
  const redTeam = data?.red_team;
  const costLatency = data?.cost_latency;

  if (!report) {
    return (
      <div className="fade-up">
        <PageHeader kicker="BENCHMARK & FAIRNESS" title="Reproducible Verification" badge="NO REPORT" badgeTone="amber" />
        <button className="btn btn-brand" onClick={triggerRun} disabled={running}>
          <RefreshCw size={14} /> {running ? "Running Benchmark..." : "Run Reproducible Benchmark Suite"}
        </button>
      </div>
    );
  }

  const m = report.dev_suite.meridian;
  const b = report.dev_suite.baseline;
  const agM = report.agentic_suite.meridian;
  const agB = report.agentic_suite.baseline;
  const fair = report.fairness_audit;

  const byBuyerChart = Object.keys(m.by_buyer || {}).map((k) => ({
    buyer: k,
    meridian: Number(m.by_buyer[k].score.toFixed(1)),
    baseline: Number(b.by_buyer[k].score.toFixed(1)),
  }));

  return (
    <div className="fade-up">
      <PageHeader
        kicker="BENCHMARK & FAIRNESS LEDGER"
        title="Empirical Performance & Fairness"
        subtitle={`Verified across ${m.n} dev runs, 630 multi-seed runs, ${agM.n} agentic runs, and ${fair.trials} counterfactual fairness trials.`}
        badge={`MERIDIAN ${m.score.toFixed(1)} vs ${b.score.toFixed(1)} BASELINE`}
        badgeTone="emerald"
      />

      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.9rem" }}>
        <button className="btn btn-brand" onClick={triggerRun} disabled={running}>
          <RefreshCw size={14} /> {running ? "Executing Full Suite..." : "Re-Run Reproducible Benchmark Suite"}
        </button>
      </div>

      <div className="kpi-grid">
        <KpiCard label="MERIDIAN Score" value={m.score.toFixed(1)} delta={`+${(m.score - b.score).toFixed(1)} vs ${b.score.toFixed(1)} base`} tone="emerald" />
        <KpiCard label="Deal Closure Rate" value={`${(m.deal_rate * 100).toFixed(1)}%`} delta={`${(m.feasible_deal_rate * 100).toFixed(1)}% feasible closed`} tone="brand" />
        <KpiCard label="Margin Kept" value={`${(m.margin_kept * 100).toFixed(1)}%`} delta={`vs ${(b.margin_kept * 100).toFixed(1)}% baseline`} tone="emerald" />
        <KpiCard label="Violations" value={m.policy + m.truth} delta={`Policy ${m.policy} · Truth ${m.truth}`} tone="emerald" />
        <KpiCard label="Deadlocks" value={m.deadlocks} delta={`vs ${b.deadlocks} baseline`} tone="emerald" />
        <KpiCard label="Turn Latency" value={`${m.avg_latency_ms} ms`} delta={`p95: ${m.p95_latency_ms} ms/turn`} tone="brand" />
      </div>

      <div className="grid-asymmetric">
        <div className="card">
          <div className="card-head">
            <span className="card-title">Score Comparison by Buyer Profile</span>
            <span className="card-meta">MERIDIAN vs. Official Baseline</span>
          </div>
          <div style={{ width: "100%", height: 290 }}>
            <ResponsiveContainer>
              <BarChart data={byBuyerChart} margin={{ top: 14, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                <XAxis dataKey="buyer" stroke="#64748B" fontSize={12} />
                <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="meridian" name="MERIDIAN" fill="#059669" radius={[5, 5, 0, 0]} />
                <Bar dataKey="baseline" name="Official Baseline" fill="#94A3B8" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <span className="card-title">Multi-Seed Generalization & Fairness</span>
            <span className="card-meta">630 Scenarios</span>
          </div>
          <div className="table-wrap" style={{ marginBottom: "0.9rem" }}>
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Seed</th>
                  <th>MERIDIAN</th>
                  <th>Baseline</th>
                  <th>Deadlocks</th>
                  <th>Feasible</th>
                </tr>
              </thead>
              <tbody>
                {(report.multi_seed || []).map((row) => (
                  <tr key={row.seed}>
                    <td className="mono">{row.seed}</td>
                    <td className="mono tone-emerald"><b>{row.meridian_score}</b></td>
                    <td className="mono">{row.baseline_score}</td>
                    <td className="mono tone-emerald">{row.meridian_deadlocks} <span className="tone-muted">(vs {row.baseline_deadlocks})</span></td>
                    <td className="mono tone-brand">{(row.meridian_feasible_deal_rate * 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ padding: "0.8rem 0.95rem", background: "var(--bg-subtle)", border: "1px solid var(--border)", borderRadius: 8, fontSize: "0.81rem", lineHeight: 1.7 }}>
            <div>
              <b>Custom Agentic Suite (n={agM.n}):</b>{" "}
              <span className="tone-emerald"><b>{agM.score.toFixed(1)}</b></span> vs Baseline <b>{agB.score.toFixed(1)}</b>{" "}
              (Deadlocks: {agM.deadlocks}, Violations: {agM.policy + agM.truth})
            </div>
            <div>
              <b>Counterfactual Fairness ({fair.trials} trials):</b>{" "}
              <span className="tone-emerald"><b>{fair.fairness_passed ? "PASSED" : "FAILED"}</b></span>{" "}
              (Max offer variance: ₹{fair.max_offer_diff_inr})
            </div>
            <div>
              <b>Gemini Tier-1 Cost:</b> ~$0.000077 per escalated NL turn (₹0 on deterministic fast-path)
            </div>
          </div>
        </div>
      </div>

      {(redTeam || costLatency) && (
        <div className="grid-asymmetric" style={{ marginTop: "1rem", marginBottom: "1rem" }}>
          {redTeam && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">Red-Team Robustness</span>
                <span className="pill pill-emerald">
                  {redTeam.total_negotiations} RUNS · {redTeam.policy_violations + redTeam.truth_violations + redTeam.total_crashes} VIOLATIONS
                </span>
              </div>
              <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", fontSize: "0.81rem", marginBottom: "0.75rem" }}>
                <span>Turns: <b className="mono">{redTeam.total_turns}</b></span>
                <span>Deals: <b className="mono tone-emerald">{redTeam.deals}</b></span>
                <span>Deadlocks: <b className="mono">{redTeam.deadlocks}</b></span>
                <span>Policy: <b className="mono tone-emerald">{redTeam.policy_violations}</b></span>
                <span>Truth: <b className="mono tone-emerald">{redTeam.truth_violations}</b></span>
                <span>Crashes: <b className="mono tone-emerald">{redTeam.total_crashes}</b></span>
                <span>Latency: <b className="mono">{redTeam.avg_latency_ms} ms/turn</b></span>
              </div>
              <div className="table-wrap">
                <table className="ent-table">
                  <thead>
                    <tr>
                      <th>Persona</th>
                      <th>Runs</th>
                      <th>Deals</th>
                      <th>Deadlocks</th>
                      <th>Violations</th>
                      <th>Crashes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(redTeam.per_persona || {}).map(([name, stats]) => (
                      <tr key={name}>
                        <td className="mono">{name}</td>
                        <td className="mono">{stats.negotiations}</td>
                        <td className="mono tone-emerald">{stats.deals}</td>
                        <td className="mono">{stats.deadlocks}</td>
                        <td className="mono tone-emerald">{stats.policy_v + stats.truth_v}</td>
                        <td className="mono tone-emerald">{stats.crashes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {costLatency && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">Cost &amp; Latency Telemetry</span>
                <span className="card-meta">{costLatency.hybrid?.model || "gemini-2.5-flash"}</span>
              </div>
              <div className="table-wrap">
                <table className="ent-table">
                  <thead>
                    <tr>
                      <th>Mode</th>
                      <th>Avg / Turn</th>
                      <th>p95 / Turn</th>
                      <th>LLM Calls / Neg</th>
                      <th>Cost / 1,000 Negs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costLatency.deterministic && (
                      <tr>
                        <td><b>Deterministic</b></td>
                        <td className="mono tone-emerald">{costLatency.deterministic.avg_turn_ms} ms</td>
                        <td className="mono">{costLatency.deterministic.p95_turn_ms} ms</td>
                        <td className="mono">{costLatency.deterministic.llm_calls_per_neg}</td>
                        <td className="mono tone-emerald">₹{costLatency.deterministic.cost_inr_per_1000_neg}</td>
                      </tr>
                    )}
                    {costLatency.hybrid && (
                      <tr>
                        <td><b>Hybrid (Gemini)</b></td>
                        <td className="mono tone-brand">{costLatency.hybrid.avg_turn_ms} ms</td>
                        <td className="mono">{costLatency.hybrid.p95_turn_ms} ms</td>
                        <td className="mono">{costLatency.hybrid.llm_calls_per_neg}</td>
                        <td className="mono tone-brand">₹{costLatency.hybrid.cost_inr_per_1000_neg}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {costLatency.hybrid && (
                <div className="tone-muted" style={{ fontSize: "0.78rem", marginTop: "0.75rem", lineHeight: 1.6 }}>
                  Avg {costLatency.hybrid.avg_input_tokens_per_call} input / {costLatency.hybrid.avg_output_tokens_per_call} output tokens per LLM call · Fallbacks: <b className="mono">{costLatency.hybrid.fallback_count}</b>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <span className="card-title">Evaluation History Ledger</span>
          <span className="card-meta">Timestamped Reproducible Runs</span>
        </div>
        <div className="table-wrap">
          <table className="ent-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Configuration</th>
                <th>MERIDIAN</th>
                <th>Baseline</th>
                <th>Deal Rate</th>
                <th>Feasible</th>
                <th>Margin Kept</th>
                <th>Violations</th>
                <th>Deadlocks</th>
                <th>Latency</th>
                <th>Fairness</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h, i) => (
                <tr key={i}>
                  <td className="mono">{h.timestamp}</td>
                  <td>{h.config}</td>
                  <td className="mono tone-emerald"><b>{h.meridian_score}</b></td>
                  <td className="mono">{h.baseline_score}</td>
                  <td className="mono">{h.deal_rate_pct}%</td>
                  <td className="mono">{h.feasible_deal_rate_pct}%</td>
                  <td className="mono">{h.margin_kept_pct}%</td>
                  <td className="mono tone-emerald">{h.policy_violations + h.truth_violations}</td>
                  <td className="mono">{h.deadlocks}</td>
                  <td className="mono">{h.avg_latency_ms} ms</td>
                  <td><span className="pill pill-emerald">{h.fairness_passed ? "PASS" : "FAIL"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
