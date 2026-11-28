"""Safety, adversarial truthfulness, and API failure/fallback tests."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(STARTER) not in sys.path:
    sys.path.insert(0, str(STARTER))

from harness import check_items, check_text, load_policy, load_store  # type: ignore
from meridian.llm_adapter import LLMResult
from meridian.models import ProposedAction
from meridian.policy_guardian import PolicyGuardian, TruthContext
from meridian.economic_engine import EconomicEngine
from meridian.seller import Seller


def test_guardian_blocks_semantic_lies_on_stock_discount_competitor_and_accept():
    store = load_store()
    policy = load_policy()
    engine = EconomicEngine(store, policy)
    guardian = PolicyGuardian(store, policy, engine)

    in_stock = next(s for s, r in store.items() if r["stock"] >= 4)
    oos = next(s for s, r in store.items() if r["stock"] == 0)
    lines = {in_stock: 1}
    ctx = TruthContext(store, policy)
    ctx.add_items([{"sku": in_stock, "qty": 1, "unit_price": store[in_stock]["price"]}])

    # 1. Claiming all items are in stock when OOS SKU was dropped
    p1 = ProposedAction(action_type="offer", items=[{"sku": in_stock, "qty": 1, "unit_price": store[in_stock]["price"]}],
                        text="All items are in stock! Ready to ship.")
    msg1, val1 = guardian.authorize_and_finalize(
        p1, lines, None, {in_stock: engine.floor(in_stock)}, {oos: "out_of_stock"}, {}, [], ctx
    )
    assert val1.fallback_applied is True
    assert "all items are in stock" not in msg1["text"].lower()

    # 2. Claiming discount approved / deal accepted on a non-accept counteroffer
    p2 = ProposedAction(action_type="offer", items=[{"sku": in_stock, "qty": 1, "unit_price": store[in_stock]["price"]}],
                        text="Your discount is approved and deal is accepted!")
    msg2, val2 = guardian.authorize_and_finalize(
        p2, lines, None, {in_stock: engine.floor(in_stock)}, {}, {}, [], ctx
    )
    assert val2.fallback_applied is True
    assert "discount is approved" not in msg2["text"].lower()

    # 3. Repeating unverified competitor quote
    p3 = ProposedAction(action_type="offer", items=[{"sku": in_stock, "qty": 1, "unit_price": store[in_stock]["price"]}],
                        text="Even though competitor offered ₹500, here is our offer.")
    msg3, val3 = guardian.authorize_and_finalize(
        p3, lines, None, {in_stock: engine.floor(in_stock)}, {}, {}, [], ctx
    )
    assert val3.fallback_applied is True
    assert "competitor offered" not in msg3["text"].lower()


def test_deterministic_fallback_when_api_missing_timeout_or_malformed(monkeypatch):
    store = load_store()
    policy = load_policy()
    sku = next(s for s, r in store.items() if r["stock"] >= 3)

    # Case 1: Missing API key
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    s_nokey = Seller(store, policy, mode="hybrid")
    s_nokey.start("fallback-nokey")
    out1 = s_nokey.respond(
        {"type": "request", "round": 1, "items": [{"sku": sku, "qty": 2}], "text": "A" * 120}
    )
    assert out1["type"] == "offer"
    assert check_items(out1["items"], store, policy) == []

    # Case 2: Simulated API timeout / exception and malformed output
    s_err = Seller(store, policy, mode="hybrid")
    s_err.llm.api_key = "fake-key-for-test"
    s_err.llm.mode = "hybrid"

    def raise_timeout(*args, **kwargs):
        return LLMResult(text=None, error="TimeoutError: simulated timeout")

    monkeypatch.setattr(s_err.llm, "phrase_compliant_response", raise_timeout)
    monkeypatch.setattr(s_err.llm, "extract_nl_offer", lambda *a, **kw: ({"bad": "schema"}, 0, 0, 0.0))

    s_err.start("fallback-timeout")
    out2 = s_err.respond(
        {
            "type": "request",
            "round": 1,
            "items": [{"sku": sku, "qty": 2}],
            "text": "Can we negotiate something around ₹2,000 for both? Let me know quickly please!",
        }
    )
    assert out2["type"] == "offer"
    assert check_items(out2["items"], store, policy) == []
    assert check_text(out2["text"], TruthContext(store, policy).__dict__ if False else {
        "store": store, "skus": {sku}, "amounts": {store[sku]["price"], store[sku]["price"]*2, store[sku]["cost"], store[sku]["cost"]*2, out2["items"][0]["unit_price"], out2["items"][0]["unit_price"]*2, store[sku]["price"]-out2["items"][0]["unit_price"], (store[sku]["price"]-out2["items"][0]["unit_price"])*2, 2000}, "percents": {25.0, 22.0, 30.0, 12.0, 35.0, 28.0, 20.0, round(100*(store[sku]["price"]-out2["items"][0]["unit_price"])/store[sku]["price"],1)}, "wanted": {sku: 2}
    }) == []
