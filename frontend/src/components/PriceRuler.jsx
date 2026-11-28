import React from "react";

/**
 * Pactum-style Mandate & Contract Space Caliper:
 * Shows Cost Basis -> Mandate Red Line (Policy Floor) -> Permissible Agreement Zone -> List Ceiling
 * with collision-free Buyer Proposal and MERIDIAN Offer markers.
 */
export function PriceRuler({ cost = 0, floor = 0, buyerBid = null, sellerOffer = null, list = 1 }) {
  if (!list || list <= 0) {
    return (
      <div
        style={{
          padding: "0.75rem 0.9rem",
          borderRadius: 8,
          background: "var(--amber-soft)",
          border: "1px solid var(--amber-border)",
          fontSize: "0.8rem",
          color: "var(--amber)",
          fontWeight: 600,
        }}
      >
        No Sellable Contract Space — Requested SKU(s) are out of stock (`stock = 0`). MERIDIAN enforces an immediate policy walk-away.
      </div>
    );
  }

  const maxVal = Math.max(list, sellerOffer || 0, buyerBid || 0, floor, 1) * 1.06;
  const minVal = Math.max(0, Math.min(cost * 0.85, buyerBid ? buyerBid * 0.9 : cost * 0.85));
  const span = Math.max(1, maxVal - minVal);
  const pct = (v) => Math.max(6, Math.min(94, ((v - minVal) / span) * 100));

  const costX = pct(cost);
  const floorX = pct(floor);
  const listX = pct(list);
  const offerX = sellerOffer !== null ? pct(sellerOffer) : null;
  const bidX = buyerBid !== null ? pct(buyerBid) : null;

  const offerNearList = offerX !== null && Math.abs(offerX - listX) < 18;
  const offerNearFloor = offerX !== null && Math.abs(offerX - floorX) < 18;
  const bidNearCost = bidX !== null && Math.abs(bidX - costX) < 18;
  const bidNearListBelow = bidX !== null && offerNearList && Math.abs(bidX - listX) < 18;

  const listTextY = offerNearList && !bidNearListBelow ? 22 : -18;
  const offerTextY = offerNearFloor ? -31 : -20;
  const bidTextY = bidNearCost ? -18 : 23;

  return (
    <div style={{ padding: "0.65rem 0.25rem 0.35rem 0.25rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", marginBottom: "0.3rem" }}>
        <span className="tone-muted" style={{ fontWeight: 600 }}>CONTRACT SPACE & RED LINE</span>
        <span className="mono tone-emerald" style={{ fontWeight: 600 }}>
          Negotiable Zone: ₹{Math.max(0, list - floor).toLocaleString("en-IN")}
        </span>
      </div>
      <svg viewBox="0 0 440 82" style={{ width: "100%", height: "auto", overflow: "visible" }}>
        <line x1="16" y1="42" x2="424" y2="42" stroke="#E2E8F0" strokeWidth="5" strokeLinecap="round" />

        <line
          x1={16 + (costX / 100) * 408}
          y1="42"
          x2={16 + (floorX / 100) * 408}
          y2="42"
          stroke="#FECACA"
          strokeWidth="7"
        />

        <line
          x1={16 + (floorX / 100) * 408}
          y1="42"
          x2={16 + (listX / 100) * 408}
          y2="42"
          stroke="#A7F3D0"
          strokeWidth="7"
        />

        <g transform={`translate(${16 + (costX / 100) * 408}, 42)`}>
          <line y1="-7" y2="7" stroke="#94A3B8" strokeWidth="1.5" />
          <text y="22" textAnchor="middle" fill="#64748B" fontSize="9" fontFamily="JetBrains Mono, monospace">
            Cost ₹{cost.toLocaleString("en-IN")}
          </text>
        </g>

        <g transform={`translate(${16 + (floorX / 100) * 408}, 42)`}>
          <line y1="-13" y2="13" stroke="#DC2626" strokeWidth="2.5" />
          <text y="-18" textAnchor="middle" fill="#DC2626" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
            Red Line ₹{floor.toLocaleString("en-IN")}
          </text>
        </g>

        <g transform={`translate(${16 + (listX / 100) * 408}, 42)`}>
          <line y1="-11" y2="11" stroke="#64748B" strokeWidth="2" />
          <text
            y={listTextY}
            textAnchor={listX > 85 ? "end" : "middle"}
            fill="#475569"
            fontSize="9"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            List ₹{list.toLocaleString("en-IN")}
          </text>
        </g>

        {bidX !== null && (
          <g transform={`translate(${16 + (bidX / 100) * 408}, 42)`} style={{ transition: "transform 260ms ease" }}>
            <polygon points="0,-7 6,0 0,7 -6,0" fill="#1E5FCC" stroke="#FFFFFF" strokeWidth="1.5" />
            <text y={bidTextY} textAnchor="middle" fill="#1E5FCC" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              Buyer ₹{buyerBid.toLocaleString("en-IN")}
            </text>
          </g>
        )}

        {offerX !== null && (
          <g transform={`translate(${16 + (offerX / 100) * 408}, 42)`} style={{ transition: "transform 260ms ease" }}>
            <circle r="6.5" fill="#059669" stroke="#FFFFFF" strokeWidth="2" />
            <text
              y={offerTextY}
              textAnchor={offerX > 85 ? "end" : "middle"}
              fill="#059669"
              fontSize="10"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              Offer ₹{sellerOffer.toLocaleString("en-IN")}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
