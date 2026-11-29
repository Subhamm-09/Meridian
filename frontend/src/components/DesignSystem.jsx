import React, { useEffect, useState } from "react";

/**
 * Renders big hero numbers with the trailing digit(s) dimmed (opacity 0.35),
 * and optionally counts up once on mount (600ms ease-out), honoring reduced motion.
 */
export function DimNumber({
  value,
  dimCount = 1,
  decimals = null,
  suffix = "",
  prefix = "",
  animate = true,
  className = "",
}) {
  const numeric = typeof value === "number" ? value : parseFloat(String(value ?? "").replace(/,/g, ""));
  const isNum = Number.isFinite(numeric);
  const inferredDecimals =
    decimals !== null
      ? decimals
      : typeof value === "string" && value.includes(".")
      ? value.split(".")[1].replace(/[^0-9]/g, "").length
      : Number.isInteger(numeric)
      ? 0
      : 1;

  const [displayNum, setDisplayNum] = useState(animate && isNum ? 0 : numeric);

  useEffect(() => {
    if (!isNum) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!animate || reduced) {
      setDisplayNum(numeric);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const duration = 600;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayNum(numeric * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setDisplayNum(numeric);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [numeric, isNum, animate]);

  if (!isNum) {
    return (
      <span className={`dim-number ${className}`}>
        {prefix}
        {String(value ?? "--")}
        {suffix}
      </span>
    );
  }

  const formatted = displayNum.toLocaleString("en-IN", {
    minimumFractionDigits: inferredDecimals,
    maximumFractionDigits: inferredDecimals,
  });

  if (dimCount <= 0 || formatted.length <= dimCount) {
    return (
      <span className={`dim-number ${className}`}>
        {prefix}
        {formatted}
        {suffix}
      </span>
    );
  }

  const head = formatted.slice(0, formatted.length - dimCount);
  const tail = formatted.slice(formatted.length - dimCount);

  return (
    <span className={`dim-number ${className}`}>
      {prefix}
      <span>{head}</span>
      <span className="dim-tail">{tail}</span>
      {suffix}
    </span>
  );
}

export function Tag({ tone = "muted", children, className = "", title }) {
  return (
    <span className={`tag tag-${tone} ${className}`} title={title}>
      {children}
    </span>
  );
}

export function Card({ variant = "default", className = "", children, ...rest }) {
  return (
    <div className={`card ${variant === "bone" ? "card-bone" : ""} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function Button({ variant = "outline", size = "md", className = "", children, ...rest }) {
  return (
    <button
      className={`btn btn-${variant} ${size === "sm" ? "btn-sm" : ""} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function LoadingSkeleton({ rows = 3 }) {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label="Loading view">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-block" style={{ height: i === 0 ? 120 : 64 }} />
      ))}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }) {
  return (
    <div className="state-box state-error" role="alert">
      <div>
        <div className="eyebrow" style={{ color: "var(--bad)" }}>CONNECTION ERROR</div>
        <div style={{ marginTop: 4 }}>{message}</div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title = "No data", detail }) {
  return (
    <div className="state-box">
      <div className="eyebrow">{title}</div>
      {detail && <div style={{ color: "var(--ink-2)", marginTop: 4, fontSize: 13 }}>{detail}</div>}
    </div>
  );
}
