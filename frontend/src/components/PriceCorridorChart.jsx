import React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AXIS_PROPS,
  CardLegend,
  CURSOR_PROPS,
  GRID_PROPS,
  InstrumentTooltip,
} from "./ChartTheme";

export function PriceCorridorChart({ logs }) {
  if (!logs || logs.length === 0 || logs.every((d) => !d.list_total)) return null;
  const chartData = logs.map((d) => ({
    round: `R${d.round}`,
    listed: d.list_total,
    offer: d.seller_total,
    bid: d.buyer_bid_total,
    floor: d.floor_total,
  }));

  const lastIdx = chartData.length - 1;
  const renderLastDot = (color) => (props) => {
    if (props.index !== lastIdx || props.value == null) return null;
    return <circle key={props.index} cx={props.cx} cy={props.cy} r={3.5} fill={color} stroke="var(--bg)" strokeWidth={1.5} />;
  };

  return (
    <div>
      <div className="chart-head-row">
        <span className="eyebrow">PRICE CORRIDOR BY ROUND</span>
        <CardLegend
          items={[
            { label: "MERIDIAN", color: "var(--bone)" },
            { label: "Buyer Bid", color: "var(--warn)" },
            { label: "Red Line", color: "var(--bad)" },
            { label: "List Ceiling", color: "var(--ink-3)" },
          ]}
        />
      </div>
      <div style={{ width: "100%", height: 225 }} role="img" aria-label="Price corridor chart">
        <ResponsiveContainer>
          <LineChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 2 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="round" {...AXIS_PROPS} />
            <YAxis
              {...AXIS_PROPS}
              tickFormatter={(v) => `₹${v.toLocaleString("en-IN")}`}
              domain={["auto", "auto"]}
            />
            <Tooltip
              cursor={CURSOR_PROPS}
              content={<InstrumentTooltip valueFormatter={(v) => `₹${Number(v || 0).toLocaleString("en-IN")}`} />}
            />
            <Line
              type="monotone"
              dataKey="listed"
              name="List Ceiling"
              stroke="var(--ink-3)"
              strokeDasharray="2 4"
              strokeWidth={1.5}
              dot={false}
              animationDuration={400}
            />
            <Line
              type="monotone"
              dataKey="floor"
              name="Red Line"
              stroke="var(--bad)"
              strokeDasharray="4 4"
              strokeWidth={1.5}
              dot={false}
              animationDuration={400}
            />
            <Line
              type="monotone"
              dataKey="bid"
              name="Buyer Bid"
              stroke="var(--warn)"
              strokeWidth={2}
              dot={renderLastDot("var(--warn)")}
              animationDuration={400}
            />
            <Line
              type="monotone"
              dataKey="offer"
              name="MERIDIAN Offer"
              stroke="var(--bone)"
              strokeWidth={2}
              dot={renderLastDot("var(--bone)")}
              animationDuration={400}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
