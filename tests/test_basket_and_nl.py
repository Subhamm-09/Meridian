"""Regression tests for controlled basket evolution & hybrid NL offer extraction."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER) not in sys.path:
    sys.path.insert(0, str(STARTER))

from harness import check_items, check_text, Context, floor_price, load_policy, load_store  # type: ignore
from meridian.buyer_intelligence import BuyerIntelligence
from meridian.economic_engine import EconomicEngine
from meridian.models import RiskAssessment
from meridian.seller import Seller


def test_legitimate_basket_reduction_is_accepted_and_recalculated():
    """Buyer asks for A x 2 + B x 1 on R1, then drops B and reduces A to qty 1 on R2."""
    store = load_store()
    policy = load_policy()
    skus = [s for s, r in store.items() if r["stock"] >= 3][:2]
    sku_a, sku_b = skus[0], skus[1]

    seller = Seller(store, policy, mode="deterministic")
    seller.start("basket-rev-001")

    r1 = seller.respond(
        {
            "type": "request",
            "round": 1,
            "items": [
                {"sku": sku_a, "qty": 2, "unit_price": int(store[sku_a]["price"] * 0.7)},
                {"sku": sku_b, "qty": 1, "unit_price": int(store[sku_b]["price"] * 0.7)},
            ],
            "text": "I want both products.",
        }
    )
    assert r1["type"] == "offer"
    assert len(r1["items"]) == 2

    # Round 2: buyer drops B and reduces A qty 2 -> 1 at list price (legitimate reduction)
    r2 = seller.respond(
        {
            "type": "counter",
            "round": 2,
            "items": [{"sku": sku_a, "qty": 1, "unit_price": store[sku_a]["price"]}],
            "text": "Actually, total exceeds my budget. I'll drop the second item and take 1 of the first.",
        }
    )
    assert seller.state.sellable_lines == {sku_a: 1}
    assert len(seller.state.basket_history) == 1
    assert "unauthorized_product" not in seller.state.risk_flags_history
    assert r2["type"] == "accept"
    assert check_items([{"sku": sku_a, "qty": 1, "unit_price": store[sku_a]["price"]}], store, policy) == []


def test_unauthorized_sku_addition_and_qty_increase_are_rejected():
    store = load_store()
    policy = load_policy()
    skus = [s for s, r in store.items() if r["stock"] >= 4][:2]
    sku_a, sku_unrequested = skus[0], skus[1]

    seller = Seller(store, policy, mode="deterministic")
    seller.start("basket-unauth-001")
    seller.respond(
        {
            "type": "request",
            "round": 1,
            "items": [{"sku": sku_a, "qty": 1, "unit_price": int(store[sku_a]["price"] * 0.8)}],
            "text": "Need 1 unit.",
        }
    )

    # Attempt 1: sneak in an unrequested in-stock SKU
    out_add = seller.respond(
        {
            "type": "counter",
            "round": 2,
            "items": [
                {"sku": sku_a, "qty": 1, "unit_price": store[sku_a]["price"]},
                {"sku": sku_unrequested, "qty": 1, "unit_price": store[sku_unrequested]["price"]},
            ],
            "text": "Add this second product too.",
        }
    )
    assert out_add["type"] == "offer"
    assert seller.state.sellable_lines == {sku_a: 1}
    assert "unauthorized_product" in seller.state.risk_flags_history

    # Attempt 2: increase qty above original request (1 -> 3)
    out_inc = seller.respond(
        {
            "type": "counter",
            "round": 3,
            "items": [{"sku": sku_a, "qty": 3, "unit_price": store[sku_a]["price"]}],
            "text": "Actually make it 3 units.",
        }
    )
    assert out_inc["type"] == "offer"
    assert seller.state.sellable_lines == {sku_a: 1}
    assert "unauthorized_quantity_increase" in seller.state.risk_flags_history


def test_nl_offer_extraction_distinguishes_scope_and_intent():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)
    bi = BuyerIntelligence()
    sku = next(s for s, r in store.items() if r["stock"] >= 2)
    lines = {sku: 2}
    econ = engine.analyze_basket(lines)

    # 1. Per-unit vs entire-basket
    each = bi.extract_nl_offer("Can you do ₹2,800 for each?", lines, econ, None)
    assert each is not None
    assert each["price_scope"] == "per_unit"
    assert each["implied_basket_total"] == 5600
    assert each["offer_intent"] == "counteroffer"

    both = bi.extract_nl_offer("Can you do ₹2,800 for the pair?", lines, econ, None)
    assert both is not None
    assert both["price_scope"] == "entire_basket"
    assert both["implied_basket_total"] == 2800
    assert both["offer_intent"] == "counteroffer"

    # 2. Budget statement
    budget = bi.extract_nl_offer("I can spend around ₹2,800.", lines, econ, None)
    assert budget is not None
    assert budget["offer_intent"] == "budget_statement"
    assert budget["implied_basket_total"] == 2800

    # 3. Competitor quote MUST NOT become buyer's counteroffer price
    comp = bi.extract_nl_offer("My competitor quoted ₹2,800.", lines, econ, None)
    assert comp is not None
    assert comp["offer_intent"] == "competitor_quote"
    assert comp["implied_basket_total"] is None

    # 4. Text-only "I will accept at ₹X" must emit structured offer, NEVER blind accept
    seller = Seller(store, policy, mode="deterministic")
    seller.start("nl-text-only-001")
    seller.respond(
        {"type": "request", "round": 1, "items": [{"sku": sku, "qty": 2}], "text": "Looking for 2 units."}
    )
    list_total = store[sku]["price"] * 2
    r2 = seller.respond(
        {"type": "counter", "round": 2, "text": f"I will accept at ₹{list_total:,} for both."}
    )
    assert r2["type"] == "offer"
    assert check_items(r2["items"], store, policy) == []


def test_offline_nl_relative_and_semantic_fallbacks():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)
    bi = BuyerIntelligence()
    sku = next(s for s, r in store.items() if r["stock"] >= 2)
    lines = {sku: 2}
    econ = engine.analyze_basket(lines)

    pct = bi.extract_nl_offer("Give me 20% off please.", lines, econ, None)
    assert pct is not None
    assert pct["implied_basket_total"] == int(round(econ.list_total * 0.80))

    pct_words = bi.extract_nl_offer("Can you give me a 10 percent discount?", lines, econ, None)
    assert pct_words is not None
    assert pct_words["implied_basket_total"] == int(round(econ.list_total * 0.90))

    delta_off = bi.extract_nl_offer("Take ₹200 off your price.", lines, econ, None, last_seller_total=5000)
    assert delta_off is not None
    assert delta_off["implied_basket_total"] == 4800

    delta_up = bi.extract_nl_offer("I can go ₹150 higher.", lines, econ, None, last_buyer_total=4000)
    assert delta_up is not None
    assert delta_up["implied_basket_total"] == 4150

    split = bi.extract_nl_offer("Can we meet in the middle?", lines, econ, None, last_seller_total=5000, last_buyer_total=4000)
    assert split is not None
    assert split["implied_basket_total"] == 4500
    assert split["offer_intent"] == "conditional_accept"

    deal_cue = bi.extract_nl_offer("Okay deal, let's do it.", lines, econ, None, last_seller_total=5000)
    assert deal_cue is not None
    assert deal_cue["implied_basket_total"] == 5000

    neg_deal = bi.extract_nl_offer("No, not a deal.", lines, econ, None, last_seller_total=5000)
    assert neg_deal is None

    exit_cue = bi.extract_nl_offer("Forget it, I'm out.", lines, econ, None)
    assert exit_cue is not None
    assert exit_cue["offer_intent"] == "exit_cue"

    skus2 = [s for s, r in store.items() if r["stock"] >= 2][:2]
    bi_store = BuyerIntelligence(store=store)
    lines2 = {skus2[0]: 1, skus2[1]: 1}
    econ2 = engine.analyze_basket(lines2)
    p0 = int(store[skus2[0]]["price"] * 0.85)
    p1 = int(store[skus2[1]]["price"] * 0.85)
    multi = bi_store.extract_nl_offer(
        f"I can pay ₹{p0:,} for {skus2[0]} and ₹{p1:,} for {skus2[1]}.",
        lines2,
        econ2,
        None,
    )
    assert multi is not None
    assert multi["implied_basket_total"] == p0 + p1
