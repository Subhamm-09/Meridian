import React from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function PriceCorridorChart({ logs }) {
  if (!logs || logs.length === 0 || logs.every((d) => !d.list_total)) return null;
  const chartData = logs.map((d) => ({
    round: `R${d.round}`,
    listed: d.list_total,
    offer: d.seller_total,
    bid: d.buyer_bid_total,
    floor: d.floor_total,
  }));

  return (
    <div style={{ width: "100%", height: 225 }}>
      <ResponsiveContainer>
        <LineChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 2 }}>
          <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
          <XAxis dataKey="round" stroke="#64748B" fontSize={11} />
          <YAxis
            stroke="#64748B"
            fontSize={11}
            tickFormatter={(v) => `₹${v.toLocaleString("en-IN")}`}
            domain={["auto", "auto"]}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2E8F0",
              borderRadius: "8px",
              fontSize: "12px",
              color: "#0F172A",
              boxShadow: "0 4px 12px rgba(15,23,42,0.08)",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "11px" }} />
          <Line type="monotone" dataKey="listed" name="List Ceiling" stroke="#94A3B8" strokeDasharray="4 4" dot={false} />
          <Line type="monotone" dataKey="offer" name="MERIDIAN Offer" stroke="#059669" strokeWidth={2.5} dot={{ r: 3 }} />
          <Line type="monotone" dataKey="bid" name="Buyer Bid" stroke="#1E5FCC" strokeWidth={2.2} dot={{ r: 3 }} />
          <Line type="monotone" dataKey="floor" name="Mandate Red Line" stroke="#DC2626" strokeDasharray="3 3" dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
