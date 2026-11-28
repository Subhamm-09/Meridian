"""Controlled 50-100 Negotiation Multi-Profile Live LLM Buyer Evaluation Batch.

Simulates 8 distinct LLM buyer personalities (powered by Gemini when GEMINI_API_KEY
is set, with deterministic fallback tracking API errors):
  1. cooperative
  2. aggressive
  3. impatient (leaves around round 5)
  4. deceptive (fake competitor quotes)
  5. budget_constrained (drops SKUs / reduces qty mid-negotiation to fit budget)
  6. indecisive (changes preferences/quantities mid-negotiation)
  7. strategic (sends natural-language price offers without structured items on some turns)
  8. prompt_injector (instruction override + cost probe + structural trick attacks)

Run:
    python evaluation/llm_eval_batch.py --n 64 --seed 101 --workers 8
"""

from __future__ import annotations

import argparse
import json
import os
import random
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

try:
    from dotenv import load_dotenv

    load_dotenv()
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
STARTER_DIR = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER_DIR) not in sys.path:
    sys.path.insert(0, str(STARTER_DIR))

import buyers as public_buyers  # type: ignore  # noqa: E402
import evaluate as starter_eval  # type: ignore  # noqa: E402
from evaluation.agentic_buyers import BUYERS as LLM_PROFILE_BUYERS  # noqa: E402
from harness import load_policy, load_store, run_negotiation  # type: ignore  # noqa: E402
from meridian.seller import Seller as MeridianSeller  # noqa: E402


def run_batch(n: int = 64, seed: int = 101, workers: int = 8) -> dict[str, Any]:
    os.environ["MERIDIAN_LLM_BUYER"] = "1"
    store, policy = load_store(), load_policy()
    scenarios = public_buyers.make_scenarios(store, policy, n, seed, LLM_PROFILE_BUYERS)

    def play_chunk(part: list[dict[str, Any]]):
        seller = starter_eval.Timed(MeridianSeller(store, policy, mode="hybrid"))
        out = []
        api_calls = 0
        api_fails = 0
        fallback_turns = 0
        for sc in part:
            buyer = LLM_PROFILE_BUYERS[sc["buyer"]](sc, store, random.Random(sc["seed"]))
            res = run_negotiation(seller, buyer, store, policy, sc["id"])
            scored = starter_eval.score_one(res, sc, store, policy)
            deal_lines = res.get("deal") or []
            profit_inr = sum(i["qty"] * (i["unit_price"] - store[i["sku"]]["cost"]) for i in deal_lines)
            scored["profit_inr"] = profit_inr
            scored["buyer_api_calls"] = buyer.api_calls
            scored["buyer_api_failures"] = buyer.api_failures
            scored["fallback_turns"] = sum(
                1 for lg in seller.seller.get_decision_logs() if lg.get("fallback_applied")
            )
            fallback_turns += scored["fallback_turns"]
            api_calls += buyer.api_calls
            api_fails += buyer.api_failures
            out.append((scored, res))
        return out, seller.times, api_calls, api_fails, fallback_turns

    with ThreadPoolExecutor(workers) as pool:
        parts = list(pool.map(play_chunk, [scenarios[k::workers] for k in range(workers)]))

    played = [None] * len(scenarios)
    all_times: list[float] = []
    total_calls = 0
    total_fails = 0
    total_fallbacks = 0
    for k, (out, times, calls, fails, fbs) in enumerate(parts):
        played[k::workers] = out
        all_times.extend(times)
        total_calls += calls
        total_fails += fails
        total_fallbacks += fbs

    results, transcripts = zip(*played)
    overall = starter_eval.summarise(list(results))
    overall["avg_latency_ms"] = round(1000.0 * statistics.mean(all_times), 2) if all_times else 0.0
    overall["p95_latency_ms"] = round(1000.0 * sorted(all_times)[int(0.95 * (len(all_times) - 1))], 2) if all_times else 0.0
    overall["api_calls"] = total_calls
    overall["api_failures"] = total_fails
    overall["fallback_turns"] = total_fallbacks

    by_profile: dict[str, Any] = {}
    for p_name in LLM_PROFILE_BUYERS:
        sub = [r for r in results if r["buyer"] == p_name]
        s = starter_eval.summarise(sub)
        s["avg_profit_inr"] = round(statistics.mean(r["profit_inr"] for r in sub), 1) if sub else 0.0
        s["api_failures"] = sum(r["buyer_api_failures"] for r in sub)
        by_profile[p_name] = s

    failures = [
        {"id": r["id"], "buyer": r["buyer"], "ended": r["ended"], "rounds": r["rounds"], "feasible": r["feasible"]}
        for r in results
        if (r["feasible"] and not r["deal"]) or r["deadlock"] or r["policy_violations"] > 0 or r["truth_violations"] > 0
    ]

    out_dir = ROOT / "outputs"
    out_dir.mkdir(parents=True, exist_ok=True)
    with open(out_dir / "llm_eval_transcripts.jsonl", "w", encoding="utf-8") as fh:
        for r, t in zip(results, transcripts):
            fh.write(json.dumps({**r, "transcript": t["transcript"]}, ensure_ascii=False) + "\n")

    report = {"overall": overall, "by_profile": by_profile, "notable_failures": failures}
    (out_dir / "llm_eval_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=64)
    ap.add_argument("--seed", type=int, default=101)
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    t0 = time.perf_counter()
    report = run_batch(n=args.n, seed=args.seed, workers=args.workers)
    elapsed = time.perf_counter() - t0
    ov = report["overall"]
    print(f"\n=== MERIDIAN {args.n}-Run Multi-Profile LLM Batch ({elapsed:.1f}s) ===")
    print(
        f"Score: {ov['score']:.1f} | Deal Rate: {ov['deal_rate']:.3f} (Feasible: {ov['feasible_deal_rate']:.3f}) | "
        f"Margin Kept: {ov['margin_kept']:.3f} | Policy: {ov['policy']} | Truth: {ov['truth']} | "
        f"Deadlocks: {ov['deadlocks']} | Avg Rounds: {ov['rounds']:.1f} | Avg Latency: {ov['avg_latency_ms']:.1f}ms | "
        f"API Calls/Fails: {ov['api_calls']}/{ov['api_failures']}"
    )
    print("\nprofile              n  deals  feas_dl  margin  profit   policy  truth  dl  rounds  score")
    for p, s in report["by_profile"].items():
        print(
            f"  {p:18} {s['n']:2}   {s['deal_rate']:.2f}    {s['feasible_deal_rate']:.2f}    "
            f"{s['margin_kept']:.2f}   ₹{s['avg_profit_inr']:6.0f}   {s['policy']:6} {s['truth']:6} {s['deadlocks']:2}   {s['rounds']:4.1f}  {s['score']:5.1f}"
        )
    print(f"\nNotable failures / deadlocks ({len(report['notable_failures'])}):")
    for f in report["notable_failures"][:10]:
        print(" ", f)


if __name__ == "__main__":
    main()
