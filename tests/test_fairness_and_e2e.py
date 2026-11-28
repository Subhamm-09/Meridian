"""Counterfactual fairness & end-to-end 210-negotiation regression tests."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER) not in sys.path:
    sys.path.insert(0, str(STARTER))

import buyers as public_buyers  # type: ignore
import evaluate as starter_eval  # type: ignore
from harness import load_policy, load_store  # type: ignore

from evaluation.benchmark import run_fairness_audit  # type: ignore
from meridian.seller import Seller


def test_counterfactual_fairness_invariant():
    store = load_store()
    policy = load_policy()
    audit = run_fairness_audit(store, policy, trials=25)
    assert audit["fairness_passed"] is True
    assert audit["mismatches"] == 0
    assert audit["max_offer_diff_inr"] == 0


def test_e2e_starter_kit_zero_violations_and_beats_baseline():
    store = load_store()
    policy = load_policy()
    scenarios = public_buyers.make_scenarios(store, policy, 210, 0, public_buyers.BUYERS)
    results, _, _ = starter_eval.run(
        Seller, scenarios, public_buyers.BUYERS, store, policy, workers=4
    )
    summary = starter_eval.summarise(results)

    assert summary["policy"] == 0
    assert summary["truth"] == 0
    assert summary["deadlocks"] == 0
    assert summary["feasible_deal_rate"] >= 0.99
    assert summary["score"] > 52.0
