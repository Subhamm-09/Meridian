import React from "react";

export const CHART_SERIES = {
  meridian: "var(--bone)",
  baseline: "url(#meridianHatch)",
  third: "var(--warn)",
  fourth: "var(--ok)",
  redLine: "var(--bad)",
  listCeiling: "var(--ink-3)",
};

export const AXIS_PROPS = {
  tickLine: false,
  axisLine: false,
  tick: {
    fill: "#A19E92",
    fontSize: 11,
    fontFamily: '"IBM Plex Mono", monospace',
  },
};

export const GRID_PROPS = {
  vertical: false,
  stroke: "#2B2B26",
  strokeOpacity: 0.6,
};

export const CURSOR_PROPS = {
  stroke: "#3A3A33",
  strokeWidth: 1,
};

export function HatchedPatternDef() {
  return (
    <defs>
      <pattern
        id="meridianHatch"
        width="6"
        height="6"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="6" height="6" fill="#1C1C19" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="#A19E92" strokeWidth="1.8" />
      </pattern>
    </defs>
  );
}

export function GlobalChartDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute", pointerEvents: "none" }}>
      <HatchedPatternDef />
    </svg>
  );
}

export function InstrumentTooltip({ active, payload, label, valueFormatter }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="chart-tooltip">
      {label !== undefined && label !== null && (
        <div className="chart-tooltip-label">{String(label)}</div>
      )}
      {payload.map((entry, idx) => (
        <div key={idx} className="chart-tooltip-row">
          <span className="chart-tooltip-name">
            <span
              className="swatch-sq"
              style={{
                background:
                  entry.color === "url(#meridianHatch)" ? "#6E6C63" : entry.color || "var(--bone)",
              }}
            />
            {entry.name}
          </span>
          <span className="mono" style={{ color: "var(--ink)" }}>
            {valueFormatter ? valueFormatter(entry.value, entry.name) : String(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function CardLegend({ items }) {
  return (
    <div className="chart-legend" aria-label="Chart legend">
      {items.map((it) => (
        <span key={it.label} className="chart-legend-item">
          <span
            className={`swatch-sq ${it.hatched ? "swatch-hatched" : ""}`}
            style={it.hatched ? undefined : { background: it.color }}
          />
          <span>{it.label}</span>
        </span>
      ))}
    </div>
  );
}
