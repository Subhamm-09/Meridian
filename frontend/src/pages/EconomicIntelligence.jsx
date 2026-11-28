import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { PriceRuler } from "../components/PriceRuler";
import { KpiCard, PageHeader } from "../components/TerminalUI";

export function EconomicIntelligence({ storeData }) {
  const products = storeData?.products || [];
  const policy = storeData?.policy;
  const inStock = useMemo(() => products.filter((p) => p.stock > 0), [products]);

  const [selectedSkus, setSelectedSkus] = useState([]);
  const [quantities, setQuantities] = useState({});
  const [proposedTotal, setProposedTotal] = useState(null);
  const [analysis, setAnalysis] = useState(null);

  const [catFilter, setCatFilter] = useState("All");
  const [stockOnly, setStockOnly] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (inStock.length >= 2 && selectedSkus.length === 0) {
      const defaults = [inStock[0].sku, inStock[1].sku];
      setSelectedSkus(defaults);
      setQuantities({ [defaults[0]]: 1, [defaults[1]]: 1 });
    }
  }, [inStock, selectedSkus.length]);

  useEffect(() => {
    if (selectedSkus.length === 0) return;
    const items = selectedSkus.map((sku) => ({ sku, qty: quantities[sku] || 1 }));
    api.analyzeEconomics({ items, proposed_total: proposedTotal }).then((res) => {
      setAnalysis(res);
      if (proposedTotal === null) {
        setProposedTotal(res.compliant_offer_total);
      }
    }).catch(() => {});
  }, [selectedSkus, quantities, proposedTotal]);

  function toggleSku(sku) {
    setProposedTotal(null);
    if (selectedSkus.includes(sku)) {
      if (selectedSkus.length > 1) {
        setSelectedSkus(selectedSkus.filter((s) => s !== sku));
      }
    } else if (selectedSkus.length < 3) {
      setSelectedSkus([...selectedSkus, sku]);
      setQuantities((q) => ({ ...q, [sku]: q[sku] || 1 }));
    }
  }

  const categories = useMemo(() => ["All", ...new Set(products.map((p) => p.category))], [products]);
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (catFilter !== "All" && p.category !== catFilter) return false;
      if (stockOnly && p.stock <= 0) return false;
      if (search && !`${p.sku} ${p.name} ${p.brand}`.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [products, catFilter, stockOnly, search]);

  const corridorBars = analysis
    ? [
        { name: "Cost Basis", value: analysis.cost_total, fill: "#94A3B8" },
        { name: "Mandate Red Line", value: analysis.floor_total, fill: "#DC2626" },
        { name: "Authorized Offer", value: analysis.compliant_offer_total, fill: "#059669" },
        { name: "List Ceiling", value: analysis.list_total, fill: "#1E5FCC" },
      ]
    : [];

  return (
    <div className="fade-up">
      <PageHeader
        kicker="MANDATE & CONTRACT SPACE DESIGNER"
        title="Commercial Mandate & Bundle Economics"
        subtitle="Configure contract baskets, inspect non-negotiable category margin red lines, and simulate Pareto-compliant multi-SKU allocations."
        badge="DETERMINISTIC VALUE ENGINE"
        badgeTone="brand"
      />

      {policy && (
        <div className="card" style={{ marginBottom: "1rem", display: "flex", gap: "1.25rem", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: "0.82rem" }}>
            <b className="tone-brand">Active Store Mandate (`policy.json`):</b>{" "}
            Max Discount <span className="pill pill-red">≤ {Math.round(policy.max_discount * 100)}%</span>{" "}
            · Max Rounds <span className="pill pill-brand">{policy.max_rounds}</span>{" "}
            · Zero Hidden Fees <span className="pill pill-emerald">Enforced</span>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            {Object.entries(policy.min_margin || {}).map(([cat, m]) => (
              <span key={cat} className="pill pill-muted mono">
                {cat}: ≥{Math.round(m * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="grid-asymmetric">
        <div className="card">
          <div className="card-head">
            <span className="card-title">Contract Space & Allocation Designer</span>
            <span className="card-meta">1–3 SKU Bundle Solver</span>
          </div>

          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginBottom: "0.65rem" }}>
            {selectedSkus.map((sku) => {
              const p = products.find((x) => x.sku === sku);
              return (
                <div key={sku} className="pill pill-brand" style={{ padding: "0.3rem 0.65rem" }}>
                  <span>{sku} · {p?.name}</span>
                  <input
                    type="number"
                    min={1}
                    max={p?.stock || 1}
                    value={quantities[sku] || 1}
                    onChange={(e) => {
                      setProposedTotal(null);
                      setQuantities({
                        ...quantities,
                        [sku]: Math.max(1, Math.min(p?.stock || 1, Number(e.target.value) || 1)),
                      });
                    }}
                    style={{
                      width: 44,
                      marginLeft: 6,
                      background: "#FFFFFF",
                      color: "#0F172A",
                      border: "1px solid #1E5FCC",
                      borderRadius: 4,
                      textAlign: "center",
                    }}
                  />
                  {selectedSkus.length > 1 && (
                    <button
                      onClick={() => toggleSku(sku)}
                      style={{ marginLeft: 4, background: "none", border: "none", color: "#DC2626", cursor: "pointer", fontWeight: 700 }}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <label className="field-label">Add or Remove SKU in Contract Space (Max 3)</label>
          <select
            className="select"
            value=""
            onChange={(e) => {
              if (e.target.value) toggleSku(e.target.value);
            }}
          >
            <option value="">+ Select in-stock SKU to toggle...</option>
            {inStock.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.sku} · {p.name} (List ₹{p.price.toLocaleString("en-IN")}, Red Line ₹{p.floor_price.toLocaleString("en-IN")}, Stock {p.stock})
              </option>
            ))}
          </select>

          {analysis && (
            <>
              <label className="field-label">
                Test Target Basket Value:{" "}
                <b className="tone-brand mono">₹{(proposedTotal ?? analysis.compliant_offer_total).toLocaleString("en-IN")}</b>
              </label>
              <input
                type="range"
                min={Math.max(100, Math.round(analysis.cost_total * 0.85))}
                max={Math.round(analysis.list_total * 1.05)}
                step={10}
                value={proposedTotal ?? analysis.compliant_offer_total}
                onChange={(e) => setProposedTotal(Number(e.target.value))}
                style={{ width: "100%", marginBottom: "0.75rem" }}
              />

              <PriceRuler
                cost={analysis.cost_total}
                floor={analysis.floor_total}
                buyerBid={proposedTotal}
                sellerOffer={analysis.compliant_offer_total}
                list={analysis.list_total}
              />

              <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", marginTop: "0.75rem" }}>
                <KpiCard label="List Ceiling" value={`₹${analysis.list_total.toLocaleString("en-IN")}`} delta={`Discount: ${analysis.discount_pct}%`} tone="brand" />
                <KpiCard label="Mandate Red Line" value={`₹${analysis.floor_total.toLocaleString("en-IN")}`} delta={`Cost: ₹${analysis.cost_total.toLocaleString("en-IN")}`} tone="red" />
                <KpiCard label="Authorized Offer" value={`₹${analysis.compliant_offer_total.toLocaleString("en-IN")}`} delta={`Profit ₹${analysis.profit.toLocaleString("en-IN")} (${analysis.gross_margin_pct}%)`} tone="emerald" />
              </div>

              <div
                className={`pill pill-${analysis.clamped_by_guardian ? "red" : "emerald"}`}
                style={{ display: "block", padding: "0.58rem 0.78rem", borderRadius: 8, marginBottom: "0.85rem", whiteSpace: "normal" }}
              >
                {analysis.clamped_by_guardian
                  ? `GUARDRAIL BLOCKED: Tested total ₹${analysis.proposed_total.toLocaleString("en-IN")} violates mandate bounds [₹${analysis.floor_total.toLocaleString("en-IN")} .. ₹${analysis.list_total.toLocaleString("en-IN")}]. Policy Guardian enforced ₹${analysis.compliant_offer_total.toLocaleString("en-IN")}.`
                  : `MANDATE COMPLIANT: Bundle allocated at ₹${analysis.compliant_offer_total.toLocaleString("en-IN")} yielding ${analysis.gross_margin_pct}% gross margin.`}
              </div>

              <div className="table-wrap">
                <table className="ent-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Product</th>
                      <th>Qty</th>
                      <th>Unit Offer</th>
                      <th>Red Line</th>
                      <th>List</th>
                      <th>Margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.line_breakdown.map((l) => (
                      <tr key={l.sku}>
                        <td className="mono">{l.sku}</td>
                        <td>{l.name}</td>
                        <td className="mono">{l.qty}</td>
                        <td className="mono tone-emerald"><b>₹{l.unit_offer.toLocaleString("en-IN")}</b></td>
                        <td className="mono tone-red">₹{l.floor_price.toLocaleString("en-IN")}</td>
                        <td className="mono">₹{l.list_price.toLocaleString("en-IN")}</td>
                        <td className="mono">{l.unit_margin_pct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <span className="card-title">Value Function & Price Boundaries</span>
            <span className="card-meta">Cost → Red Line → Offer → List</span>
          </div>
          <div style={{ width: "100%", height: 390 }}>
            <ResponsiveContainer>
              <BarChart data={corridorBars} margin={{ top: 20, right: 20, left: 10, bottom: 10 }}>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                <XAxis dataKey="name" stroke="#64748B" fontSize={12} />
                <YAxis stroke="#64748B" fontSize={11} tickFormatter={(v) => `₹${v.toLocaleString("en-IN")}`} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                  formatter={(val) => [`₹${Number(val).toLocaleString("en-IN")}`, "Amount"]}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                  {corridorBars.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="card-title">Store Catalogue & Category Mandate Floors</span>
          <span className="card-meta">{filteredProducts.length} / {products.length} SKUs</span>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
          <select className="select" style={{ width: 180 }} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input
            className="input"
            style={{ width: 290 }}
            placeholder="Search SKU, product name, or brand..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem", cursor: "pointer" }}>
            <input type="checkbox" checked={stockOnly} onChange={(e) => setStockOnly(e.target.checked)} />
            In Stock Only
          </label>
        </div>
        <div className="table-wrap" style={{ maxHeight: 380 }}>
          <table className="ent-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Category</th>
                <th>Brand</th>
                <th>Stock</th>
                <th>Cost</th>
                <th>List Price</th>
                <th>Mandate Floor</th>
                <th>Min Margin</th>
                <th>List Margin</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => (
                <tr key={p.sku}>
                  <td className="mono">{p.sku}</td>
                  <td>{p.name}</td>
                  <td>{p.category}</td>
                  <td>{p.brand}</td>
                  <td className={`mono ${p.stock === 0 ? "tone-red" : "tone-emerald"}`}>{p.stock}</td>
                  <td className="mono">₹{p.cost.toLocaleString("en-IN")}</td>
                  <td className="mono">₹{p.price.toLocaleString("en-IN")}</td>
                  <td className="mono tone-red"><b>₹{p.floor_price.toLocaleString("en-IN")}</b></td>
                  <td className="mono">{p.min_margin_pct}%</td>
                  <td className="mono tone-brand">{p.list_margin_pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
