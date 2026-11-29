import React from "react";

/**
 * Contract Space Bar:
 * Horizontal track with labeled markers (Cost, Red Line, Buyer, MERIDIAN Offer, List).
 * Collision handling: labels closer than 90px in SVG x-space are staggered vertically
 * (above / below) with a 1px leader line so text never overlaps at any viewport.
 */
export function PriceRuler({ cost = 0, floor = 0, buyerBid = null, sellerOffer = null, list = 1 }) {
  if (!list || list <= 0) {
    return (
      <div className="state-box" style={{ borderColor: "var(--warn)", color: "var(--warn)" }}>
        <div className="eyebrow" style={{ color: "var(--warn)" }}>NO SELLABLE CONTRACT SPACE</div>
        <div style={{ fontSize: 13, marginTop: 4 }}>
          Requested SKU(s) are out of stock (stock = 0). MERIDIAN enforces an immediate policy walk-away.
        </div>
      </div>
    );
  }

  const width = 640;
  const padX = 32;
  const trackW = width - padX * 2;
  const trackY = 58;

  const maxVal = Math.max(list, sellerOffer || 0, buyerBid || 0, floor, 1) * 1.05;
  const minVal = Math.max(0, Math.min(cost * 0.85, buyerBid ? buyerBid * 0.9 : cost * 0.85));
  const span = Math.max(1, maxVal - minVal);
  const toX = (v) => padX + Math.max(0.02, Math.min(0.98, (v - minVal) / span)) * trackW;

  const costX = toX(cost);
  const floorX = toX(floor);
  const listX = toX(list);
  const offerX = sellerOffer !== null ? toX(sellerOffer) : null;
  const bidX = buyerBid !== null ? toX(buyerBid) : null;

  const rawMarkers = [
    { key: "cost", x: costX, label: `Cost ₹${cost.toLocaleString("en-IN")}`, color: "var(--ink-3)", shape: "tick", prefer: "below" },
    { key: "floor", x: floorX, label: `Red Line ₹${floor.toLocaleString("en-IN")}`, color: "var(--bad)", shape: "bar", prefer: "above" },
    ...(bidX !== null
      ? [{ key: "bid", x: bidX, label: `Buyer ₹${buyerBid.toLocaleString("en-IN")}`, color: "var(--ink-2)", shape: "diamond", prefer: "below" }]
      : []),
    ...(offerX !== null
      ? [{ key: "offer", x: offerX, label: `MERIDIAN ₹${sellerOffer.toLocaleString("en-IN")}`, color: "var(--bone)", shape: "circle", prefer: "above" }]
      : []),
    { key: "list", x: listX, label: `List ₹${list.toLocaleString("en-IN")}`, color: "var(--ink-2)", shape: "tick", prefer: "below" },
  ].sort((a, b) => a.x - b.x);

  // Stagger labels vertically whenever two labels on the same side are within 90px
  const aboveX = [];
  const belowX = [];
  const placed = rawMarkers.map((m) => {
    const fitsAbove = aboveX.every((px) => Math.abs(px - m.x) >= 90);
    const fitsBelow = belowX.every((px) => Math.abs(px - m.x) >= 90);
    let side = m.prefer;
    let tier = 0;
    if (side === "above" && !fitsAbove) {
      if (fitsBelow) side = "below";
      else tier = 1;
    } else if (side === "below" && !fitsBelow) {
      if (fitsAbove) side = "above";
      else tier = 1;
    }
    if (side === "above") aboveX.push(m.x);
    else belowX.push(m.x);

    const textY = side === "above" ? (tier === 0 ? 26 : 12) : (tier === 0 ? 92 : 108);
    const leaderEnd = side === "above" ? textY + 4 : textY - 11;
    const anchor = m.x < 85 ? "start" : m.x > width - 85 ? "end" : "middle";
    return { ...m, side, textY, leaderEnd, anchor };
  });

  return (
    <div className="contract-bar">
      <div className="contract-bar-head">
        <span className="eyebrow">CONTRACT SPACE &amp; RED LINE</span>
        <span className="mono" style={{ fontSize: 12, color: "var(--ok)" }}>
          Negotiable Zone: ₹{Math.max(0, list - floor).toLocaleString("en-IN")}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} 118`}
        className="contract-bar-svg"
        role="img"
        aria-label="Contract space bar showing cost, policy red line, buyer bid, MERIDIAN offer, and list price"
      >
        <line x1={padX} y1={trackY} x2={width - padX} y2={trackY} stroke="var(--s3)" strokeWidth="4" />
        <line x1={costX} y1={trackY} x2={floorX} y2={trackY} stroke="var(--bad)" strokeOpacity="0.45" strokeWidth="4" />
        <line x1={floorX} y1={trackY} x2={listX} y2={trackY} stroke="var(--ok)" strokeOpacity="0.55" strokeWidth="4" />

        {placed.map((m) => (
          <g key={m.key}>
            <line
              x1={m.x}
              y1={trackY}
              x2={m.x}
              y2={m.leaderEnd}
              stroke="var(--line-strong)"
              strokeWidth="1"
            />
            {m.shape === "bar" && (
              <line x1={m.x} y1={trackY - 10} x2={m.x} y2={trackY + 10} stroke={m.color} strokeWidth="2.5" />
            )}
            {m.shape === "tick" && (
              <line x1={m.x} y1={trackY - 7} x2={m.x} y2={trackY + 7} stroke={m.color} strokeWidth="1.5" />
            )}
            {m.shape === "diamond" && (
              <polygon
                points={`${m.x},${trackY - 6} ${m.x + 6},${trackY} ${m.x},${trackY + 6} ${m.x - 6},${trackY}`}
                fill="var(--s2)"
                stroke={m.color}
                strokeWidth="2"
              />
            )}
            {m.shape === "circle" && (
              <circle cx={m.x} cy={trackY} r="6" fill={m.color} stroke="var(--bg)" strokeWidth="2" />
            )}
            <text
              x={m.x}
              y={m.textY}
              textAnchor={m.anchor}
              fill={m.color}
              fontSize="11"
              fontFamily='"IBM Plex Mono", monospace'
            >
              {m.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
