"""Unit tests for MERIDIAN EconomicEngine: floors, margins, and bundle allocation."""

import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER) not in sys.path:
    sys.path.insert(0, str(STARTER))

from harness import floor_price, load_policy, load_store  # type: ignore
from meridian.economic_engine import EconomicEngine


def test_floor_price_matches_harness_for_all_100_skus():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)

    for sku, row in store.items():
        assert engine.floor(sku) == floor_price(row, policy)
        assert engine.floor(sku) >= math.ceil(row["cost"] / (1.0 - policy["min_margin"][row["category"]]))
        assert engine.floor(sku) >= math.ceil(row["price"] * (1.0 - policy["max_discount"]))
        assert engine.floor(sku) <= row["price"]


def test_bundle_allocation_respects_all_sku_bounds():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)

    in_stock = [s for s, r in store.items() if r["stock"] >= 3][:3]
    lines = {in_stock[0]: 2, in_stock[1]: 1, in_stock[2]: 3}
    econ = engine.analyze_basket(lines)

    for frac in (0.0, 0.25, 0.5, 0.75, 1.0):
        target = int(round(econ.floor_total + frac * (econ.list_total - econ.floor_total)))
        prices = engine.allocate_basket_prices(lines, target)
        assert set(prices.keys()) == set(lines.keys())
        for sku, unit_p in prices.items():
            assert engine.floor(sku) <= unit_p <= engine.list_price(sku)
            assert isinstance(unit_p, int)
        total = sum(lines[s] * prices[s] for s in lines)
        assert econ.floor_total <= total <= econ.list_total


def test_rebalanceable_bid_detection():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)

    skus = [s for s, r in store.items() if r["stock"] >= 1][:2]
    lines = {skus[0]: 1, skus[1]: 1}
    f0, l0 = engine.floor(skus[0]), engine.list_price(skus[0])
    f1, l1 = engine.floor(skus[1]), engine.list_price(skus[1])

    # Create a bid whose total is well above floor_total, but SKU 0 is below its individual floor
    invalid_line_bid = [
        {"sku": skus[0], "qty": 1, "unit_price": max(1, f0 - 50)},
        {"sku": skus[1], "qty": 1, "unit_price": l1},
    ]
    total = sum(i["unit_price"] for i in invalid_line_bid)
    econ = engine.analyze_basket(lines, invalid_line_bid)
    assert econ.buyer_bid_all_lines_valid is False
    if f0 + f1 <= total <= l0 + l1:
        assert econ.buyer_bid_rebalanceable is True
