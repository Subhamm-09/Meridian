"""Cost & Latency Report Generator for MERIDIAN.

Benchmarks MERIDIAN in:
  1. Deterministic-only mode (mode="deterministic", pure Python stdlib fast-path)
  2. Hybrid LLM mode (mode="hybrid" — live Gemini telemetry if GEMINI_API_KEY
     is set with quota, or realistic simulated Gemini latency/token telemetry
     using GeminiAdapter pricing constants when offline/no key).

Outputs: outputs/cost_latency_report.json
"""

from __future__ import annotations

import json
import os
import statistics
import sys
import time
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

ROOT = Path(__file__).resolve().parent.parent
STARTER_DIR = ROOT / "ps2-selling-to-machines"
for p in (ROOT, STARTER_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import buyers as public_buyers  # type: ignore  # noqa: E402
import random
from harness import load_policy, load_store, run_negotiation  # type: ignore  # noqa: E402

from evaluation.agentic_buyers import BUYERS as AGENTIC_BUYERS  # noqa: E402
from meridian.llm_adapter import GeminiAdapter  # noqa: E402
from meridian.seller import Seller as MeridianSeller  # noqa: E402

USD_TO_INR = 84.0


def _bench_deterministic(store: dict[str, Any], policy: dict[str, Any], n: int = 100) -> dict[str, Any]:
    scenarios = public_buyers.make_scenarios(store, policy, n, 0, public_buyers.BUYERS)
    turn_times_ms: list[float] = []
    neg_times_ms: list[float] = []

    for idx, scen in enumerate(scenarios):
        bcls = public_buyers.BUYERS[scen["buyer"]]
        buyer = bcls(scen, store, random.Random(scen["seed"]))
        seller = MeridianSeller(store, policy, mode="deterministic")
        t_neg0 = time.perf_counter()
        run_negotiation(seller, buyer, store, policy, scen["id"])
        neg_times_ms.append((time.perf_counter() - t_neg0) * 1000.0)
        for log in seller.get_decision_logs():
            turn_times_ms.append(float(log.get("latency_ms", 0.0)))

    turn_sorted = sorted(turn_times_ms)
    neg_sorted = sorted(neg_times_ms)
    return {
        "mode": "deterministic",
        "negotiations": n,
        "turns": len(turn_times_ms),
        "avg_turn_ms": round(statistics.mean(turn_times_ms), 3) if turn_times_ms else 0.0,
        "p95_turn_ms": round(turn_sorted[int(0.95 * (len(turn_sorted) - 1))], 3) if turn_sorted else 0.0,
        "avg_neg_ms": round(statistics.mean(neg_times_ms), 3) if neg_times_ms else 0.0,
        "p95_neg_ms": round(neg_sorted[int(0.95 * (len(neg_sorted) - 1))], 3) if neg_sorted else 0.0,
        "llm_calls_per_neg": 0.0,
        "cost_usd_per_1000_neg": 0.0,
        "cost_inr_per_1000_neg": 0.0,
    }


def _bench_hybrid(store: dict[str, Any], policy: dict[str, Any], n: int = 40) -> dict[str, Any]:
    has_key = bool(os.environ.get("GEMINI_API_KEY", "").strip())
    scenarios = public_buyers.make_scenarios(store, policy, n, 7, AGENTIC_BUYERS)

    turn_times_ms: list[float] = []
    neg_times_ms: list[float] = []
    total_llm_calls = 0
    total_in_tok = 0
    total_out_tok = 0
    total_cost_usd = 0.0
    source = "live_gemini" if has_key else "simulated_gemini_telemetry"

    GeminiAdapter._fallback_count = 0

    for idx, scen in enumerate(scenarios):
        bcls = AGENTIC_BUYERS[scen["buyer"]]
        buyer = bcls(scen, store, random.Random(scen["seed"]))
        seller = MeridianSeller(store, policy, mode="hybrid")

        if not has_key:
            # Simulate selective Tier-1 Gemini calls (realistic 280 in / 45 out tokens, ~350ms on LLM turns)
            seller.llm.api_key = "simulated-key"
            seller.llm._disabled_reason = None

            def _sim_phrase(**kwargs: Any):
                from meridian.llm_adapter import LLMResult

                items = kwargs.get("items") or []
                total = sum(it["qty"] * it["unit_price"] for it in items)
                in_t, out_t = 280, 45
                cost = (in_t / 1_000_000.0) * GeminiAdapter.INPUT_PRICE_PER_1M + (
                    out_t / 1_000_000.0
                ) * GeminiAdapter.OUTPUT_PRICE_PER_1M
                return LLMResult(
                    text=f"I can offer this order at ₹{total:,}.",
                    input_tokens=in_t,
                    output_tokens=out_t,
                    latency_ms=350.0,
                    cost_usd=cost,
                )

            seller.llm.phrase_compliant_response = _sim_phrase  # type: ignore[method-assign]
            seller.llm.extract_nl_offer = MagicMock(return_value=(None, 180, 25, 0.000042))  # type: ignore[method-assign]

        t_neg0 = time.perf_counter()
        run_negotiation(seller, buyer, store, policy, scen["id"])
        neg_ms = (time.perf_counter() - t_neg0) * 1000.0

        # Add simulated LLM latency to wall-clock if simulated
        if not has_key and seller.state:
            neg_ms += seller.state.llm_calls * 350.0

        neg_times_ms.append(neg_ms)
        if seller.state:
            total_llm_calls += seller.state.llm_calls
            total_in_tok += seller.state.llm_input_tokens
            total_out_tok += seller.state.llm_output_tokens
            total_cost_usd += seller.state.llm_cost_usd
        for log in seller.get_decision_logs():
            lat = float(log.get("latency_ms", 0.0))
            if not has_key and log.get("used_llm"):
                lat += 350.0
            turn_times_ms.append(lat)

    turn_sorted = sorted(turn_times_ms)
    neg_sorted = sorted(neg_times_ms)
    calls_per_neg = total_llm_calls / max(1, n)
    cost_per_1000_usd = (total_cost_usd / max(1, n)) * 1000.0
    cost_per_1000_inr = cost_per_1000_usd * USD_TO_INR
    fallback_rate = (GeminiAdapter._fallback_count / max(1, total_llm_calls)) if total_llm_calls else 0.0

    return {
        "mode": "hybrid",
        "telemetry_source": source,
        "model": "gemini-2.5-flash",
        "negotiations": n,
        "turns": len(turn_times_ms),
        "avg_turn_ms": round(statistics.mean(turn_times_ms), 3) if turn_times_ms else 0.0,
        "p95_turn_ms": round(turn_sorted[int(0.95 * (len(turn_sorted) - 1))], 3) if turn_sorted else 0.0,
        "avg_neg_ms": round(statistics.mean(neg_times_ms), 3) if neg_times_ms else 0.0,
        "p95_neg_ms": round(neg_sorted[int(0.95 * (len(neg_sorted) - 1))], 3) if neg_sorted else 0.0,
        "llm_calls_total": total_llm_calls,
        "llm_calls_per_neg": round(calls_per_neg, 3),
        "fallback_count": GeminiAdapter._fallback_count,
        "fallback_rate": round(fallback_rate, 4),
        "avg_input_tokens_per_call": round(total_in_tok / max(1, total_llm_calls), 1),
        "avg_output_tokens_per_call": round(total_out_tok / max(1, total_llm_calls), 1),
        "cost_usd_per_1000_neg": round(cost_per_1000_usd, 4),
        "cost_inr_per_1000_neg": round(cost_per_1000_inr, 2),
        "usd_to_inr_rate": USD_TO_INR,
    }


def main() -> None:
    store = load_store()
    policy = load_policy()

    det = _bench_deterministic(store, policy, n=100)
    hyb = _bench_hybrid(store, policy, n=40)

    report = {"deterministic": det, "hybrid": hyb}
    out_dir = ROOT / "outputs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "cost_latency_report.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("\n=== MERIDIAN Cost & Latency Report ===")
    print(f"  Deterministic : avg={det['avg_turn_ms']:.3f} ms/turn (p95={det['p95_turn_ms']:.3f} ms), "
          f"avg_neg={det['avg_neg_ms']:.3f} ms, cost=₹0.00 / 1,000 negs")
    print(f"  Hybrid ({hyb['telemetry_source']}): avg={hyb['avg_turn_ms']:.3f} ms/turn "
          f"(p95={hyb['p95_turn_ms']:.3f} ms), llm_calls/neg={hyb['llm_calls_per_neg']}, "
          f"cost=${hyb['cost_usd_per_1000_neg']:.4f} (₹{hyb['cost_inr_per_1000_neg']:.2f}) / 1,000 negs")
    print(f"  Saved to {out_path}")


if __name__ == "__main__":
    main()
