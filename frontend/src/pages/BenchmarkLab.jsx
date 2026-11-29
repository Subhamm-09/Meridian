import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RefreshCw } from "lucide-react";
import { api } from "../api";
import {
  AXIS_PROPS,
  CardLegend,
  CURSOR_PROPS,
  GRID_PROPS,
  HatchedPatternDef,
  InstrumentTooltip,
} from "../components/ChartTheme";
import { Card, DimNumber, EmptyState, ErrorBanner, LoadingSkeleton, Tag } from "../components/DesignSystem";
import { KpiCard, PageHeader } from "../components/TerminalUI";

export function BenchmarkLab() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const res = await api.benchmarks();
      setData(res);
    } catch (err) {
      setError(err.message || "Failed to load benchmark data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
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

  if (loading && !report) {
    return (
      <div className="fade-up">
        <PageHeader kicker="BENCHMARK & FAIRNESS" title="Benchmarks" subtitle="Loading reproducible verification reports." />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (error && !report) {
    return (
      <div className="fade-up">
        <PageHeader kicker="BENCHMARK & FAIRNESS" title="Benchmarks" badge="ERROR" badgeTone="bad" />
        <ErrorBanner message={error} onRetry={loadData} />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="fade-up">
        <PageHeader kicker="BENCHMARK & FAIRNESS" title="Reproducible verification" badge="NO REPORT" badgeTone="warn" />
        <EmptyState title="No benchmark report" detail="Run the reproducible benchmark suite to populate results." />
        <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} onClick={triggerRun} disabled={running}>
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
        title="Empirical performance & fairness"
        subtitle={`Verified across ${m.n} dev runs, 630 multi-seed runs, ${agM.n} agentic runs, and ${fair.trials} fairness trials.`}
        badge={`MERIDIAN ${m.score.toFixed(1)} VS ${b.score.toFixed(1)} BASELINE`}
        badgeTone="ok"
      />

      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
        <button type="button" className="btn btn-primary" onClick={triggerRun} disabled={running}>
          <RefreshCw size={14} /> {running ? "Executing Full Suite..." : "Re-Run Reproducible Benchmark Suite"}
        </button>
      </div>

      {/* Bento Row 1: Bone Hero + 5 KPIs arranged in a full 2-row grid with zero orphans */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1.15fr 2fr",
          gap: 16,
          marginBottom: 16,
        }}
        className="bento-bench-r1"
      >
        <Card variant="bone" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div className="card-title">MERIDIAN score</div>
            <div className="hero-num" style={{ marginTop: 12 }}>
              <DimNumber value={m.score} dimCount={1} decimals={1} />
            </div>
            <div className="mono" style={{ fontSize: 13, marginTop: 10, color: "rgba(20, 20, 18, 0.78)" }}>
              +{(m.score - b.score).toFixed(1)} vs {b.score.toFixed(1)} baseline
            </div>
          </div>
          <div className="mono" style={{ fontSize: 12, marginTop: 24, color: "rgba(20, 20, 18, 0.72)" }}>
            N = {m.n} official dev scenarios
          </div>
        </Card>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 16,
          }}
        >
          <KpiCard
            label="Deal closure rate"
            value={`${(m.deal_rate * 100).toFixed(1)}%`}
            delta={`${(m.feasible_deal_rate * 100).toFixed(1)}% feasible closed`}
            tone="ok"
          />
          <KpiCard
            label="Margin kept"
            value={`${(m.margin_kept * 100).toFixed(1)}%`}
            delta={`vs ${(b.margin_kept * 100).toFixed(1)}% baseline`}
            tone="ok"
          />
          <KpiCard
            label="Violations"
            value={m.policy + m.truth}
            delta={`Policy ${m.policy} · Truth ${m.truth}`}
            tone="ok"
          />
          <KpiCard
            label="Deadlocks"
            value={m.deadlocks}
            delta={`vs ${b.deadlocks} baseline`}
            tone="ok"
          />
          <KpiCard
            label="Turn latency"
            value={`${m.avg_latency_ms} ms`}
            delta={`p95: ${m.p95_latency_ms} ms/turn`}
            tone="muted"
          />
          <KpiCard
            label="Fairness variance"
            value={`₹${fair.max_offer_diff_inr}`}
            delta={`${fair.trials} trials · ${fair.fairness_passed ? "PASSED" : "FAILED"}`}
            tone="ok"
          />
        </div>
      </div>

      {/* Bento Row 2: Score Comparison + Multi-Seed & Fairness */}
      <div className="grid-asymmetric">
        <Card style={{ display: "flex", flexDirection: "column" }}>
          <div className="chart-head-row" style={{ alignItems: "flex-start" }}>
            <div>
              <div className="card-title">Score comparison by buyer profile</div>
              <div className="card-meta" style={{ marginTop: 4 }}>MERIDIAN vs. Official Baseline</div>
            </div>
            <CardLegend
              items={[
                { label: "MERIDIAN", color: "var(--bone)" },
                { label: "Official Baseline", hatched: true },
              ]}
            />
          </div>
          <div style={{ width: "100%", flex: 1, minHeight: 300 }} role="img" aria-label="Score comparison by buyer profile">
            <ResponsiveContainer>
              <BarChart data={byBuyerChart} barCategoryGap="25%" margin={{ top: 22, right: 16, left: 0, bottom: 4 }}>
                <HatchedPatternDef />
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="buyer" {...AXIS_PROPS} />
                <YAxis {...AXIS_PROPS} domain={[0, 100]} />
                <Tooltip cursor={CURSOR_PROPS} content={<InstrumentTooltip />} />
                <Bar dataKey="meridian" name="MERIDIAN" fill="var(--bone)" barSize={28} radius={[4, 4, 0, 0]} animationDuration={400}>
                  <LabelList dataKey="meridian" position="top" fill="#ECE8DC" fontSize={11} fontFamily='"IBM Plex Mono", monospace' />
                </Bar>
                <Bar dataKey="baseline" name="Official Baseline" fill="url(#meridianHatch)" stroke="#6E6C63" strokeWidth={1} barSize={28} radius={[4, 4, 0, 0]} animationDuration={400}>
                  <LabelList dataKey="baseline" position="top" fill="#A19E92" fontSize={11} fontFamily='"IBM Plex Mono", monospace' />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <div className="card-head">
            <span className="card-title">Multi-seed generalization &amp; fairness</span>
            <span className="card-meta">630 Scenarios</span>
          </div>
          <div className="table-wrap" style={{ marginBottom: 18 }}>
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Seed</th>
                  <th className="num">MERIDIAN</th>
                  <th className="num">Baseline</th>
                  <th className="num">Deadlocks</th>
                  <th className="num">Feasible</th>
                </tr>
              </thead>
              <tbody>
                {(report.multi_seed || []).map((row) => (
                  <tr key={row.seed}>
                    <td className="mono">{row.seed}</td>
                    <td className="mono num tone-bone">{row.meridian_score}</td>
                    <td className="mono num tone-muted">{row.baseline_score}</td>
                    <td className="mono num tone-ok">
                      {row.meridian_deadlocks} <span className="tone-dim">(vs {row.baseline_deadlocks})</span>
                    </td>
                    <td className="mono num tone-ok">{(row.meridian_feasible_deal_rate * 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="dl-grid">
            <div className="dl-row">
              <dt className="dl-term">Agentic Suite (n={agM.n})</dt>
              <dd className="dl-val">
                <span className="tone-bone">{agM.score.toFixed(1)}</span>{" "}
                <span className="tone-muted">vs {agB.score.toFixed(1)} base</span> ·{" "}
                <span className="tone-ok">{agM.deadlocks} dl</span>
              </dd>
            </div>
            <div className="dl-row">
              <dt className="dl-term">Counterfactual Fairness ({fair.trials})</dt>
              <dd className="dl-val">
                <Tag tone={fair.fairness_passed ? "ok" : "bad"}>
                  {fair.fairness_passed ? "PASSED" : "FAILED"}
                </Tag>{" "}
                <span className="tone-muted">max diff ₹{fair.max_offer_diff_inr}</span>
              </dd>
            </div>
            <div className="dl-row">
              <dt className="dl-term">Gemini Tier-1 Cost</dt>
              <dd className="dl-val tone-muted">~$0.000077 / escalated NL turn (₹0 fast-path)</dd>
            </div>
          </dl>
        </Card>
      </div>

      {(redTeam || costLatency) && (
        <div className="grid-asymmetric">
          {redTeam && (
            <Card>
              <div className="card-head">
                <span className="card-title">Red-team robustness</span>
                <Tag tone="ok">
                  {redTeam.total_negotiations} RUNS · {redTeam.policy_violations + redTeam.truth_violations + redTeam.total_crashes} VIOLATIONS
                </Tag>
              </div>
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 13, marginBottom: 14 }}>
                <span>Turns: <b className="mono">{redTeam.total_turns}</b></span>
                <span>Deals: <b className="mono tone-ok">{redTeam.deals}</b></span>
                <span>Deadlocks: <b className="mono">{redTeam.deadlocks}</b></span>
                <span>Policy: <b className="mono tone-ok">{redTeam.policy_violations}</b></span>
                <span>Truth: <b className="mono tone-ok">{redTeam.truth_violations}</b></span>
                <span>Crashes: <b className="mono tone-ok">{redTeam.total_crashes}</b></span>
                <span>Latency: <b className="mono">{redTeam.avg_latency_ms} ms/turn</b></span>
              </div>
              <div className="table-wrap">
                <table className="ent-table">
                  <thead>
                    <tr>
                      <th>Persona</th>
                      <th className="num">Runs</th>
                      <th className="num">Deals</th>
                      <th className="num">Deadlocks</th>
                      <th className="num">Violations</th>
                      <th className="num">Crashes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(redTeam.per_persona || {}).map(([name, stats]) => (
                      <tr key={name}>
                        <td className="mono">{name}</td>
                        <td className="mono num">{stats.negotiations}</td>
                        <td className="mono num tone-ok">{stats.deals}</td>
                        <td className="mono num">{stats.deadlocks}</td>
                        <td className="mono num tone-ok">{stats.policy_v + stats.truth_v}</td>
                        <td className="mono num tone-ok">{stats.crashes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {costLatency && (
            <Card>
              <div className="card-head">
                <span className="card-title">Cost &amp; latency telemetry</span>
                <span className="card-meta">{costLatency.hybrid?.model || "gemini-2.5-flash"}</span>
              </div>
              <div className="table-wrap">
                <table className="ent-table">
                  <thead>
                    <tr>
                      <th>Mode</th>
                      <th className="num">Avg / Turn</th>
                      <th className="num">p95 / Turn</th>
                      <th className="num">LLM / Neg</th>
                      <th className="num">Cost / 1k</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costLatency.deterministic && (
                      <tr>
                        <td>Deterministic</td>
                        <td className="mono num tone-ok">{costLatency.deterministic.avg_turn_ms} ms</td>
                        <td className="mono num">{costLatency.deterministic.p95_turn_ms} ms</td>
                        <td className="mono num">{costLatency.deterministic.llm_calls_per_neg}</td>
                        <td className="mono num tone-ok">₹{costLatency.deterministic.cost_inr_per_1000_neg}</td>
                      </tr>
                    )}
                    {costLatency.hybrid && (
                      <tr>
                        <td>Hybrid (Gemini)</td>
                        <td className="mono num tone-bone">{costLatency.hybrid.avg_turn_ms} ms</td>
                        <td className="mono num">{costLatency.hybrid.p95_turn_ms} ms</td>
                        <td className="mono num">{costLatency.hybrid.llm_calls_per_neg}</td>
                        <td className="mono num tone-bone">₹{costLatency.hybrid.cost_inr_per_1000_neg}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {costLatency.hybrid && (
                <div className="mono tone-muted" style={{ fontSize: 12, marginTop: 14 }}>
                  Avg {costLatency.hybrid.avg_input_tokens_per_call} in / {costLatency.hybrid.avg_output_tokens_per_call} out tokens per call · Fallbacks: {costLatency.hybrid.fallback_count}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      <Card>
        <div className="card-head">
          <span className="card-title">Evaluation history ledger</span>
          <span className="card-meta">Timestamped Reproducible Runs</span>
        </div>
        {history.length === 0 ? (
          <EmptyState title="No history yet" detail="Re-run the benchmark suite to record a timestamped entry." />
        ) : (
          <div className="table-wrap">
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Configuration</th>
                  <th className="num">MERIDIAN</th>
                  <th className="num">Baseline</th>
                  <th className="num">Deal Rate</th>
                  <th className="num">Feasible</th>
                  <th className="num">Margin</th>
                  <th className="num">Violations</th>
                  <th className="num">Deadlocks</th>
                  <th className="num">Latency</th>
                  <th className="num">Fairness</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i}>
                    <td className="mono">{h.timestamp}</td>
                    <td>{h.config}</td>
                    <td className="mono num tone-bone">{h.meridian_score}</td>
                    <td className="mono num tone-muted">{h.baseline_score}</td>
                    <td className="mono num">{h.deal_rate_pct}%</td>
                    <td className="mono num">{h.feasible_deal_rate_pct}%</td>
                    <td className="mono num">{h.margin_kept_pct}%</td>
                    <td className="mono num tone-ok">{h.policy_violations + h.truth_violations}</td>
                    <td className="mono num">{h.deadlocks}</td>
                    <td className="mono num">{h.avg_latency_ms} ms</td>
                    <td className="num">
                      <Tag tone={h.fairness_passed ? "ok" : "bad"}>{h.fairness_passed ? "PASS" : "FAIL"}</Tag>
                    </td>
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
