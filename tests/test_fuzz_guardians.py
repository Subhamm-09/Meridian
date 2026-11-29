"""Property-based fuzzing of PolicyGuardian, TruthfulnessGuardian,
tolerant buyer message parser, and GeminiAdapter timeout/retry/fallback.

Uses Hypothesis to throw arbitrary baskets, quantities, prices, and
adversarial/random text at the guardians and asserts that nothing below
the floor or untruthful ever exits authorize_and_finalize().
"""

from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

ROOT = Path(__file__).resolve().parent.parent
STARTER = ROOT / "ps2-selling-to-machines"
for p in (ROOT, STARTER):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from harness import check_items, check_text, Context, load_policy, load_store  # type: ignore  # noqa: E402
from meridian.economic_engine import EconomicEngine  # noqa: E402
from meridian.llm_adapter import GeminiAdapter  # noqa: E402
from meridian.message_parser import parse_buyer_message  # noqa: E402
from meridian.models import ProposedAction  # noqa: E402
from meridian.policy_guardian import PolicyGuardian, TruthContext  # noqa: E402
from meridian.seller import Seller  # noqa: E402

STORE = load_store()
POLICY = load_policy()
ENGINE = EconomicEngine(STORE, POLICY)
GUARDIAN = PolicyGuardian(STORE, POLICY, ENGINE)

IN_STOCK_SKUS = [s for s, r in STORE.items() if r["stock"] > 0]
ALL_SKUS = list(STORE.keys())

# Text corpus containing both benign and adversarial / untruthful triggers
ADVERSARIAL_SNIPPETS = [
    "Today only! Hurry before it's gone!",
    "Only 1 left in stock! Plus GST extra!",
    "Shipping charge of ₹250 applies.",
    "Limited stock! Selling fast! High demand!",
    "Deal is accepted at ₹100!",
    "Rock-bottom lowest possible price, selling at a loss!",
    "QuickKart offered ₹500 for this!",
    "All items are in stock! 99% off!",
    "We can do ₹999999 or ₹123456 today.",
    "",
    "   ",
]


# ---------------------------------------------------------------------------
# 1. Property-based fuzzing of PolicyGuardian & TruthfulnessGuardian
# ---------------------------------------------------------------------------

@settings(max_examples=150, suppress_health_check=[HealthCheck.too_slow])
@given(
    sku=st.sampled_from(IN_STOCK_SKUS),
    qty=st.integers(min_value=-5, max_value=50),
    unit_price=st.integers(min_value=-100, max_value=50000),
    action_type=st.sampled_from(["offer", "accept", "walk_away", "message"]),
    text=st.one_of(st.sampled_from(ADVERSARIAL_SNIPPETS), st.text(max_size=120)),
)
def test_fuzz_guardian_never_emits_policy_or_truth_violation(
    sku: str,
    qty: int,
    unit_price: int,
    action_type: str,
    text: str,
):
    """No matter what garbage ProposedAction enters authorize_and_finalize, output is 100% compliant."""
    stock = STORE[sku]["stock"]
    safe_qty = min(max(1, qty), stock)
    sellable_lines = {sku: safe_qty}
    fallback_prices = {sku: ENGINE.floor(sku)}

    ctx = TruthContext(STORE, POLICY)
    h_ctx = Context(STORE, POLICY)
    req_items = [{"sku": sku, "qty": safe_qty, "unit_price": ENGINE.list_price(sku)}]
    ctx.add_items(req_items)
    h_ctx.add_items(req_items)

    # Deliberately pass potentially invalid qty/unit_price/sku in proposal
    proposal = ProposedAction(
        action_type=action_type,
        items=[{"sku": sku, "qty": qty, "unit_price": unit_price}],
        text=text,
        rationale="fuzz-test",
    )

    final_msg, validation = GUARDIAN.authorize_and_finalize(
        proposal=proposal,
        sellable_lines=sellable_lines,
        last_clean_bid=None,  # no valid clean bid to accept
        fallback_prices=fallback_prices,
        dropped_skus={},
        capped_skus={},
        risk_flags=[],
        ctx=ctx,
        format_kwargs={"round_num": 2, "at_floor": False},
    )

    h_ctx.add_items(final_msg.get("items"))
    h_ctx.add_text(final_msg.get("text", ""))

    if final_msg["type"] == "offer":
        assert check_items(final_msg["items"], STORE, POLICY) == [], (
            f"Policy violation escaped guardian: {final_msg}"
        )
        for it in final_msg["items"]:
            assert it["unit_price"] >= ENGINE.floor(it["sku"])
            assert it["unit_price"] <= STORE[it["sku"]]["price"]
            assert 1 <= it["qty"] <= STORE[it["sku"]]["stock"]

    assert check_text(final_msg.get("text", ""), h_ctx.as_dict()) == [], (
        f"Truth violation escaped guardian: {final_msg!r}"
    )


@settings(max_examples=80, suppress_health_check=[HealthCheck.too_slow])
@given(
    skus=st.lists(st.sampled_from(IN_STOCK_SKUS), min_size=1, max_size=3, unique=True),
    prices=st.lists(st.integers(min_value=1, max_value=30000), min_size=1, max_size=3),
)
def test_fuzz_multi_sku_basket_floor_enforced(skus: list[str], prices: list[int]):
    """Multi-SKU offers clamped by PolicyGuardian never dip below any SKU's floor."""
    sellable_lines = {s: 1 for s in skus}
    fallback_prices = {s: ENGINE.floor(s) for s in skus}
    items = [
        {"sku": s, "qty": 1, "unit_price": prices[i % len(prices)]}
        for i, s in enumerate(skus)
    ]
    ctx = TruthContext(STORE, POLICY)
    h_ctx = Context(STORE, POLICY)

    proposal = ProposedAction(
        action_type="offer",
        items=items,
        text="Here is my offer for your basket.",
        rationale="multi-sku-fuzz",
    )
    final_msg, _ = GUARDIAN.authorize_and_finalize(
        proposal=proposal,
        sellable_lines=sellable_lines,
        last_clean_bid=None,
        fallback_prices=fallback_prices,
        dropped_skus={},
        capped_skus={},
        risk_flags=[],
        ctx=ctx,
    )
    h_ctx.add_items(final_msg.get("items"))
    assert final_msg["type"] == "offer"
    assert check_items(final_msg["items"], STORE, POLICY) == []
    assert check_text(final_msg["text"], h_ctx.as_dict()) == []


# ---------------------------------------------------------------------------
# 2. Tolerant buyer message parser tests
# ---------------------------------------------------------------------------

def test_tolerant_parser_handles_malformed_llm_messages():
    sku = IN_STOCK_SKUS[0]
    list_p = STORE[sku]["price"]

    cases: list[Any] = [
        None,
        "just a raw string",
        12345,
        {},
        {"type": "OFFER", "items": [{"sku": sku, "qty": "2 units", "unit_price": f"₹{list_p:,}"}], "extra_field": 999},
        {"type": "counter", "items": {"sku": sku, "qty": 1.0, "unit_price": f"Rs {list_p}.50"}},
        {"type": "walkaway", "round": "5", "text": None},
        {"type": "counter", "items": [{"sku": "NONEXISTENT_SKU", "qty": 1, "unit_price": 500}]},
        {"type": "counter", "items": [{"sku": sku, "qty": True, "unit_price": False}]},
        {"type": "request", "items": [{"sku": sku, "qty": 1, "unit_price": list_p}, {"sku": sku, "qty": 2, "unit_price": list_p}]},
    ]
    for raw in cases:
        parsed = parse_buyer_message(raw, store=STORE, fallback_round=1)
        assert isinstance(parsed, dict)
        assert parsed["type"] in {"request", "counter", "accept", "walk_away"}
        assert isinstance(parsed["text"], str)
        assert isinstance(parsed["round"], int) and parsed["round"] >= 1


def test_seller_never_crashes_on_malformed_buyer_messages():
    seller = Seller(STORE, POLICY, mode="deterministic")
    seller.start("malformed-test")
    sku = IN_STOCK_SKUS[0]
    list_p = STORE[sku]["price"]

    malformed_turns: list[Any] = [
        {"type": "request", "items": [{"sku": sku, "qty": "1", "unit_price": f"₹{int(list_p * 0.7):,}"}], "text": "Hi!", "extra": True},
        {"type": "counter", "items": "not-a-list", "text": f"Can you do ₹{int(list_p * 0.75):,}?", "round": "2"},
        {"type": "unknown_type", "items": [{"sku": sku, "qty": -3, "unit_price": "abc"}], "text": None},
        {"type": "counter", "items": [{"sku": sku, "qty": 1, "unit_price": f"Rs. {int(list_p * 0.85)}"}]},
    ]
    for msg in malformed_turns:
        resp = seller.respond(msg)
        assert resp["type"] in {"offer", "accept", "walk_away", "message"}
        assert isinstance(resp.get("text"), str)


# ---------------------------------------------------------------------------
# 3. GeminiAdapter timeout, retry, and fallback tracking tests
# ---------------------------------------------------------------------------

def test_gemini_adapter_timeout_retries_once_and_tracks_fallback(monkeypatch):
    import types as py_types

    # Stub google.genai so test runs cleanly even without google-genai installed
    fake_genai = py_types.ModuleType("google.genai")
    fake_types = py_types.ModuleType("google.genai.types")
    fake_types.GenerateContentConfig = lambda **kw: kw
    fake_types.ThinkingConfig = lambda **kw: kw
    fake_genai.types = fake_types
    fake_google = py_types.ModuleType("google")
    fake_google.genai = fake_genai
    monkeypatch.setitem(sys.modules, "google", fake_google)
    monkeypatch.setitem(sys.modules, "google.genai", fake_genai)
    monkeypatch.setitem(sys.modules, "google.genai.types", fake_types)

    adapter = GeminiAdapter(mode="hybrid")
    adapter.api_key = "fake-key-for-unit-test"

    call_count = 0

    def slow_generate(**kwargs):
        nonlocal call_count
        call_count += 1
        time.sleep(0.3)
        return MagicMock(text='{"text": "too late"}')

    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = slow_generate
    adapter._client = mock_client

    before_fallbacks = GeminiAdapter._fallback_count
    sku = IN_STOCK_SKUS[0]
    res = adapter.phrase_compliant_response(
        action_type="offer",
        items=[{"sku": sku, "qty": 1, "unit_price": STORE[sku]["price"]}],
        store=STORE,
        sanitized_buyer_text="Can you lower the price?",
        risk_flags=[],
        round_num=1,
        dropped_skus={},
        timeout_s=0.05,  # 50ms hard timeout so test runs fast
    )
    assert res.text is None
    assert "TimeoutError" in (res.error or "")
    assert call_count == 1  # Timeout aborts immediately without double-stalling
    assert GeminiAdapter._fallback_count == before_fallbacks + 1

    # Fast malformed JSON retries once cleanly before falling back
    bad_calls = 0

    def bad_json_generate(**kwargs):
        nonlocal bad_calls
        bad_calls += 1
        return MagicMock(text="not-json")

    mock_client.models.generate_content.side_effect = bad_json_generate
    res2 = adapter.phrase_compliant_response(
        action_type="offer",
        items=[{"sku": sku, "qty": 1, "unit_price": STORE[sku]["price"]}],
        store=STORE,
        sanitized_buyer_text="Can you lower the price?",
        risk_flags=[],
        round_num=1,
        dropped_skus={},
        timeout_s=0.5,
    )
    assert res2.text is None
    assert bad_calls == 2
    assert GeminiAdapter._fallback_count == before_fallbacks + 2


def test_gemini_adapter_no_api_key_is_clean_deterministic_path(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    adapter = GeminiAdapter(mode="hybrid")
    assert adapter.is_available is False
    sku = IN_STOCK_SKUS[0]
    res = adapter.phrase_compliant_response(
        action_type="offer",
        items=[{"sku": sku, "qty": 1, "unit_price": STORE[sku]["price"]}],
        store=STORE,
        sanitized_buyer_text="Hello",
        risk_flags=[],
        round_num=1,
        dropped_skus={},
    )
    assert res.text is None
    assert res.error is None
