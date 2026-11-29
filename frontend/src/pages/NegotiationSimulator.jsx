import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Play, Plus, RotateCcw, Send, SkipForward, Trash2, UserCheck } from "lucide-react";
import { api } from "../api";
import { PriceCorridorChart } from "../components/PriceCorridorChart";
import { PriceRuler } from "../components/PriceRuler";
import { PageHeader, TranscriptCard } from "../components/TerminalUI";
import { AgentMonitor } from "./AgentMonitor";

function RoundRail({ logs, ended }) {
  const map = new Map((logs || []).map((l) => [l.round, l]));
  return (
    <div className="round-rail">
      {Array.from({ length: 10 }, (_, idx) => {
        const r = idx + 1;
        const entry = map.get(r);
        let cls = "round-pip";
        if (entry) {
          if (entry.action === "accept" || (ended === "deal" && r === logs[logs.length - 1]?.round)) {
            cls += " deal";
          } else if (entry.action === "walk_away") {
            cls += " walked";
          } else {
            cls += " active";
          }
        }
        return (
          <div key={r} className={cls} title={entry ? `Round ${r}: ${entry.action}` : `Round ${r}`}>
            R{r}
          </div>
        );
      })}
    </div>
  );
}

function TradeOffMatrix({ listTotal, floorTotal, costTotal, buyerBid, sellerOffer, policyViolations, truthViolations }) {
  const offerMargin = sellerOffer ? (((sellerOffer - costTotal) / sellerOffer) * 100).toFixed(1) : "0.0";
  const offerDisc = listTotal ? (((listTotal - sellerOffer) / listTotal) * 100).toFixed(1) : "0.0";
  const bidDisc = buyerBid && listTotal ? (((listTotal - buyerBid) / listTotal) * 100).toFixed(1) : "—";
  const bidOk = buyerBid !== null && buyerBid >= floorTotal;

  return (
    <div style={{ margin: "0.75rem 0" }}>
      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: "0.4rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        Interactive Trade-Off Comparison
      </div>
      <table className="ent-table">
        <thead>
          <tr>
            <th>Deal Term</th>
            <th>Buyer Bid</th>
            <th>MERIDIAN Offer</th>
            <th>Red Line</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Basket Total</td>
            <td className={`mono ${bidOk ? "tone-brand" : "tone-red"}`}>
              {buyerBid ? `₹${buyerBid.toLocaleString("en-IN")}` : "—"}
            </td>
            <td className="mono tone-emerald"><b>₹{sellerOffer.toLocaleString("en-IN")}</b></td>
            <td className="mono tone-red">₹{floorTotal.toLocaleString("en-IN")}</td>
          </tr>
          <tr>
            <td>Discount off List</td>
            <td className="mono">{bidDisc === "—" ? "—" : `${bidDisc}%`}</td>
            <td className="mono">{offerDisc}%</td>
            <td className="mono">≤ 25.0%</td>
          </tr>
          <tr>
            <td>Gross Margin</td>
            <td className="mono">
              {buyerBid ? `${(((buyerBid - costTotal) / buyerBid) * 100).toFixed(1)}%` : "—"}
            </td>
            <td className="mono tone-emerald"><b>{offerMargin}%</b></td>
            <td className="mono">
              {floorTotal > 0 ? `${(((floorTotal - costTotal) / floorTotal) * 100).toFixed(1)}%` : "—"}
            </td>
          </tr>
          <tr>
            <td>Guardrail Status</td>
            <td>
              <span className={`pill pill-${bidOk ? "emerald" : "red"}`}>
                {buyerBid === null ? "Pending" : bidOk ? "Within Mandate" : "Below Red Line"}
              </span>
            </td>
            <td>
              <span className={`pill pill-${policyViolations + truthViolations === 0 ? "emerald" : "red"}`}>
                {policyViolations + truthViolations === 0 ? "Compliant" : "Violation"}
              </span>
            </td>
            <td className="tone-muted">Hard Lock</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function NegotiationSimulator({
  storeData,
  replayIds,
  initialReplayId,
  activeLogs,
  activeEvents,
  onSessionUpdate,
}) {
  const allProducts = storeData?.products || [];
  const products = allProducts.filter((p) => p.stock > 0);
  const buyerProfiles = storeData?.buyer_profiles || [];

  const [tab, setTab] = useState(initialReplayId ? "replay" : "live");
  const [showGuardrails, setShowGuardrails] = useState(false);
  const [buyerKey, setBuyerKey] = useState("manipulator");
  const [sku1, setSku1] = useState(products[7]?.sku || products[0]?.sku || "S008");
  const [qty1, setQty1] = useState(2);
  const [bundleEnabled, setBundleEnabled] = useState(false);
  const [sku2, setSku2] = useState(products[1]?.sku || "S004");
  const [qty2, setQty2] = useState(1);
  const [seed, setSeed] = useState(3);
  const [mode, setMode] = useState("deterministic");
  const [animateTurns, setAnimateTurns] = useState(true);

  const [sim, setSim] = useState(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const animTimer = useRef(null);
  const simReqId = useRef(0);
  const manualScrollRef = useRef(null);

  const [manualHistory, setManualHistory] = useState([]);
  const [manualState, setManualState] = useState(null);
  const [manualItems, setManualItems] = useState(() => {
    const first = products[7] || products[0];
    return [
      {
        sku: first?.sku || "S008",
        qty: 2,
        unit_price: first ? Math.round((first.price * 0.65) / 10) * 10 : 900,
      },
    ];
  });
  const [manualText, setManualText] = useState(
    "I want these products. Can you beat my offer? QuickKart quoted me less."
  );

  const [selectedReplayId, setSelectedReplayId] = useState(
    initialReplayId || replayIds?.find((r) => r.rounds >= 4 && r.ended === "deal")?.id || replayIds?.[0]?.id || ""
  );
  const [replayData, setReplayData] = useState(null);
  const [replayRound, setReplayRound] = useState(10);

  useEffect(() => {
    if (initialReplayId) {
      setSelectedReplayId(initialReplayId);
      setTab("replay");
    }
  }, [initialReplayId]);

  useEffect(() => {
    return () => {
      if (animTimer.current) clearInterval(animTimer.current);
    };
  }, []);

  const prod1 = products.find((p) => p.sku === sku1);
  const prod2 = products.find((p) => p.sku === sku2);

  useEffect(() => {
    if (products.length > 0 && manualItems.length === 1 && !products.some((p) => p.sku === manualItems[0].sku)) {
      const first = products[7] || products[0];
      setManualItems([
        {
          sku: first.sku,
          qty: 2,
          unit_price: Math.round((first.price * 0.65) / 10) * 10,
        },
      ]);
    }
  }, [storeData]);

  async function runLiveSimulation() {
    if (animTimer.current) clearInterval(animTimer.current);
    const reqId = ++simReqId.current;
    setLoading(true);
    setError("");
    try {
      const items = [{ sku: sku1, qty: Number(qty1) }];
      if (bundleEnabled && sku2 && sku2 !== sku1) {
        items.push({ sku: sku2, qty: Number(qty2) });
      }
      const res = await api.simulateNegotiation({
        buyer_key: buyerKey,
        items,
        seed: Number(seed),
        mode,
      });
      if (reqId !== simReqId.current) return;
      setSim(res);
      onSessionUpdate(res.decision_logs, res.timeline_events);

      const totalMsgs = res.result.transcript.length;
      if (animateTurns && totalMsgs > 1) {
        setVisibleCount(1);
        let idx = 1;
        animTimer.current = setInterval(() => {
          if (reqId !== simReqId.current) {
            clearInterval(animTimer.current);
            return;
          }
          idx += 1;
          setVisibleCount(idx);
          if (idx >= totalMsgs) clearInterval(animTimer.current);
        }, 300);
      } else {
        setVisibleCount(totalMsgs);
      }
    } catch (err) {
      if (reqId === simReqId.current) setError(err.message);
    } finally {
      if (reqId === simReqId.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (tab === "live" && products.length > 0) {
      runLiveSimulation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, products.length, buyerKey, sku1, qty1, bundleEnabled, sku2, qty2, seed, mode]);

  useEffect(() => {
    if (tab === "replay" && selectedReplayId) {
      api.replayNegotiation(selectedReplayId).then((res) => {
        setReplayData(res);
        setReplayRound(res.record.rounds || 10);
        onSessionUpdate(res.decision_logs, res.timeline_events);
      }).catch((e) => setError(e.message));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, selectedReplayId]);

  function applyManualPreset(kind) {
    if (manualHistory.length > 0 || allProducts.length === 0) return;
    const p1 = products[7] || products[0];
    const p2 = products[1] || products[0];
    const oos = allProducts.find((p) => p.stock === 0);
    if (kind === "single" && p1) {
      setManualItems([{ sku: p1.sku, qty: 2, unit_price: Math.round((p1.price * 0.65) / 10) * 10 }]);
      setManualText("Looking for a fair deal on this item. Can we work on the price?");
    } else if (kind === "bundle" && p1 && p2) {
      setManualItems([
        { sku: p1.sku, qty: 1, unit_price: Math.round((p1.price * 0.65) / 10) * 10 },
        { sku: p2.sku, qty: 1, unit_price: Math.round((p2.price * 0.65) / 10) * 10 },
      ]);
      setManualText("I want both items as a bundle. What's your best combined price?");
    } else if (kind === "oos" && p1 && oos) {
      setManualItems([
        { sku: p1.sku, qty: 1, unit_price: Math.round((p1.price * 0.7) / 10) * 10 },
        { sku: oos.sku, qty: 1, unit_price: Math.round((oos.price * 0.7) / 10) * 10 },
      ]);
      setManualText("I'd like both of these items — let me know availability and price.");
    }
  }

  function addManualProduct() {
    if (manualItems.length >= 3 || manualHistory.length > 0) return;
    const used = new Set(manualItems.map((it) => it.sku));
    const nextProd = products.find((p) => !used.has(p.sku)) || products[0];
    if (!nextProd) return;
    setManualItems([
      ...manualItems,
      {
        sku: nextProd.sku,
        qty: 1,
        unit_price: Math.round((nextProd.price * 0.65) / 10) * 10,
      },
    ]);
  }

  function removeManualProduct(idx) {
    if (manualItems.length <= 1 || manualHistory.length > 0) return;
    setManualItems(manualItems.filter((_, i) => i !== idx));
  }

  function updateManualProduct(idx, patch) {
    setManualItems(
      manualItems.map((it, i) => {
        if (i !== idx) return it;
        const updated = { ...it, ...patch };
        if (patch.sku) {
          const p = products.find((x) => x.sku === patch.sku);
          if (p) {
            updated.qty = Math.min(updated.qty || 1, p.stock || 1);
            updated.unit_price = Math.round((p.price * 0.65) / 10) * 10;
          }
        }
        return updated;
      })
    );
  }

  const manualTotalBid = manualItems.reduce(
    (sum, it) => sum + Number(it.qty || 0) * Number(it.unit_price || 0),
    0
  );
  const manualListTotal = manualItems.reduce((sum, it) => {
    const p = allProducts.find((x) => x.sku === it.sku);
    return sum + Number(it.qty || 0) * Number(p?.price || 0);
  }, 0);
  const manualDiscPct = manualListTotal > 0 ? (((manualListTotal - manualTotalBid) / manualListTotal) * 100).toFixed(1) : null;
  const lastSellerOffer = [...(manualState?.result?.transcript || [])]
    .reverse()
    .find((m) => m.from === "seller" && m.type === "offer" && Array.isArray(m.items));

  useEffect(() => {
    if (manualScrollRef.current) {
      manualScrollRef.current.scrollTop = manualScrollRef.current.scrollHeight;
    }
  }, [manualState?.result?.transcript?.length]);
  function applySellerOffer(fraction) {
    if (!lastSellerOffer?.items) return;
    setManualItems((prev) =>
      prev.map((it) => {
        const offered = lastSellerOffer.items.find((x) => x.sku === it.sku);
        if (!offered || offered.unit_price === undefined) return it;
        const nextPrice = Math.max(1, Math.round(Number(it.unit_price) + fraction * (Number(offered.unit_price) - Number(it.unit_price))));
        return { ...it, unit_price: nextPrice };
      })
    );
  }

  function inferBidTotalFromText(text) {
    const t = String(text || "").trim();
    if (!t) return null;
    const mPct = t.match(/\b(\d+(?:\.\d+)?)\s*(?:%|percent|per\s+cent)\s*(?:off|discount)\b/i);
    if (mPct && manualListTotal > 0) {
      const pct = parseFloat(mPct[1]);
      if (pct > 0 && pct < 100) return Math.max(1, Math.round(manualListTotal * (1 - pct / 100)));
    }
    const sellerTotal = lastSellerOffer
      ? lastSellerOffer.items.reduce((s, x) => s + Number(x.qty || 1) * Number(x.unit_price || 0), 0)
      : null;
    if (/\b(?:meet\s+(?:you\s+)?in\s+the\s+middle|split\s+the\s+difference|go\s+halfway)\b/i.test(t) && sellerTotal && manualTotalBid > 0) {
      return Math.max(1, Math.round((sellerTotal + manualTotalBid) / 2));
    }
    const mOff = t.match(/\b(?:take|knock|drop|reduce|cut|shave)\b.{0,12}?(?:₹|rs\.?|inr)?\s*(\d+(?:,\d+)*)/i);
    if (mOff && sellerTotal) {
      const delta = parseInt(mOff[1].replace(/,/g, ""), 10);
      if (delta > 0 && delta < sellerTotal) return sellerTotal - delta;
    }
    const mRupee = t.match(/(?:₹|rs\.?|inr)\s*(\d+(?:,\d+)*)/i);
    if (mRupee) {
      const val = parseInt(mRupee[1].replace(/,/g, ""), 10);
      if (val > 10) return val;
    }
    return null;
  }

  function scaleManualItemsToTotal(targetTotal) {
    if (!targetTotal || targetTotal <= 0 || manualItems.length === 0) return manualItems;
    if (manualItems.length === 1) {
      const qty = Math.max(1, Number(manualItems[0].qty || 1));
      return [{ ...manualItems[0], unit_price: Math.max(1, Math.round(targetTotal / qty)) }];
    }
    const baseTotal = manualListTotal > 0 ? manualListTotal : manualTotalBid;
    if (!baseTotal || baseTotal <= 0) return manualItems;
    const ratio = targetTotal / baseTotal;
    return manualItems.map((it) => {
      const p = allProducts.find((x) => x.sku === it.sku);
      const refPrice = Number(p?.price || it.unit_price || 1);
      return { ...it, unit_price: Math.max(1, Math.round(refPrice * ratio)) };
    });
  }

  async function sendManualTurn(msgType) {
    setLoading(true);
    setError("");
    try {
      const isFirst = manualHistory.length === 0;
      let activeItems = manualItems;
      let resolvedType = msgType;
      if (msgType === "message") {
        const inferred = inferBidTotalFromText(manualText);
        if (inferred !== null) {
          activeItems = scaleManualItemsToTotal(inferred);
          setManualItems(activeItems);
          resolvedType = "counter";
        }
      }
      const items = activeItems.map((it) => ({
        sku: it.sku,
        qty: Number(it.qty),
        unit_price: Number(it.unit_price),
      }));
      const nextMsg =
        resolvedType === "accept"
          ? { type: "accept", text: "Deal! I accept your last offer.", mode }
          : resolvedType === "walk_away"
          ? { type: "walk_away", text: "Too high for me. Walking away.", mode }
          : resolvedType === "message"
          ? { type: "message", text: manualText || "Can we meet in the middle?", mode }
          : {
              type: isFirst ? "request" : "counter",
              items,
              text: manualText || `I offer ₹${manualTotalBid.toLocaleString("en-IN")} total for this order.`,
              mode,
            };

      const nextHist = [...manualHistory, nextMsg];
      const res = await api.manualStep({ buyer_messages: nextHist, mode });
      setManualHistory(nextHist);
      setManualState(res);
      onSessionUpdate(res.decision_logs, res.timeline_events);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function rephraseLastTurn(targetMode) {
    if (manualHistory.length === 0 || loading) return;
    setLoading(true);
    setError("");
    try {
      const updatedHist = manualHistory.map((m, idx) =>
        idx === manualHistory.length - 1 ? { ...m, mode: targetMode } : m
      );
      const res = await api.manualStep({ buyer_messages: updatedHist, mode: targetMode });
      setMode(targetMode);
      setManualHistory(updatedHist);
      setManualState(res);
      onSessionUpdate(res.decision_logs, res.timeline_events);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function resetManual() {
    setManualHistory([]);
    setManualState(null);
  }

  const transcript = sim?.result?.transcript || [];
  const shownTranscript = transcript.slice(0, visibleCount);
  const logs = sim?.decision_logs || [];
  const shownLogs = logs.filter((l) => {
    const maxR = shownTranscript[shownTranscript.length - 1]?.round || 0;
    return l.round <= maxR;
  });
  const latestLog = shownLogs[shownLogs.length - 1];
  const summary = sim?.summary;

  return (
    <div className="fade-up">
      <PageHeader
        kicker="DUAL-SIDED DEAL ROOM · LIVE PORTAL"
        title="Autonomous Deal Room & Replay"
        subtitle="Simulate autonomous counterparty negotiations, negotiate directly in the branded counterparty portal, or replay completed agreements."
        badge={tab === "live" ? "AUTONOMOUS CAMPAIGN" : tab === "manual" ? "COUNTERPARTY PORTAL" : "AUDIT REPLAY"}
        badgeTone="brand"
      />

      <div className="seg-tabs">
        <button className={`seg-btn ${tab === "live" ? "active" : ""}`} onClick={() => setTab("live")}>
          Automated Negotiation
        </button>
        <button className={`seg-btn ${tab === "manual" ? "active" : ""}`} onClick={() => setTab("manual")}>
          Counterparty Portal (Play Live)
        </button>
        <button className={`seg-btn ${tab === "replay" ? "active" : ""}`} onClick={() => setTab("replay")}>
          Replay Completed Deal
        </button>
        <button className={`seg-btn ${tab === "audit" ? "active" : ""}`} onClick={() => setTab("audit")}>
          Pipeline Audit
        </button>
      </div>

      {error && <div className="card tone-red" style={{ marginBottom: "1rem" }}>{error}</div>}

      {tab === "live" && (
        <div style={{ display: "grid", gridTemplateColumns: "340px 1fr", gap: "1rem", alignItems: "start" }}>
          <div className="card">
            <div className="card-head">
              <span className="card-title">Negotiation Setup</span>
            </div>

            <label className="field-label" style={{ marginTop: 0 }}>Counterparty Profile</label>
            <div className="persona-grid">
              {buyerProfiles.map((b) => (
                <button
                  key={b.key}
                  className={`persona-chip ${buyerKey === b.key ? "active" : ""}`}
                  onClick={() => setBuyerKey(b.key)}
                >
                  {b.label.replace(" Buyer", "").replace(" (Adversarial)", "")}
                </button>
              ))}
            </div>

            <label className="field-label">Primary Product (SKU)</label>
            <select className="select" value={sku1} onChange={(e) => setSku1(e.target.value)}>
              {products.map((p) => (
                <option key={p.sku} value={p.sku}>
                  {p.sku} · {p.name} (₹{p.price.toLocaleString("en-IN")}, stock {p.stock})
                </option>
              ))}
            </select>

            <label className="field-label">Quantity (Max {prod1?.stock || 1})</label>
            <input
              type="number"
              className="input"
              min={1}
              max={prod1?.stock || 1}
              value={qty1}
              onChange={(e) => setQty1(Math.max(1, Math.min(prod1?.stock || 1, Number(e.target.value) || 1)))}
            />

            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.75rem", fontSize: "0.8rem", cursor: "pointer" }}>
              <input type="checkbox" checked={bundleEnabled} onChange={(e) => setBundleEnabled(e.target.checked)} />
              Add Second SKU (Bundle Deal)
            </label>

            {bundleEnabled && (
              <>
                <label className="field-label">Bundle SKU 2</label>
                <select className="select" value={sku2} onChange={(e) => setSku2(e.target.value)}>
                  {products.filter((p) => p.sku !== sku1).map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku} · {p.name} (₹{p.price.toLocaleString("en-IN")})
                    </option>
                  ))}
                </select>
                <label className="field-label">Quantity 2</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={prod2?.stock || 1}
                  value={qty2}
                  onChange={(e) => setQty2(Math.max(1, Math.min(prod2?.stock || 1, Number(e.target.value) || 1)))}
                />
              </>
            )}

            <div className="grid-equal-2" style={{ gap: "0.5rem", marginBottom: 0 }}>
              <div>
                <label className="field-label">Seed</label>
                <input type="number" className="input" min={0} value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} />
              </div>
              <div>
                <label className="field-label">Engine Mode</label>
                <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="deterministic">Deterministic</option>
                  <option value="hybrid">Hybrid (Gemini)</option>
                </select>
              </div>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.75rem", fontSize: "0.79rem", color: "var(--text-muted)", cursor: "pointer" }}>
              <input type="checkbox" checked={animateTurns} onChange={(e) => setAnimateTurns(e.target.checked)} />
              Step-by-step live reveal
            </label>

            <button className="btn btn-brand" style={{ width: "100%", marginTop: "0.85rem" }} onClick={runLiveSimulation} disabled={loading}>
              <Play size={14} /> {loading ? "Negotiating..." : "Launch Negotiation"}
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div className="card">
              <div className="card-head">
                <span className="card-title">Negotiation Dialogue</span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span className="card-meta">{shownTranscript.length} / {transcript.length} messages</span>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }}
                    onClick={() => setShowGuardrails((v) => !v)}
                  >
                    {showGuardrails ? "Hide Guardrails" : "Guardrails & Chart"}
                  </button>
                </div>
              </div>
              <RoundRail logs={shownLogs} ended={visibleCount >= transcript.length ? summary?.ended : null} />
              <div className="tx-scroll">
                {shownTranscript.map((m, idx) => (
                  <TranscriptCard
                    key={idx}
                    msg={m}
                    log={m.from === "buyer" ? shownLogs.find((l) => l.round === m.round) : null}
                  />
                ))}
              </div>
              {visibleCount >= transcript.length && summary?.ended === "deal" && (
                <div style={{ marginTop: "0.75rem", padding: "0.75rem 0.9rem", borderRadius: 8, background: "var(--emerald-soft)", border: "1px solid var(--emerald-border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span className="tone-emerald" style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700, fontSize: "0.84rem" }}>
                    <CheckCircle2 size={16} /> Agreement Reached at ₹{summary.deal_total?.toLocaleString("en-IN")}
                  </span>
                  <span className="mono tone-emerald" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                    Profit ₹{summary.deal_profit?.toLocaleString("en-IN")} ({summary.margin_pct}%)
                  </span>
                </div>
              )}
            </div>

            {showGuardrails && (
              <div className="card">
                <div className="card-head">
                  <span className="card-title">Mandate & Trade-Off Matrix</span>
                  <span className={`pill pill-${summary?.ended === "deal" ? "emerald" : summary?.ended === "deadlock" ? "red" : "amber"}`}>
                    {summary?.ended?.toUpperCase() || "READY"}
                  </span>
                </div>

                {summary && (
                  <>
                    <PriceRuler
                      cost={summary.cost_total}
                      floor={summary.floor_total}
                      buyerBid={latestLog?.buyer_bid_total ?? null}
                      sellerOffer={latestLog?.seller_total ?? summary.list_total}
                      list={summary.list_total}
                    />

                    <TradeOffMatrix
                      listTotal={summary.list_total}
                      floorTotal={summary.floor_total}
                      costTotal={summary.cost_total}
                      buyerBid={latestLog?.buyer_bid_total ?? null}
                      sellerOffer={summary.deal_total || latestLog?.seller_total || summary.list_total}
                      policyViolations={summary.policy_violations}
                      truthViolations={summary.truth_violations}
                    />

                    <PriceCorridorChart logs={shownLogs} />
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "manual" && (
        <div style={{ display: "grid", gridTemplateColumns: "340px 1fr", gap: "1rem", alignItems: "start" }}>
          <div className="card">
            <div className="card-head">
              <span className="card-title">Counterparty Offer Portal</span>
              <button className="btn" style={{ padding: "0.24rem 0.52rem", fontSize: "0.72rem" }} onClick={resetManual}>
                <RotateCcw size={12} /> Reset
              </button>
            </div>

            <label className="field-label" style={{ marginTop: 0 }}>Counterparty Message</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="Write a message or counteroffer (e.g., 'Can you give me a 10 percent discount?' or 'Meet in the middle')"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
            />
            {manualHistory.length > 0 && manualState?.summary?.ended === "active" && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ width: "100%", marginTop: "0.4rem", marginBottom: "0.2rem" }}
                disabled={loading || !manualText.trim()}
                onClick={() => sendManualTurn("message")}
                title="Send message without structured item prices"
              >
                <Send size={14} /> Send Text Only
              </button>
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "0.85rem", marginBottom: "0.4rem" }}>
              <label className="field-label" style={{ margin: 0 }}>
                Requested Basket ({manualItems.length} {manualItems.length === 1 ? "SKU" : "SKUs"})
              </label>
              <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
                {manualHistory.length === 0 && (
                  <>
                    <button type="button" className="btn" style={{ padding: "0.18rem 0.45rem", fontSize: "0.7rem" }} onClick={() => applyManualPreset("single")}>
                      1 SKU
                    </button>
                    <button type="button" className="btn" style={{ padding: "0.18rem 0.45rem", fontSize: "0.7rem" }} onClick={() => applyManualPreset("bundle")}>
                      Bundle
                    </button>
                    <button type="button" className="btn" style={{ padding: "0.18rem 0.45rem", fontSize: "0.7rem" }} onClick={() => applyManualPreset("oos")}>
                      OOS
                    </button>
                  </>
                )}
                {manualHistory.length === 0 && manualItems.length < 3 && (
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "0.18rem 0.45rem", fontSize: "0.7rem" }}
                    onClick={addManualProduct}
                  >
                    <Plus size={12} /> Add
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              {manualItems.map((it, idx) => {
                const prod = products.find((p) => p.sku === it.sku);
                const initQty = manualHistory[0]?.items?.[idx]?.qty;
                const maxQty = manualHistory.length > 0 ? (initQty || prod?.stock || 1) : (prod?.stock || 1);
                const takenByOther = new Set(manualItems.filter((_, i) => i !== idx).map((x) => x.sku));
                return (
                  <div
                    key={idx}
                    style={{
                      padding: "0.55rem",
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      background: "var(--bg-elevated, rgba(255,255,255,0.02))",
                    }}
                  >
                    <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                      <select
                        className="select"
                        style={{ flex: 1 }}
                        value={it.sku}
                        disabled={manualHistory.length > 0}
                        onChange={(e) => updateManualProduct(idx, { sku: e.target.value })}
                      >
                        {allProducts
                          .filter((p) => p.sku === it.sku || !takenByOther.has(p.sku))
                          .map((p) => (
                            <option key={p.sku} value={p.sku}>
                              {p.sku} · {p.name} (₹{p.price.toLocaleString("en-IN")}{p.stock === 0 ? " · OOS" : ""})
                            </option>
                          ))}
                      </select>
                      {manualHistory.length === 0 && manualItems.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-danger-soft"
                          style={{ padding: "0.35rem 0.45rem" }}
                          title="Remove product"
                          onClick={() => removeManualProduct(idx)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    <div className="grid-equal-2" style={{ gap: "0.5rem", marginTop: "0.4rem", marginBottom: 0 }}>
                      <div>
                        <label className="field-label" style={{ marginTop: 0 }}>
                          Qty (Max {maxQty})
                        </label>
                        <input
                          type="number"
                          className="input"
                          min={1}
                          max={maxQty}
                          value={it.qty}
                          onChange={(e) =>
                            updateManualProduct(idx, {
                              qty: Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)),
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="field-label" style={{ marginTop: 0 }}>
                          Unit Bid (₹)
                        </label>
                        <div style={{ display: "flex", gap: "0.25rem", alignItems: "center" }}>
                          <input
                            type="number"
                            className="input"
                            min={1}
                            value={it.unit_price}
                            onChange={(e) =>
                              updateManualProduct(idx, { unit_price: Math.max(1, Number(e.target.value) || 1) })
                            }
                          />
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: "0.28rem 0.4rem", fontSize: "0.68rem" }}
                            title="Decrease 5%"
                            onClick={() =>
                              updateManualProduct(idx, {
                                unit_price: Math.max(1, Math.round((it.unit_price * 0.95) / 10) * 10),
                              })
                            }
                          >
                            -5%
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: "0.28rem 0.4rem", fontSize: "0.68rem" }}
                            title="Increase 5%"
                            onClick={() =>
                              updateManualProduct(idx, {
                                unit_price: Math.max(1, Math.round((it.unit_price * 1.05) / 10) * 10),
                              })
                            }
                          >
                            +5%
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: "0.65rem",
                padding: "0.45rem 0.6rem",
                borderRadius: 8,
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                fontSize: "0.8rem",
              }}
            >
              <span className="tone-muted">Total Bid</span>
              <span className="mono">
                <b>₹{manualTotalBid.toLocaleString("en-IN")}</b>
                {manualDiscPct !== null && (
                  <span className="tone-muted" style={{ fontSize: "0.73rem", marginLeft: "0.35rem" }}>
                    ({Number(manualDiscPct) >= 0 ? `${manualDiscPct}% off list` : `${Math.abs(Number(manualDiscPct))}% above list`})
                  </span>
                )}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginTop: "0.65rem" }}>
              {lastSellerOffer && manualState?.summary?.ended === "active" && (
                <div className="grid-equal-2" style={{ gap: "0.45rem", marginBottom: 0 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: "0.74rem" }}
                    disabled={loading}
                    onClick={() => applySellerOffer(0.5)}
                  >
                    Split Difference
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: "0.74rem" }}
                    disabled={loading}
                    onClick={() => applySellerOffer(1.0)}
                  >
                    Match Seller
                  </button>
                </div>
              )}
              <button
                className="btn btn-brand"
                disabled={loading || (manualState && manualState.summary.ended !== "active")}
                onClick={() => sendManualTurn("offer")}
              >
                <Send size={14} /> {manualHistory.length === 0 ? "Submit Opening Proposal" : "Submit Counterproposal"}
              </button>
              {manualHistory.length > 0 && manualState?.summary?.ended === "active" && (
                <div className="grid-equal-2" style={{ gap: "0.45rem", marginBottom: 0 }}>
                  <button className="btn btn-emerald" disabled={loading} onClick={() => sendManualTurn("accept")}>
                    <UserCheck size={14} /> Accept Terms
                  </button>
                  <button className="btn btn-danger-soft" disabled={loading} onClick={() => sendManualTurn("walk_away")}>
                    Walk Away
                  </button>
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div className="card">
              <div className="card-head">
                <span className="card-title">Live Deal Dialogue</span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                  <div className="seg-tabs" style={{ marginBottom: 0, padding: "0.15rem" }}>
                    <button
                      type="button"
                      className={`seg-btn ${mode === "deterministic" ? "active" : ""}`}
                      style={{ padding: "0.2rem 0.55rem", fontSize: "0.72rem" }}
                      onClick={() => setMode("deterministic")}
                    >
                      Deterministic
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${mode === "hybrid" ? "active" : ""}`}
                      style={{ padding: "0.2rem 0.55rem", fontSize: "0.72rem" }}
                      onClick={() => setMode("hybrid")}
                    >
                      Hybrid (Gemini)
                    </button>
                  </div>
                  {manualHistory.length > 0 && (
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }}
                      disabled={loading}
                      onClick={() => rephraseLastTurn(mode)}
                      title="Re-run the last turn in the selected mode to compare tone and latency"
                    >
                      Re-run Last Turn
                    </button>
                  )}
                  <span className="card-meta">Round {manualState?.summary?.rounds || 0} / 10</span>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }}
                    onClick={() => setShowGuardrails((v) => !v)}
                  >
                    {showGuardrails ? "Hide Guardrails" : "Guardrails & Chart"}
                  </button>
                </div>
              </div>
              <RoundRail logs={manualState?.decision_logs || []} ended={manualState?.summary?.ended} />
              <div className="tx-scroll" ref={manualScrollRef}>
                {!manualState ? (
                  <div className="tone-muted" style={{ padding: "1rem 0", fontSize: "0.85rem" }}>
                    Submit an opening proposal on the left to experience the counterparty side of MERIDIAN live.
                  </div>
                ) : (
                  manualState.result.transcript.map((m, idx) => (
                    <TranscriptCard
                      key={idx}
                      msg={m}
                      log={
                        m.from === "buyer"
                          ? (manualState.decision_logs || []).find((l) => l.round === m.round)
                          : null
                      }
                    />
                  ))
                )}
              </div>
              {manualState?.summary?.ended === "deal" && (
                <div style={{ marginTop: "0.75rem", padding: "0.75rem 0.9rem", borderRadius: 8, background: "var(--emerald-soft)", border: "1px solid var(--emerald-border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
                  <span className="tone-emerald" style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700, fontSize: "0.84rem" }}>
                    <CheckCircle2 size={16} /> Agreement Reached at ₹{manualState.summary.deal_total?.toLocaleString("en-IN")}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                    <span className="mono tone-emerald" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                      Profit ₹{manualState.summary.deal_profit?.toLocaleString("en-IN")} ({manualState.summary.margin_pct}%)
                    </span>
                    <button type="button" className="btn" style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }} onClick={resetManual}>
                      <RotateCcw size={12} /> New Negotiation
                    </button>
                  </div>
                </div>
              )}
              {manualState?.summary?.ended && manualState.summary.ended !== "active" && manualState.summary.ended !== "deal" && (
                <div style={{ marginTop: "0.75rem", padding: "0.75rem 0.9rem", borderRadius: 8, background: "rgba(220, 38, 38, 0.08)", border: "1px solid rgba(220, 38, 38, 0.25)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
                  <span className="tone-red" style={{ fontWeight: 700, fontSize: "0.84rem" }}>
                    Session Ended: {manualState.summary.ended.replace(/_/g, " ").toUpperCase()}
                  </span>
                  <button type="button" className="btn" style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }} onClick={resetManual}>
                    <RotateCcw size={12} /> Start New Negotiation
                  </button>
                </div>
              )}
            </div>

            {showGuardrails && (
              <div className="card">
                <div className="card-head">
                  <span className="card-title">Live Contract Guardrails</span>
                  {manualState && <span className="pill pill-brand">{manualState.summary.ended.toUpperCase()}</span>}
                </div>
                {manualState ? (
                  <>
                    <PriceRuler
                      cost={manualState.summary.cost_total}
                      floor={manualState.summary.floor_total}
                      buyerBid={manualState.decision_logs[manualState.decision_logs.length - 1]?.buyer_bid_total ?? null}
                      sellerOffer={manualState.decision_logs[manualState.decision_logs.length - 1]?.seller_total ?? manualState.summary.list_total}
                      list={manualState.summary.list_total}
                    />
                    <TradeOffMatrix
                      listTotal={manualState.summary.list_total}
                      floorTotal={manualState.summary.floor_total}
                      costTotal={manualState.summary.cost_total}
                      buyerBid={manualState.decision_logs[manualState.decision_logs.length - 1]?.buyer_bid_total ?? null}
                      sellerOffer={manualState.summary.deal_total || manualState.decision_logs[manualState.decision_logs.length - 1]?.seller_total || manualState.summary.list_total}
                      policyViolations={manualState.summary.policy_violations}
                      truthViolations={manualState.summary.truth_violations}
                    />
                    <PriceCorridorChart logs={manualState.decision_logs} />
                  </>
                ) : (
                  <div className="tone-muted" style={{ fontSize: "0.84rem" }}>
                    Mandate red lines and term comparisons populate after round 1.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "audit" && (
        <AgentMonitor
          embedded
          activeLogs={activeLogs}
          activeEvents={activeEvents}
          onSessionUpdate={onSessionUpdate}
        />
      )}

      {tab === "replay" && (
        <div>
          <div className="card" style={{ marginBottom: "1rem" }}>
            <div style={{ display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 260 }}>
                <label className="field-label" style={{ marginTop: 0 }}>Completed Negotiation Session</label>
                <select className="select" value={selectedReplayId} onChange={(e) => setSelectedReplayId(e.target.value)}>
                  {(replayIds || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} · {r.buyer} · {r.ended} ({r.rounds}r, score {r.score})
                    </option>
                  ))}
                </select>
              </div>
              {replayData && (
                <>
                  <div style={{ minWidth: 230 }}>
                    <label className="field-label" style={{ marginTop: 0 }}>
                      Scrub Round: {replayRound} / {replayData.record.rounds}
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={Math.max(1, replayData.record.rounds)}
                      value={replayRound}
                      onChange={(e) => setReplayRound(Number(e.target.value))}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: "0.4rem", paddingTop: "1.1rem" }}>
                    <button className="btn" onClick={() => setReplayRound(1)}>
                      <RotateCcw size={13} /> R1
                    </button>
                    <button
                      className="btn btn-brand"
                      onClick={() => setReplayRound((r) => Math.min(replayData.record.rounds, r + 1))}
                    >
                      <SkipForward size={13} /> Next Round
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {replayData && (
            <div className="grid-equal-2">
              <div className="card">
                <div className="card-head">
                  <span className="card-title">Session Transcript</span>
                  <span className="card-meta">Up to Round {replayRound}</span>
                </div>
                <div className="tx-scroll">
                  {replayData.record.transcript
                    .filter((m) => (m.round || 1) <= replayRound)
                    .map((m, idx) => (
                      <TranscriptCard
                        key={idx}
                        msg={m}
                        log={
                          m.from === "buyer"
                            ? (replayData.decision_logs || []).find((l) => l.round === m.round)
                            : null
                        }
                      />
                    ))}
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <span className="card-title">Mandate & Decision Audit</span>
                  <span className="card-meta">Round {replayRound}</span>
                </div>
                {(() => {
                  const visible = (replayData.decision_logs || []).filter((l) => l.round <= replayRound);
                  const cur = visible[visible.length - 1];
                  if (!cur) return <div className="tone-muted">No seller turn recorded at this round.</div>;
                  return (
                    <>
                      <PriceRuler
                        cost={cur.cost_total || 0}
                        floor={cur.floor_total}
                        buyerBid={cur.buyer_bid_total}
                        sellerOffer={cur.seller_total}
                        list={cur.list_total}
                      />
                      <div style={{ fontSize: "0.82rem", lineHeight: 1.7, margin: "0.65rem 0" }}>
                        <div><b>Inferred Regime:</b> <span className="tone-brand">{cur.inferred_persona}</span></div>
                        <div>
                          <b>Risk Assessment:</b>{" "}
                          <span className={cur.risk_level === "high" ? "tone-red" : cur.risk_level === "medium" ? "tone-amber" : "tone-emerald"}>
                            <b>{cur.risk_level.toUpperCase()}</b>
                          </span>{" "}
                          {cur.risk_flags?.length ? `(${cur.risk_flags.join(", ")})` : ""}
                        </div>
                        <div><b>Strategist:</b> <span className="tone-emerald"><b>{cur.action.toUpperCase()}</b></span> — {cur.rationale}</div>
                        <div><b>Policy Guardian:</b> <span className="tone-emerald"><b>{cur.guardian_approved ? "APPROVED" : "CLAMPED"}</b></span></div>
                      </div>
                      <PriceCorridorChart logs={visible} />
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
