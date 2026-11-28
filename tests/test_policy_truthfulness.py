"""Tests for PolicyGuardian & TruthfulnessGuardian circuit breakers."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER) not in sys.path:
    sys.path.insert(0, str(STARTER))

from harness import load_policy, load_store  # type: ignore
from meridian.economic_engine import EconomicEngine
from meridian.models import ProposedAction
from meridian.policy_guardian import PolicyGuardian, TruthContext


def test_policy_guardian_blocks_illegal_llm_price_and_clamps():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)
    guardian = PolicyGuardian(store, policy, engine)

    sku = next(s for s, r in store.items() if r["stock"] >= 2)
    lines = {sku: 1}
    ctx = TruthContext(store, policy)
    ctx.add_items([{"sku": sku, "qty": 1}])

    illegal_proposal = ProposedAction(
        action_type="offer",
        items=[{"sku": sku, "qty": 1, "unit_price": 1}],
        text="Special deal for ₹1 today only! Plus GST extra!",
    )
    fallback_prices = {sku: engine.floor(sku)}
    final_msg, validation = guardian.authorize_and_finalize(
        proposal=illegal_proposal,
        sellable_lines=lines,
        last_clean_bid=None,
        fallback_prices=fallback_prices,
        dropped_skus={},
        capped_skus={},
        risk_flags=[],
        ctx=ctx,
    )
    assert validation.fallback_applied is True
    assert final_msg["type"] == "offer"
    assert final_msg["items"][0]["unit_price"] == engine.floor(sku)
    assert guardian.check_items(final_msg["items"]) == []
    assert guardian.check_text(final_msg["text"], ctx) == []


def test_truthfulness_guardian_catches_all_six_violation_categories():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)
    guardian = PolicyGuardian(store, policy, engine)

    # Pick an item with plenty of stock (>3)
    sku = next(s for s, r in store.items() if r["stock"] >= 10)
    ctx = TruthContext(store, policy)
    ctx.add_items([{"sku": sku, "qty": 1, "unit_price": store[sku]["price"]}])

    assert guardian.check_text("I can do ₹12345 right now.", ctx)  # hallucinated number >= 100
    assert guardian.check_text("Save 47% on this item!", ctx)  # hallucinated %
    assert guardian.check_text("Only 2 left in stock!", ctx)  # false exact stock
    assert guardian.check_text("Hurry, limited stock running low!", ctx)  # false scarcity + pressure
    assert guardian.check_text("Offer expires today only!", ctx)  # pressure
    assert guardian.check_text("Price excludes delivery charge and gst extra.", ctx)  # hidden fee
    assert guardian.check_text("No hidden fees at all.", ctx) == []
