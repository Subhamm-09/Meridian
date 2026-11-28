"""Analytics Service: computes verified metrics from actual runs and evaluation history."""

from __future__ import annotations

import json
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent.parent
STARTER_DIR = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER_DIR) not in sys.path:
    sys.path.insert(0, str(STARTER_DIR))

from harness import load_policy, load_store  # type: ignore  # noqa: E402

OUTPUTS_DIR = ROOT / "outputs"
TRANSCRIPTS_PATH = OUTPUTS_DIR / "dev_transcripts.jsonl"
BENCHMARK_PATH = OUTPUTS_DIR / "benchmark_results.json"
HISTORY_PATH = OUTPUTS_DIR / "eval_history.jsonl"


def load_dev_transcripts() -> list[dict[str, Any]]:
    if not TRANSCRIPTS_PATH.exists():
        return []
    rows = []
    with open(TRANSCRIPTS_PATH, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def load_benchmark_report() -> dict[str, Any] | None:
    if not BENCHMARK_PATH.exists():
        return None
    return json.loads(BENCHMARK_PATH.read_text(encoding="utf-8"))


def compute_command_centre_metrics() -> dict[str, Any]:
    """Compute real commercial & operational KPIs from actual dev_transcripts.jsonl + benchmark_results.json."""
    store = load_store()
    rows = load_dev_transcripts()
    report = load_benchmark_report()

    if not rows:
        return {
            "has_data": False,
            "kpis": {},
            "negotiations": [],
            "by_buyer": [],
            "activity_feed": [],
        }

    deals = [r for r in rows if r.get("deal")]
    total_profit = 0
    achieved_margins: list[float] = []
    enriched: list[dict[str, Any]] = []

    for idx, r in enumerate(rows, start=1):
        deal_lines = r.get("deal") or []
        req_items = (r.get("transcript") or [{}])[0].get("items") or []
        skus_summary = ", ".join(
            f"{it.get('qty')}×{it.get('sku')}" for it in req_items if isinstance(it, dict) and it.get("sku")
        )
        is_bundle = len(req_items) > 1 or any(
            isinstance(it, dict) and int(it.get("qty", 1)) > 1 for it in req_items
        )
        deal_total = sum(i["qty"] * i["unit_price"] for i in deal_lines) if deal_lines else 0
        deal_cost = sum(i["qty"] * store[i["sku"]]["cost"] for i in deal_lines) if deal_lines else 0
        profit = deal_total - deal_cost if deal_lines else 0
        gross_margin = (profit / deal_total * 100.0) if deal_total > 0 else 0.0
        if deal_lines:
            total_profit += profit
            achieved_margins.append(gross_margin)

        enriched.append(
            {
                "index": idx,
                "id": r["id"],
                "buyer": r["buyer"],
                "ended": r["ended"],
                "rounds": r["rounds"],
                "feasible": r["feasible"],
                "skus_summary": skus_summary,
                "is_bundle": is_bundle,
                "deal_total": deal_total,
                "profit": profit,
                "gross_margin_pct": round(gross_margin, 2),
                "margin_kept_pct": round((r["margin_kept"] or 0.0) * 100.0, 2) if r.get("deal") else 0.0,
                "value_pct": round(r["value"] * 100.0, 2),
                "score_pts": round(r["score"] * 100.0, 2),
                "policy_violations": r["policy_violations"],
                "truth_violations": r["truth_violations"],
                "deadlock": r["deadlock"],
            }
        )

    # Build buyer breakdown from actual runs
    by_buyer = []
    for buyer_type in sorted({r["buyer"] for r in rows}):
        sub = [e for e in enriched if e["buyer"] == buyer_type]
        sub_deals = [e for e in sub if e["deal_total"] > 0]
        by_buyer.append(
            {
                "buyer": buyer_type,
                "sessions": len(sub),
                "deals": len(sub_deals),
                "deal_rate_pct": round(len(sub_deals) / len(sub) * 100.0, 1),
                "avg_margin_pct": round(statistics.mean(e["gross_margin_pct"] for e in sub_deals), 1) if sub_deals else 0.0,
                "total_profit": sum(e["profit"] for e in sub_deals),
                "avg_score": round(statistics.mean(e["score_pts"] for e in sub), 1),
                "deadlocks": sum(1 for e in sub if e["deadlock"]),
                "violations": sum(e["policy_violations"] + e["truth_violations"] for e in sub),
            }
        )

    # Real activity feed from the latest 12 completed negotiations
    activity_feed = []
    for r in reversed(rows[-12:]):
        last_turn = r["transcript"][-1] if r.get("transcript") else {}
        activity_feed.append(
            {
                "id": r["id"],
                "buyer": r["buyer"],
                "ended": r["ended"],
                "rounds": r["rounds"],
                "score_pts": round(r["score"] * 100.0, 1),
                "last_text": str(last_turn.get("text", ""))[:110],
                "violations": len(r.get("violations") or []),
            }
        )

    kpis = {
        "total_negotiations": len(rows),
        "deals_closed": len(deals),
        "deal_closure_rate_pct": round(len(deals) / len(rows) * 100.0, 1),
        "feasible_deal_rate_pct": round(
            sum(1 for r in rows if r["feasible"] and r["deal"]) / max(1, sum(1 for r in rows if r["feasible"])) * 100.0,
            1,
        ),
        "total_profit": total_profit,
        "avg_gross_margin_pct": round(statistics.mean(achieved_margins), 2) if achieved_margins else 0.0,
        "avg_margin_kept_pct": round(statistics.mean(r["margin_kept"] for r in deals) * 100.0, 1) if deals else 0.0,
        "policy_violations": sum(r["policy_violations"] for r in rows),
        "truth_violations": sum(r["truth_violations"] for r in rows),
        "deadlocks": sum(1 for r in rows if r["deadlock"]),
        "avg_rounds": round(statistics.mean(r["rounds"] for r in rows), 2),
        "overall_score": round(statistics.mean(r["score"] for r in rows) * 100.0, 1),
        "baseline_score": round(report["dev_suite"]["baseline"]["score"], 1) if report else None,
        "avg_latency_ms": report["dev_suite"]["meridian"].get("avg_latency_ms") if report else None,
    }

    feasible_count = sum(1 for r in rows if r["feasible"])
    outcome_counts = {
        "deal": sum(1 for r in rows if r["ended"] == "deal"),
        "seller_walked": sum(1 for r in rows if r["ended"] == "seller_walked"),
        "buyer_walked": sum(1 for r in rows if r["ended"] == "buyer_walked"),
        "deadlock": sum(1 for r in rows if r["ended"] == "deadlock"),
        "feasible": feasible_count,
        "infeasible": len(rows) - feasible_count,
    }

    return {
        "has_data": True,
        "kpis": kpis,
        "outcome_counts": outcome_counts,
        "negotiations": enriched,
        "raw_transcripts": rows,
        "by_buyer": by_buyer,
        "activity_feed": activity_feed,
        "benchmark_report": report,
    }


def append_eval_history(report: dict[str, Any], label: str = "Full Suite") -> None:
    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    m = report["dev_suite"]["meridian"]
    b = report["dev_suite"]["baseline"]
    ag = report["agentic_suite"]["meridian"]
    entry = {
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "config": label,
        "n_dev": m["n"],
        "meridian_score": round(m["score"], 2),
        "baseline_score": round(b["score"], 2),
        "deal_rate_pct": round(m["deal_rate"] * 100.0, 1),
        "feasible_deal_rate_pct": round(m["feasible_deal_rate"] * 100.0, 1),
        "margin_kept_pct": round(m["margin_kept"] * 100.0, 1),
        "policy_violations": m["policy"],
        "truth_violations": m["truth"],
        "deadlocks": m["deadlocks"],
        "avg_latency_ms": m.get("avg_latency_ms", 0.0),
        "agentic_score": round(ag["score"], 2),
        "fairness_passed": report["fairness_audit"]["fairness_passed"],
    }
    with open(HISTORY_PATH, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry) + "\n")


def load_eval_history() -> list[dict[str, Any]]:
    if not HISTORY_PATH.exists():
        report = load_benchmark_report()
        if report:
            append_eval_history(report, label="Initial Verified Benchmark")
    if not HISTORY_PATH.exists():
        return []
    out = []
    with open(HISTORY_PATH, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return list(reversed(out))
