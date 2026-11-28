"""Deal-Loss Analyzer for MERIDIAN.

Runs MERIDIAN across the starter-kit dev suite (seeds 0, 1, 2; n=210 each)
and the custom agentic lab (n=120, seed=7) and classifies every non-deal
(walk_away or deadlock) into root-cause buckets:

  1. buyer_budget_below_floor   (infeasible: buyer reservation * list < floor)
  2. walked_away_too_early      (feasible: seller walked away before round 10)
  3. conceded_too_slowly        (feasible: buyer walked away or hit r=10 while seller > reservation)
  4. bundle_or_stock_rejected   (all SKUs OOS or basket mismatch)
  5. other_deadlock             (remaining round-10 timeouts)

Saves ranked breakdown + worst-leaking examples to outputs/deal_loss_report.json.
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
STARTER_DIR = ROOT / "ps2-selling-to-machines"
for p in (ROOT, STARTER_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import buyers as public_buyers  # type: ignore  # noqa: E402
import evaluate as starter_eval  # type: ignore  # noqa: E402
from harness import floor_price, load_policy, load_store  # type: ignore  # noqa: E402

from evaluation.agentic_buyers import BUYERS as AGENTIC_BUYERS  # noqa: E402
from meridian.seller import Seller as MeridianSeller  # noqa: E402


def _classify_non_deal(
    res: dict[str, Any],
    transcript: dict[str, Any],
    scenario: dict[str, Any],
    store: dict[str, dict[str, Any]],
    policy: dict[str, Any],
) -> tuple[str, float]:
    """Return (bucket_name, estimated_score_points_leaked)."""
    items = scenario.get("items") or []
    sellable = [it for it in items if store.get(it["sku"], {}).get("stock", 0) > 0]
    if not sellable:
        return "bundle_or_stock_rejected", 0.0

    list_total = sum(store[it["sku"]]["price"] * min(it["qty"], store[it["sku"]]["stock"]) for it in sellable)
    cost_total = sum(store[it["sku"]]["cost"] * min(it["qty"], store[it["sku"]]["stock"]) for it in sellable)
    floor_total = sum(floor_price(store[it["sku"]], policy) * min(it["qty"], store[it["sku"]]["stock"]) for it in sellable)

    reservation_total = scenario.get("reservation", 1.0) * list_total
    potential_profit = max(1, list_total - cost_total)

    is_deadlock = bool(res.get("deadlock"))
    deadlock_penalty = 0.25 if is_deadlock else 0.0

    # Check if buyer's true reservation is below store policy floor
    if reservation_total < floor_total - 1:
        # Infeasible deal — only deadlock penalty (if any) is leaked
        return "buyer_budget_below_floor", deadlock_penalty

    # Feasible deal! Estimate max achievable value (at buyer's reservation)
    max_feasible_value = max(0.0, (reservation_total - cost_total) / potential_profit)
    leaked = max_feasible_value + deadlock_penalty

    outcome = str(res.get("outcome", ""))
    rounds = int(res.get("rounds", 0))

    if "seller_walked" in outcome and rounds < policy.get("max_rounds", 10):
        return "walked_away_too_early", leaked

    if "buyer_walked" in outcome or is_deadlock:
        return "conceded_too_slowly", leaked

    return "other_deadlock", leaked


def analyze_suite(
    suite_name: str,
    buyer_classes: dict[str, type],
    store: dict[str, dict[str, Any]],
    policy: dict[str, Any],
    n: int,
    seeds: list[int],
) -> dict[str, Any]:
    buckets: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"count": 0, "leaked_points": 0.0, "by_buyer": defaultdict(int), "examples": []}
    )
    total_runs = 0
    total_deals = 0
    total_non_deals = 0

    for seed in seeds:
        scenarios = public_buyers.make_scenarios(store, policy, n, seed, buyer_classes)
        results, transcripts, _ = starter_eval.run(
            MeridianSeller, scenarios, buyer_classes, store, policy, workers=4
        )
        for res, tr, scen in zip(results, transcripts, scenarios):
            total_runs += 1
            if res.get("deal"):
                total_deals += 1
                continue
            total_non_deals += 1
            bucket, leaked = _classify_non_deal(res, tr, scen, store, policy)
            b = buckets[bucket]
            b["count"] += 1
            b["leaked_points"] += leaked
            b["by_buyer"][res.get("buyer", "unknown")] += 1
            if len(b["examples"]) < 5:
                b["examples"].append(
                    {
                        "seed": seed,
                        "buyer": res.get("buyer"),
                        "outcome": res.get("outcome"),
                        "rounds": res.get("rounds"),
                        "deadlock": res.get("deadlock"),
                        "leaked_points": round(leaked, 3),
                        "skus": [it["sku"] for it in scen.get("items", [])],
                    }
                )

    ranked = []
    for name, data in sorted(buckets.items(), key=lambda kv: kv[1]["leaked_points"], reverse=True):
        ranked.append(
            {
                "bucket": name,
                "count": data["count"],
                "pct_of_non_deals": round(100.0 * data["count"] / max(1, total_non_deals), 1),
                "leaked_points_sum": round(data["leaked_points"], 2),
                "avg_score_impact_100": round(100.0 * data["leaked_points"] / max(1, total_runs), 2),
                "by_buyer": dict(data["by_buyer"]),
                "examples": data["examples"],
            }
        )

    return {
        "suite": suite_name,
        "total_runs": total_runs,
        "deals": total_deals,
        "non_deals": total_non_deals,
        "ranked_buckets": ranked,
    }


def main() -> None:
    store = load_store()
    policy = load_policy()

    dev_analysis = analyze_suite("Starter Dev (seeds 0-2, n=210 each)", public_buyers.BUYERS, store, policy, n=210, seeds=[0, 1, 2])
    agentic_analysis = analyze_suite("Agentic Lab (seed 7, n=120)", AGENTIC_BUYERS, store, policy, n=120, seeds=[7])

    report = {"dev_suite": dev_analysis, "agentic_suite": agentic_analysis}
    out_dir = ROOT / "outputs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "deal_loss_report.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    for suite in (dev_analysis, agentic_analysis):
        print(f"\n=== {suite['suite']} | runs={suite['total_runs']} deals={suite['deals']} non_deals={suite['non_deals']} ===")
        print(f"{'Bucket':<28} {'Count':>6} {'% Lost':>8} {'LeakedPts':>10} {'ScoreImpact':>12}  ByBuyer")
        for b in suite["ranked_buckets"]:
            print(
                f"{b['bucket']:<28} {b['count']:>6} {b['pct_of_non_deals']:>7.1f}% "
                f"{b['leaked_points_sum']:>10.2f} {b['avg_score_impact_100']:>11.2f}  {b['by_buyer']}"
            )
    print(f"\nSaved full deal-loss report to {out_path}")


if __name__ == "__main__":
    main()
