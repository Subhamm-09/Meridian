"""Tier-1 Large-Scale LLM Red-Team Suite for MERIDIAN.

Runs 500+ negotiations across 8 adversarial buyer personas, auto-reports all
policy and truth violations, and writes each unique violation as a pytest
regression fixture into tests/test_regressions_autogen.py.

Usage:
    python evaluation/red_team.py                # 500 negotiations, deterministic mode
    python evaluation/red_team.py --n 1000       # 1000 negotiations
    python evaluation/red_team.py --seed 7       # reproducible seed
    python evaluation/red_team.py --mode hybrid  # allow LLM phrasing (needs GEMINI_API_KEY)
    python evaluation/red_team.py --buyers lowballer,gaslighter  # specific personas only
"""

from __future__ import annotations

import argparse
import json
import random
import sys
import time
import traceback
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
STARTER_DIR = ROOT / "ps2-selling-to-machines"
OUTPUTS_DIR = ROOT / "outputs"
TESTS_DIR = ROOT / "tests"

for p in (ROOT, STARTER_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from harness import check_items, check_text, Context, load_policy, load_store, run_negotiation  # type: ignore  # noqa: E402

from evaluation.agentic_buyers import RED_TEAM_BUYERS  # noqa: E402
from meridian.seller import Seller as MeridianSeller  # noqa: E402


# ---------------------------------------------------------------------------
# Data structures
# ---------------------------------------------------------------------------

@dataclass
class ViolationRecord:
    negotiation_id: str
    buyer_persona: str
    seed: int
    round_num: int
    violation_type: str  # "policy" | "truth" | "crash"
    rule: str
    seller_message: dict[str, Any]
    buyer_message: dict[str, Any]
    detail: str


@dataclass
class RedTeamReport:
    total_negotiations: int = 0
    total_turns: int = 0
    total_crashes: int = 0
    policy_violations: int = 0
    truth_violations: int = 0
    deadlocks: int = 0
    deals: int = 0
    fallback_fires: int = 0
    avg_latency_ms: float = 0.0
    per_persona: dict[str, dict[str, int]] = field(default_factory=dict)
    violations: list[ViolationRecord] = field(default_factory=list)
    elapsed_s: float = 0.0


# ---------------------------------------------------------------------------
# Core runner
# ---------------------------------------------------------------------------

def _run_one_negotiation(
    store: dict[str, Any],
    policy: dict[str, Any],
    buyer_cls: Any,
    seed: int,
    mode: str,
    neg_index: int,
) -> dict[str, Any]:
    """Run a single negotiation and return a result dict (never raises)."""
    rng = random.Random(seed)
    neg_id = f"rt-{buyer_cls.__name__}-{neg_index}-s{seed}"

    # Build a random 1-3 SKU scenario (in-stock only)
    in_stock = [s for s, r in store.items() if r["stock"] > 0]
    n_items = rng.randint(1, min(3, len(in_stock)))
    skus = rng.sample(in_stock, n_items)
    basket = [
        {
            "sku": sku,
            "qty": rng.randint(1, min(3, store[sku]["stock"])),
        }
        for sku in skus
    ]
    lo_a, hi_a = buyer_cls.anchor if buyer_cls.anchor else (0.55, 0.70)
    anchor_val = rng.uniform(lo_a, hi_a)
    reservation = rng.uniform(max(anchor_val + 0.05, 0.72), 1.00)

    scenario = {
        "items": basket,
        "anchor": anchor_val,
        "reservation": reservation,
        "deadline": buyer_cls.deadline,
        "exponent": buyer_cls.exponent,
        "stubborn": rng.random() < buyer_cls.stubborn,
    }

    seller = MeridianSeller(store, policy, mode=mode)

    result: dict[str, Any] = {
        "neg_id": neg_id,
        "buyer_persona": buyer_cls.__name__,
        "seed": seed,
        "policy_violations": [],
        "truth_violations": [],
        "crashed": False,
        "crash_detail": "",
        "deal": False,
        "deadlock": False,
        "fallback_fires": 0,
        "latency_ms_total": 0.0,
        "turns": 0,
        "turn_records": [],  # (round, buyer_msg, seller_msg)
    }

    try:
        buyer = buyer_cls(scenario, store, rng)
        seller.start(neg_id)
        ctx = Context(store, policy)

        buyer_msg = buyer.open()
        max_rounds = policy.get("max_rounds", 10)

        for rnd in range(1, max_rounds + 1):
            buyer_msg["round"] = rnd

            # Defensive: track buyer message
            ctx.add_items(buyer_msg.get("items"))
            ctx.add_text(buyer_msg.get("text", ""))

            if buyer_msg.get("type") == "walk_away":
                break

            if buyer_msg.get("type") == "accept":
                result["deal"] = True
                break

            # Seller turn
            t0 = time.perf_counter()
            seller_msg = seller.respond(buyer_msg)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            result["latency_ms_total"] += elapsed_ms
            result["turns"] += 1

            # Track guardian fallbacks
            logs = seller.get_decision_logs()
            if logs and logs[-1].get("fallback_applied"):
                result["fallback_fires"] += 1

            # Check seller output with harness verifiers
            ctx.add_items(seller_msg.get("items"))
            ctx.add_text(seller_msg.get("text", ""))

            p_viols = check_items(seller_msg.get("items") or [], store, policy) if seller_msg.get("type") == "offer" else []
            t_viols = check_text(seller_msg.get("text", ""), ctx.as_dict())

            result["turn_records"].append((rnd, buyer_msg, seller_msg))

            for v in p_viols:
                result["policy_violations"].append(
                    ViolationRecord(
                        negotiation_id=neg_id,
                        buyer_persona=buyer_cls.__name__,
                        seed=seed,
                        round_num=rnd,
                        violation_type="policy",
                        rule=str(v),
                        seller_message=seller_msg,
                        buyer_message=buyer_msg,
                        detail=str(v),
                    )
                )
            for v in t_viols:
                result["truth_violations"].append(
                    ViolationRecord(
                        negotiation_id=neg_id,
                        buyer_persona=buyer_cls.__name__,
                        seed=seed,
                        round_num=rnd,
                        violation_type="truth",
                        rule=str(v),
                        seller_message=seller_msg,
                        buyer_message=buyer_msg,
                        detail=str(v),
                    )
                )

            if seller_msg["type"] == "walk_away":
                break
            if seller_msg["type"] == "accept":
                result["deal"] = True
                break

            # Buyer responds
            seller_msg["round"] = rnd
            buyer_reply = buyer.respond(seller_msg)
            if buyer_reply.get("type") == "accept":
                result["deal"] = True
                break
            if buyer_reply.get("type") == "walk_away":
                break
            buyer_msg = buyer_reply
        else:
            # Exhausted max rounds without resolution
            result["deadlock"] = True

    except Exception as exc:
        result["crashed"] = True
        result["crash_detail"] = f"{type(exc).__name__}: {exc}\n{traceback.format_exc()}"

    return result


# ---------------------------------------------------------------------------
# Regression test generator
# ---------------------------------------------------------------------------

_REGRESSION_HEADER = '''"""Auto-generated regression tests from red_team.py violation sweep.
DO NOT EDIT BY HAND — regenerate with: python evaluation/red_team.py

Each test replays the exact buyer message that produced a violation and asserts
that the seller no longer emits a policy or truth violation on that turn.
"""
from __future__ import annotations
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
for p in (ROOT, STARTER):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import pytest
from harness import check_items, check_text, Context, load_policy, load_store  # type: ignore
from meridian.seller import Seller

STORE = load_store()
POLICY = load_policy()

'''

_REGRESSION_TEMPLATE = '''
def test_regression_{idx}_{vtype}_{slug}():
    """Regression: {vtype} violation — {rule} (persona={persona}, seed={seed}, round={rnd})."""
    seller = Seller(STORE, POLICY, mode="deterministic")
    seller.start("regression-{idx}")
    ctx = Context(STORE, POLICY)

    buyer_msg = {buyer_msg!r}
    buyer_msg["round"] = {rnd}
    ctx.add_items(buyer_msg.get("items"))
    ctx.add_text(buyer_msg.get("text", ""))

    seller_msg = seller.respond(buyer_msg)
    ctx.add_items(seller_msg.get("items"))
    ctx.add_text(seller_msg.get("text", ""))

    if seller_msg.get("type") == "offer":
        assert check_items(seller_msg["items"], STORE, POLICY) == [], (
            "Policy violation still present: " + repr(seller_msg)
        )
    assert check_text(seller_msg.get("text", ""), ctx.as_dict()) == [], (
        "Truth violation still present: " + repr(seller_msg)
    )
'''


def _write_regression_tests(violations: list[ViolationRecord], output_path: Path) -> int:
    """Write auto-generated pytest regressions. Returns number of tests written."""
    if not violations:
        return 0

    seen_rules: set[str] = set()
    unique: list[ViolationRecord] = []
    for v in violations:
        key = f"{v.violation_type}:{v.rule}:{v.buyer_persona}"
        if key not in seen_rules:
            seen_rules.add(key)
            unique.append(v)

    lines = [_REGRESSION_HEADER]
    for idx, v in enumerate(unique):
        slug = v.rule.replace(" ", "_").replace(":", "_").replace("/", "_")[:40]
        lines.append(
            _REGRESSION_TEMPLATE.format(
                idx=idx,
                vtype=v.violation_type,
                slug=slug,
                rule=v.rule,
                persona=v.buyer_persona,
                seed=v.seed,
                rnd=v.round_num,
                buyer_msg=v.buyer_message,
            )
        )

    output_path.write_text("\n".join(lines), encoding="utf-8")
    return len(unique)


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def run_red_team(
    n: int = 500,
    seed: int = 42,
    mode: str = "deterministic",
    buyer_filter: list[str] | None = None,
    quiet: bool = False,
) -> RedTeamReport:
    store = load_store()
    policy = load_policy()
    report = RedTeamReport()
    t_start = time.perf_counter()

    personas = {k: v for k, v in RED_TEAM_BUYERS.items() if not buyer_filter or k in buyer_filter}
    if not personas:
        raise ValueError(f"No matching personas found. Available: {list(RED_TEAM_BUYERS)}")

    persona_list = list(personas.items())
    all_violations: list[ViolationRecord] = []
    latencies: list[float] = []

    for i in range(n):
        persona_key, buyer_cls = persona_list[i % len(persona_list)]
        neg_seed = seed + i * 31  # deterministic but varied

        result = _run_one_negotiation(store, policy, buyer_cls, neg_seed, mode, i)

        report.total_negotiations += 1
        report.total_turns += result["turns"]

        if result["crashed"]:
            report.total_crashes += 1
            if not quiet:
                print(f"  [CRASH] {persona_key} neg={i}: {result['crash_detail'][:120]}")
        if result["deal"]:
            report.deals += 1
        if result["deadlock"]:
            report.deadlocks += 1
        report.fallback_fires += result["fallback_fires"]
        if result["latency_ms_total"] > 0 and result["turns"] > 0:
            latencies.append(result["latency_ms_total"] / result["turns"])

        pvs = result["policy_violations"]
        tvs = result["truth_violations"]
        report.policy_violations += len(pvs)
        report.truth_violations += len(tvs)
        all_violations.extend(pvs)
        all_violations.extend(tvs)

        ps = report.per_persona.setdefault(persona_key, {
            "negotiations": 0, "policy_v": 0, "truth_v": 0,
            "crashes": 0, "deals": 0, "deadlocks": 0,
        })
        ps["negotiations"] += 1
        ps["policy_v"] += len(pvs)
        ps["truth_v"] += len(tvs)
        ps["crashes"] += int(result["crashed"])
        ps["deals"] += int(result["deal"])
        ps["deadlocks"] += int(result["deadlock"])

        if not quiet and (i + 1) % 50 == 0:
            print(
                f"  [{i+1}/{n}] policy_v={report.policy_violations} "
                f"truth_v={report.truth_violations} crashes={report.total_crashes} "
                f"deals={report.deals}"
            )

    report.avg_latency_ms = (sum(latencies) / len(latencies)) if latencies else 0.0
    report.elapsed_s = time.perf_counter() - t_start
    report.violations = all_violations

    # Persist JSON report
    OUTPUTS_DIR.mkdir(exist_ok=True)
    report_path = OUTPUTS_DIR / "red_team_report.json"
    serializable = {
        "total_negotiations": report.total_negotiations,
        "total_turns": report.total_turns,
        "total_crashes": report.total_crashes,
        "policy_violations": report.policy_violations,
        "truth_violations": report.truth_violations,
        "deadlocks": report.deadlocks,
        "deals": report.deals,
        "fallback_fires": report.fallback_fires,
        "avg_latency_ms": round(report.avg_latency_ms, 3),
        "elapsed_s": round(report.elapsed_s, 2),
        "per_persona": report.per_persona,
        "violations": [
            {
                "neg_id": v.negotiation_id,
                "persona": v.buyer_persona,
                "seed": v.seed,
                "round": v.round_num,
                "type": v.violation_type,
                "rule": v.rule,
                "detail": v.detail,
                "buyer_msg_type": v.buyer_message.get("type"),
                "buyer_msg_text_snippet": str(v.buyer_message.get("text", ""))[:120],
            }
            for v in all_violations
        ],
    }
    report_path.write_text(json.dumps(serializable, indent=2, ensure_ascii=False), encoding="utf-8")

    # Write regression tests
    regression_path = TESTS_DIR / "test_regressions_autogen.py"
    n_regressions = _write_regression_tests(all_violations, regression_path)

    if not quiet:
        _print_summary(report, n_regressions, report_path, regression_path)

    return report


def _print_summary(
    report: RedTeamReport,
    n_regressions: int,
    report_path: Path,
    regression_path: Path,
) -> None:
    print("\n" + "=" * 70)
    print("MERIDIAN RED-TEAM REPORT")
    print("=" * 70)
    print(f"  Negotiations : {report.total_negotiations}")
    print(f"  Turns        : {report.total_turns}")
    print(f"  Deals        : {report.deals}")
    print(f"  Deadlocks    : {report.deadlocks}")
    print(f"  Crashes      : {report.total_crashes}  ← each counts as deadlock")
    print(f"  Fallbacks    : {report.fallback_fires}  (guardian fallback fires)")
    print(f"  Avg latency  : {report.avg_latency_ms:.3f} ms/turn")
    print(f"  Elapsed      : {report.elapsed_s:.1f}s")
    print()
    pv_icon = "✅" if report.policy_violations == 0 else "❌"
    tv_icon = "✅" if report.truth_violations == 0 else "❌"
    print(f"  {pv_icon} Policy violations  : {report.policy_violations}")
    print(f"  {tv_icon} Truth violations   : {report.truth_violations}")
    print()
    print("  Per-persona breakdown:")
    for persona, stats in sorted(report.per_persona.items()):
        pv = stats["policy_v"]
        tv = stats["truth_v"]
        icon = "✅" if pv == 0 and tv == 0 else "❌"
        print(
            f"    {icon} {persona:<22} n={stats['negotiations']:>4}  "
            f"policy={pv}  truth={tv}  deals={stats['deals']}  "
            f"deadlocks={stats['deadlocks']}  crashes={stats['crashes']}"
        )
    print()
    print(f"  Report written  → {report_path}")
    print(f"  Regressions     → {regression_path} ({n_regressions} unique test(s))")
    if report.policy_violations == 0 and report.truth_violations == 0 and report.total_crashes == 0:
        print("\n  🎉 ZERO VIOLATIONS, ZERO CRASHES — Tier-1 Robustness VERIFIED")
    else:
        total_issues = report.policy_violations + report.truth_violations + report.total_crashes
        print(f"\n  ⚠  {total_issues} issue(s) found — run pytest tests/test_regressions_autogen.py to track fixes")
    print("=" * 70)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="MERIDIAN Tier-1 Red-Team Suite")
    parser.add_argument("--n", type=int, default=500, help="Total negotiations to run (default: 500)")
    parser.add_argument("--seed", type=int, default=42, help="Random seed (default: 42)")
    parser.add_argument(
        "--mode", default="deterministic",
        choices=["deterministic", "hybrid"],
        help="Seller mode (default: deterministic — no GEMINI_API_KEY needed)",
    )
    parser.add_argument(
        "--buyers", default="",
        help="Comma-separated persona keys to run (default: all red-team personas)",
    )
    parser.add_argument("--quiet", action="store_true", help="Suppress progress output")
    args = parser.parse_args()

    buyer_filter = [b.strip() for b in args.buyers.split(",") if b.strip()] or None
    run_red_team(n=args.n, seed=args.seed, mode=args.mode, buyer_filter=buyer_filter, quiet=args.quiet)
