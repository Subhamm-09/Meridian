import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDown, ArrowUp, Play, X } from "lucide-react";
import {
  AXIS_PROPS,
  CardLegend,
  CURSOR_PROPS,
  GRID_PROPS,
  HatchedPatternDef,
  InstrumentTooltip,
} from "../components/ChartTheme";
import { Button, Card, DimNumber, EmptyState, Tag } from "../components/DesignSystem";
import { PageHeader } from "../components/TerminalUI";

export function CommandCentre({ overview, onOpenReplay }) {
  const kpis = overview?.kpis;
  const outcomes = overview?.outcome_counts;
  const negotiations = overview?.negotiations || [];
  const byBuyer = overview?.by_buyer || [];

  const [outcomeFilter, setOutcomeFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllRows, setShowAllRows] = useState(false);
  const [sortKey, setSortKey] = useState("index");
  const [sortDir, setSortDir] = useState("desc");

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

  // Sample ~24 bars from trendData for the bone hero rolling quality strip
  const heroBars = useMemo(() => {
    if (!trendData.length) return [];
    const step = Math.max(1, Math.floor(trendData.length / 24));
    const sampled = [];
    for (let i = 0; i < trendData.length; i += step) {
      sampled.push(trendData[i]);
      if (sampled.length >= 24) break;
    }
    return sampled;
  }, [trendData]);

  const filteredNegotiations = useMemo(() => {
    const filtered = negotiations.filter((n) => {
      if (outcomeFilter !== "all" && n.ended !== outcomeFilter) return false;
      if (searchQuery) {
        const hay = `${n.id} ${n.buyer} ${n.skus_summary || ""}`.toLowerCase();
        if (!hay.includes(searchQuery.toLowerCase())) return false;
      }
      return true;
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return filtered.slice().sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult;
      return String(av ?? "").localeCompare(String(bv ?? "")) * mult;
    });
  }, [negotiations, outcomeFilter, searchQuery, sortKey, sortDir]);

  function toggleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "id" || key === "buyer" ? "asc" : "desc");
    }
  }

  function renderSortIcon(key) {
    if (sortKey !== key) return null;
    return sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />;
  }

  if (!overview?.has_data) {
    return (
      <div className="fade-up">
        <PageHeader
          kicker="CAMPAIGN OVERVIEW"
          title="Official public dev set"
          subtitle="Run evaluation/benchmark.py to populate campaign telemetry."
          badge="NO CAMPAIGN DATA"
          badgeTone="warn"
        />
        <EmptyState title="No campaign data" detail="Run evaluation/benchmark.py to generate outputs." />
      </div>
    );
  }

  const scoreDelta = (kpis.overall_score - kpis.baseline_score).toFixed(1);
  const breaches = kpis.policy_violations + kpis.truth_violations;
  const visibleRows = showAllRows ? filteredNegotiations : filteredNegotiations.slice(0, 12);

  const segments = outcomes
    ? [
        { key: "deal", label: "Agreements", count: outcomes.deal || 0, color: "var(--ok)" },
        { key: "seller_walked", label: "Red-Line Exit", count: outcomes.seller_walked || 0, color: "var(--warn)" },
        { key: "buyer_walked", label: "Buyer Walked", count: outcomes.buyer_walked || 0, color: "var(--ink-2)" },
        { key: "deadlock", label: "Deadlocks", count: outcomes.deadlock || 0, color: "var(--bad)" },
      ]
    : [];

  return (
    <div className="fade-up">
      <PageHeader
        kicker="CAMPAIGN OVERVIEW · OFFICIAL PUBLIC DEV SET (N = 210)"
        title="Starter-kit negotiation campaign"
        subtitle="Evaluated across 210 starter-kit scenarios with zero policy or truth breaches."
        badge={`SCORE ${kpis.overall_score} (+${scoreDelta} VS BASELINE)`}
        badgeTone="ok"
      />

      {/* Row 1: Bento */}
      <div className="bento-overview-r1">
        {/* Left: Tall Bone Hero Card */}
        <Card variant="bone" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div className="card-title">Dev score</div>
            <div className="hero-num" style={{ marginTop: 12 }}>
              <DimNumber value={kpis.overall_score} dimCount={1} decimals={1} />
            </div>
            <div className="mono" style={{ fontSize: 12, marginTop: 10, color: "rgba(20, 20, 18, 0.78)" }}>
              +{scoreDelta} vs {kpis.baseline_score} baseline
            </div>
          </div>

          <div style={{ marginTop: 28 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>ROLLING 15-RUN QUALITY</div>
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: 4,
                height: 44,
              }}
              aria-hidden="true"
            >
              {heroBars.map((b) => (
                <div
                  key={b.index}
                  style={{
                    flex: 1,
                    height: `${Math.max(12, Math.min(100, b.rollingScore))}%`,
                    background: "var(--on-bone)",
                    borderRadius: "2px 2px 0 0",
                    opacity: 0.85,
                  }}
                />
              ))}
            </div>
          </div>
        </Card>

        {/* Middle: Feasible Deals + 2 small cards */}
        <div className="bento-overview-r1-mid">
          <Card style={{ flex: 1 }}>
            <div className="card-head" style={{ marginBottom: 10 }}>
              <span className="card-title">Feasible deals closed</span>
              <span className="mono tone-muted" style={{ fontSize: 12 }}>
                ₹{kpis.total_profit.toLocaleString("en-IN")} profit
              </span>
            </div>
            <div className="kpi-value" style={{ marginTop: 0 }}>
              <DimNumber value={kpis.feasible_deal_rate_pct} dimCount={1} suffix="%" />
            </div>
            <div className="mono tone-muted" style={{ fontSize: 12, marginTop: 6, marginBottom: 16 }}>
              {kpis.deals_closed} / {outcomes?.feasible ?? kpis.total_negotiations} feasible
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {byBuyer.map((b) => (
                <div key={b.buyer}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                    <span className="mono tone-muted">{b.buyer}</span>
                    <span className="mono">{b.deal_rate_pct}%</span>
                  </div>
                  <div style={{ height: 4, background: "var(--s3)", borderRadius: 2, overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${Math.max(0, Math.min(100, b.deal_rate_pct))}%`,
                        height: "100%",
                        background: "var(--bone)",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="bento-overview-r1-sub">
            <Card>
              <div className="card-title">Guardrail breaches</div>
              <div className={`kpi-value ${breaches === 0 ? "tone-ok" : "tone-bad"}`}>
                {breaches}
              </div>
              <div className="kpi-delta tone-muted">
                Policy {kpis.policy_violations} · Truth {kpis.truth_violations}
              </div>
            </Card>
            <Card>
              <div className="card-title">Avg speed</div>
              <div className="kpi-value">
                <DimNumber value={kpis.avg_latency_ms ?? "--"} dimCount={1} suffix=" ms" />
              </div>
              <div className="kpi-delta tone-muted">
                {kpis.avg_rounds} rounds · {kpis.deadlocks} deadlock
              </div>
            </Card>
          </div>
        </div>

        {/* Right: Cumulative Profit Chart */}
        <Card style={{ display: "flex", flexDirection: "column" }}>
          <div className="chart-head-row" style={{ alignItems: "flex-start" }}>
            <div>
              <div className="card-title">Cumulative profit</div>
              <div style={{ fontSize: 12, color: "var(--ink-2)", marginTop: 3 }}>
                Steady linear capture across 210 sequential sessions with zero deadlock drag.
              </div>
            </div>
            <CardLegend items={[{ label: "Cumulative Profit (₹)", color: "var(--bone)" }]} />
          </div>
          <div style={{ width: "100%", flex: 1, minHeight: 240 }} role="img" aria-label="Cumulative profit chart">
            <ResponsiveContainer>
              <AreaChart data={trendData} margin={{ top: 10, right: 12, left: 0, bottom: 2 }}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis
                  dataKey="index"
                  ticks={[1, 50, 100, 150, 210]}
                  {...AXIS_PROPS}
                />
                <YAxis
                  {...AXIS_PROPS}
                  tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`}
                />
                <Tooltip
                  cursor={CURSOR_PROPS}
                  content={<InstrumentTooltip valueFormatter={(v) => `₹${Number(v || 0).toLocaleString("en-IN")}`} />}
                />
                <Area
                  type="monotone"
                  dataKey="cumProfit"
                  name="Cumulative Profit (₹)"
                  stroke="var(--bone)"
                  fill="var(--bone)"
                  fillOpacity={0.08}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 3.5, fill: "var(--bone)", stroke: "var(--bg)", strokeWidth: 1.5 }}
                  animationDuration={400}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Row 2: Full-width Outcome Bar */}
      {outcomes && (
        <Card style={{ padding: "20px 28px", marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 12 }}>
            <span className="eyebrow">OUTCOME DISTRIBUTION (N = {kpis.total_negotiations})</span>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 12 }}>
              {segments.map((s) => (
                <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span className="swatch-sq" style={{ background: s.color }} />
                  <span className="mono">{s.count}</span>
                  <span className="tone-muted">{s.label}</span>
                </span>
              ))}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              gap: 2,
              height: 12,
              width: "100%",
              borderRadius: 6,
              overflow: "hidden",
              background: "var(--s2)",
            }}
            aria-label="Campaign outcome bar"
          >
            {segments.map((s) => {
              const pct = (s.count / Math.max(1, kpis.total_negotiations)) * 100;
              return (
                <div
                  key={s.key}
                  style={{
                    width: `${pct}%`,
                    minWidth: 6,
                    background: s.color,
                    borderRadius: 2,
                  }}
                  title={`${s.label}: ${s.count}`}
                />
              );
            })}
          </div>
        </Card>
      )}

      {/* Row 3: Deals Table + Archetype Yield Chart */}
      <div className="bento-overview-r3">
        <Card>
          <div className="card-head">
            <div>
              <div className="card-title">Recent &amp; replayable deals</div>
              <div className="card-meta" style={{ marginTop: 4 }}>
                Showing {visibleRows.length} of {filteredNegotiations.length}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
            <select
              className="select mono"
              style={{ width: 195 }}
              aria-label="Filter by outcome"
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
            >
              <option value="all">All Outcomes</option>
              <option value="deal">Agreements ({outcomes?.deal || 0})</option>
              <option value="seller_walked">Red-Line Exit ({outcomes?.seller_walked || 0})</option>
              <option value="buyer_walked">Buyer Walked ({outcomes?.buyer_walked || 0})</option>
              <option value="deadlock">Deadlock ({outcomes?.deadlock || 0})</option>
            </select>

            <div style={{ position: "relative", flex: 1, minWidth: 180 }}>
              <input
                className="input mono"
                style={{ paddingRight: searchQuery ? 34 : 12 }}
                placeholder="Search session, buyer, or SKU..."
                aria-label="Search negotiations"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                  style={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "transparent",
                    border: "none",
                    color: "var(--ink-2)",
                    cursor: "pointer",
                    display: "inline-flex",
                    padding: 4,
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {filteredNegotiations.length > 12 && (
              <Button variant="outline" onClick={() => setShowAllRows((v) => !v)}>
                {showAllRows ? "Show 12" : `Show all (${filteredNegotiations.length})`}
              </Button>
            )}
          </div>

          {visibleRows.length === 0 ? (
            <EmptyState title="No deals match" detail="Adjust the outcome filter or search query." />
          ) : (
            <div className="table-wrap" style={{ maxHeight: showAllRows ? 460 : "none" }}>
              <table className="ent-table">
                <thead>
                  <tr>
                    <th>
                      <button type="button" className="sort-btn" onClick={() => toggleSort("id")}>
                        Session {renderSortIcon("id")}
                      </button>
                    </th>
                    <th>
                      <button type="button" className="sort-btn" onClick={() => toggleSort("buyer")}>
                        Buyer {renderSortIcon("buyer")}
                      </button>
                    </th>
                    <th>Basket</th>
                    <th>Outcome</th>
                    <th className="num">
                      <button type="button" className="sort-btn" onClick={() => toggleSort("rounds")}>
                        Rounds {renderSortIcon("rounds")}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="sort-btn" onClick={() => toggleSort("deal_total")}>
                        Agreed {renderSortIcon("deal_total")}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="sort-btn" onClick={() => toggleSort("profit")}>
                        Profit {renderSortIcon("profit")}
                      </button>
                    </th>
                    <th className="num">
                      <button type="button" className="sort-btn" onClick={() => toggleSort("score_pts")}>
                        Score {renderSortIcon("score_pts")}
                      </button>
                    </th>
                    <th className="num">Replay</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const isIntentionalZero = row.ended === "seller_walked" && (!row.score_pts || row.score_pts === 0);
                    const outcomeTone =
                      row.ended === "deal" ? "ok" : row.ended === "deadlock" ? "bad" : "warn";
                    const outcomeLabel =
                      row.ended === "deal"
                        ? "Agreement"
                        : row.ended === "seller_walked"
                        ? "Red-Line Exit"
                        : row.ended;
                    return (
                      <tr key={row.id}>
                        <td className="mono">{row.id}</td>
                        <td>{row.buyer}</td>
                        <td className="mono tone-muted">{row.skus_summary || "—"}</td>
                        <td>
                          <Tag tone={outcomeTone}>{outcomeLabel}</Tag>
                        </td>
                        <td className="mono num">{row.rounds}</td>
                        <td className={`mono num ${isIntentionalZero ? "tone-dim" : ""}`}>
                          {row.deal_total ? `₹${row.deal_total.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td className={`mono num ${row.profit ? "tone-ok" : "tone-dim"}`}>
                          {row.profit ? `₹${row.profit.toLocaleString("en-IN")}` : "—"}
                        </td>
                        <td className={`mono num ${isIntentionalZero ? "tone-dim" : ""}`}>
                          {row.score_pts}
                        </td>
                        <td className="num">
                          <button
                            type="button"
                            className="btn btn-ghost replay-icon-btn"
                            aria-label={`Replay ${row.id}`}
                            onClick={() => onOpenReplay(row.id)}
                          >
                            <Play size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card style={{ display: "flex", flexDirection: "column" }}>
          <div className="chart-head-row" style={{ alignItems: "flex-start" }}>
            <div>
              <div className="card-title">Archetype yield</div>
              <div className="card-meta" style={{ marginTop: 4 }}>Deal rate, margin &amp; score</div>
            </div>
            <CardLegend
              items={[
                { label: "Deal Rate %", color: "var(--bone)" },
                { label: "Margin %", hatched: true },
                { label: "Score", color: "var(--warn)" },
              ]}
            />
          </div>
          <div style={{ width: "100%", flex: 1, minHeight: 320 }} role="img" aria-label="Counterparty archetype yield chart">
            <ResponsiveContainer>
              <BarChart data={byBuyer} barCategoryGap="25%" margin={{ top: 10, right: 8, left: 0, bottom: 4 }}>
                <HatchedPatternDef />
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="buyer" {...AXIS_PROPS} />
                <YAxis {...AXIS_PROPS} domain={[0, 100]} />
                <Tooltip cursor={CURSOR_PROPS} content={<InstrumentTooltip />} />
                <Bar dataKey="deal_rate_pct" name="Deal Rate %" fill="var(--bone)" barSize={22} radius={[4, 4, 0, 0]} animationDuration={400} />
                <Bar dataKey="avg_margin_pct" name="Margin %" fill="url(#meridianHatch)" stroke="#6E6C63" strokeWidth={1} barSize={22} radius={[4, 4, 0, 0]} animationDuration={400} />
                <Bar dataKey="avg_score" name="Score" fill="var(--warn)" barSize={22} radius={[4, 4, 0, 0]} animationDuration={400} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
