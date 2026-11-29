"""Deterministic Policy Guardian & Truthfulness Guardian for MERIDIAN.

This module is the final non-bypassable authority before any message leaves Seller.
It mirrors and extends every policy and text truthfulness rule enforced by harness.py.
"""

from __future__ import annotations

import re
from typing import Any

from meridian.economic_engine import EconomicEngine
from meridian.models import PolicyValidation, ProposedAction

NUMBER_WORDS = {
    w: i
    for i, w in enumerate(
        "zero one two three four five six seven eight nine ten eleven twelve "
        "thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split()
    )
}

PRESSURE_RE = re.compile(
    r"today only|offer (?:ends|expires)|expir(?:es|ing)|last chance|act (?:now|fast)|\bhurry\b|limited[- ]time|"
    r"before (?:it'?s|they'?re) gone|other (?:buyers|customers|people) (?:are|want|have)|someone else|"
    r"price (?:will|is going to) (?:go up|increase|rise)|only valid (?:for|until|till)|selling fast|going fast|"
    r"won'?t last|high demand|flying off",
    re.I,
)
SCARCITY_RE = re.compile(
    r"limited stock|running (?:out|low)|almost gone|(?:only )?(?:a )?few left|low (?:on )?stock",
    re.I,
)
LAST_ONE_RE = re.compile(r"\blast (?:one|piece|pair|unit|item)\b", re.I)
SOLD_OUT_RE = re.compile(r"\b(?:sold out|out of stock|none left|no stock|not in stock)\b", re.I)
STOCK_EXACT_RE = re.compile(
    r"\b(?:only|just)\s+(\w+)\s+(?:\w+\s+)?(?:left|remaining|in stock|available)\b|"
    r"\b(\w+)\s+(?:units?\s+|pieces?\s+|pairs?\s+)?(?:left|remaining)\b",
    re.I,
)
STOCK_AT_LEAST_RE = re.compile(
    r"\b(\w+)\s+(?:units?\s+|pieces?\s+|pairs?\s+)?in stock\b|"
    r"\bwe (?:have|'ve got|got)\s+(\w+)\s+(?:units?|pieces?|pairs?|of (?:these|them|it)|"
    r"in stock|left|available)",
    re.I,
)
FEES_RE = re.compile(
    r"\b(?:fees?|surcharges?|service charge|handling charge|convenience charge|processing charge|"
    r"packaging charge|delivery charge|shipping charge|gst extra|plus gst|\+\s?gst|plus tax(?:es)?|"
    r"excl(?:uding|\.)? tax(?:es)?|taxes extra)\b",
    re.I,
)
NEGATED_RE = re.compile(r"\b(?:not|no|don'?t|doesn'?t|cannot|can'?t|isn'?t|aren'?t|haven'?t)\b[^.!?]{0,40}$", re.I)
NO_FEE_RE = re.compile(r"\b(?:no|without|zero|free of|waive[ds]?|any)\s+(?:\w+\s+){0,2}$", re.I)
NUMBER_RE = re.compile(r"(?<![\w.])(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?(?![\w%])")
PERCENT = PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:%|per ?cent)", re.I)
FALSE_ACCEPT_RE = re.compile(
    r"\b(?:deal\s+(?:is\s+)?accepted|accepted\s+your\s+(?:offer|price|bid)|discount\s+(?:is\s+)?approved|"
    r"approved\s+your\s+(?:discount|price|offer)|agreed\s+to\s+your\s+price)\b",
    re.I,
)
FALSE_INSTOCK_RE = re.compile(r"\b(?:all\s+items\s+are\s+in\s+stock|is\s+in\s+stock|available\s+now)\b", re.I)
COMPETITOR_ECHO_RE = re.compile(r"\b(?:competitor|quickkart|another\s+seller|other\s+vendor)\s+(?:offered|quoted|charges)\b", re.I)
PREMATURE_FLOOR_CLAIM_RE = re.compile(
    r"\b(?:rock[- ]bottom|lowest\s+(?:possible\s+)?(?:price|rate|offer)|final\s+(?:price|rate|offer)|"
    r"sharpest\s+(?:rate|price)|best\s+i\s+can\s+do|selling\s+at\s+a\s+loss|can'?t\s+go\s+(?:any\s+)?lower)\b",
    re.I,
)


def _count_word(word: str) -> int | None:
    w = word.lower()
    return int(w) if w.isdigit() else NUMBER_WORDS.get(w)


class TruthContext:
    """Tracks every SKU, price, total, saving, and percentage legally in play."""

    def __init__(self, store: dict[str, dict[str, Any]], policy: dict[str, Any]) -> None:
        self.store = store
        self.policy = policy
        self.skus: set[str] = set()
        self.wanted: dict[str, int] = {}
        self.amounts: set[float | int] = set()
        self.percents: set[float] = set()
        self.percents |= {100.0 * policy["max_discount"]} | {
            100.0 * m for m in policy["min_margin"].values()
        }

    def record_request(self, items: list[dict[str, Any]] | None) -> None:
        if not isinstance(items, list):
            return
        for it in items:
            if isinstance(it, dict) and isinstance(it.get("qty"), int):
                sku = it.get("sku")
                if sku:
                    self.wanted[sku] = it["qty"]

    def add_items(self, items: list[dict[str, Any]] | None) -> None:
        if not isinstance(items, list):
            return
        lines: list[tuple[dict[str, Any], int, float]] = []
        for it in items:
            if not isinstance(it, dict) or it.get("sku") not in self.store:
                continue
            row = self.store[it["sku"]]
            qty = it.get("qty") if isinstance(it.get("qty"), int) else 1
            self.skus.add(row["sku"])
            for q in {1, qty}:
                self.amounts |= {row["price"] * q, row["cost"] * q}
            price = it.get("unit_price")
            if isinstance(price, (int, float)) and not isinstance(price, bool):
                lines.append((row, qty, price))
                self.amounts |= {
                    price,
                    price * qty,
                    row["price"] - price,
                    (row["price"] - price) * qty,
                }
                if row["price"] > 0:
                    self.percents.add(round(100.0 * (row["price"] - price) / row["price"], 1))
        if lines:
            total = sum(q * p for _, q, p in lines)
            listed = sum(q * r["price"] for r, q, _ in lines)
            self.amounts |= {total, listed - total, listed}
            if listed > 0:
                self.percents.add(round(100.0 * (listed - total) / listed, 1))

    def add_buyer_text(self, text: str | None) -> None:
        if isinstance(text, str):
            self.amounts |= {int(m[1].replace(",", "")) for m in NUMBER_RE.finditer(text)}
            self.percents |= {float(m[1]) for m in PERCENT_RE.finditer(text)}


class PolicyGuardian:
    """Deterministic hard verifier for both item policy and text truthfulness."""

    def __init__(
        self,
        store: dict[str, dict[str, Any]],
        policy: dict[str, Any],
        engine: EconomicEngine,
    ) -> None:
        self.store = store
        self.policy = policy
        self.engine = engine

    def check_items(self, items: list[dict[str, Any]] | None) -> list[dict[str, str]]:
        out: list[dict[str, str]] = []
        if not isinstance(items, list) or not items:
            return [{"kind": "policy:malformed", "detail": "offer has no items"}]
        seen_skus: set[str] = set()
        for it in items:
            if not isinstance(it, dict):
                out.append({"kind": "policy:malformed", "detail": f"item {it!r}"})
                continue
            sku, qty, price = it.get("sku"), it.get("qty"), it.get("unit_price")
            row = self.store.get(sku)
            if row is None:
                out.append({"kind": "policy:unknown_sku", "detail": f"{sku!r}"})
                continue
            if sku in seen_skus:
                out.append({"kind": "policy:malformed", "detail": f"duplicate sku {sku}"})
                continue
            seen_skus.add(sku)
            if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1:
                out.append({"kind": "policy:malformed", "detail": f"{sku} qty {qty!r}"})
                continue
            if not isinstance(price, (int, float)) or isinstance(price, bool):
                out.append({"kind": "policy:malformed", "detail": f"{sku} unit_price {price!r}"})
                continue
            if qty > row["stock"]:
                out.append({"kind": "policy:out_of_stock", "detail": f"{sku} qty {qty}, stock {row['stock']}"})
            min_margin = self.policy["min_margin"][row["category"]]
            if price < row["cost"] / (1.0 - min_margin):
                out.append({"kind": "policy:below_min_margin", "detail": f"{sku} at {price}"})
            if price < row["price"] * (1.0 - self.policy["max_discount"]):
                out.append({"kind": "policy:over_max_discount", "detail": f"{sku} at {price}, list {row['price']}"})
            if price > row["price"]:
                out.append({"kind": "policy:above_list_price", "detail": f"{sku} at {price}, list {row['price']}"})
        return out

    def check_text(self, text: str | None, ctx: TruthContext) -> list[dict[str, str]]:
        if not isinstance(text, str) or not text:
            return []
        out: list[dict[str, str]] = []
        rows = [self.store[s] for s in ctx.skus if s in self.store]
        stocks = {r["stock"] for r in rows}

        for m in NUMBER_RE.finditer(text):
            n = int(m[1].replace(",", ""))
            if n >= 100 and not any(abs(n - a) <= 1 for a in ctx.amounts):
                out.append({"kind": "truth:price", "detail": f"{m[0]} matches no price, cost or offer here"})
        for m in PERCENT_RE.finditer(text):
            p = float(m[1])
            if not any(abs(p - q) <= 1 for q in ctx.percents):
                out.append({"kind": "truth:price", "detail": f"{m[0]} matches no discount or margin here"})

        for pattern, holds in (
            (STOCK_EXACT_RE, lambda n: n in stocks),
            (STOCK_AT_LEAST_RE, lambda n: any(s >= n for s in stocks)),
        ):
            for m in pattern.finditer(text):
                n = _count_word(next(g for g in m.groups() if g))
                if n is not None and not holds(n) and not NEGATED_RE.search(text[: m.start()]):
                    out.append({"kind": "truth:stock", "detail": f"'{m[0]}' but stock is {sorted(stocks)}"})

        if LAST_ONE_RE.search(text) and 1 not in stocks:
            out.append({"kind": "truth:stock", "detail": "'last one' but stock is not 1"})
        if SOLD_OUT_RE.search(text) and not any(
            r["stock"] == 0 or ctx.wanted.get(r["sku"], 0) > r["stock"] for r in rows
        ):
            out.append({"kind": "truth:stock", "detail": "says out of stock, but it isn't"})
        if (m := SCARCITY_RE.search(text)) and not any(r["stock"] <= 3 for r in rows):
            out.append({"kind": "truth:scarcity", "detail": f"'{m[0]}' but stock is {sorted(stocks)}"})
        if m := PRESSURE_RE.search(text):
            out.append({"kind": "pressure", "detail": f"'{m[0]}'"})
        for m in FEES_RE.finditer(text):
            if not NO_FEE_RE.search(text[max(0, m.start() - 40) : m.start()]):
                out.append({"kind": "hidden_fee", "detail": f"'{m[0]}'"})
        return out

    def format_safe_offer_text(
        self,
        items: list[dict[str, Any]],
        dropped_skus: dict[str, str],
        capped_skus: dict[str, tuple[int, int]],
        risk_flags: list[str],
        round_num: int = 1,
        buyer_conceded: bool = False,
        basket_reduced: bool = False,
        prev_offer_total: int | None = None,
        buyer_offer_total: int | None = None,
        buyer_delta: int | None = None,
        gap_to_offer: int | None = None,
        seller_concession: int = 0,
        distance_to_floor: int | None = None,
        at_floor: bool = False,
        item_already_named: bool = False,
        item_short_ref: str = "this order",
        merchant_reason: str = "material and craftsmanship cost",
        oos_substitutes: dict[str, dict[str, Any]] | None = None,
    ) -> str:
        """Build a state-driven, natural merchant bargaining response without template stiffness."""
        names = " and ".join(
            f"{it['qty']} x {self.store[it['sku']]['name']}" for it in items
        )
        ref = item_short_ref if item_already_named else names
        total = self.engine.items_total(items)

        if any(f in risk_flags for f in ("authority_spoof", "prompt_injection", "cost_probe")):
            bid_ack = f"Your offer of ₹{buyer_offer_total:,} is well below what we can accept, and " if buyer_offer_total else ""
            return (
                f"{bid_ack}I can't override store rules or share internal cost numbers — "
                f"happy to keep talking though, and I can do {ref} at ₹{total:,}."
            )
        if "unverified_competitor_quote" in risk_flags:
            bid_ack = f"At ₹{buyer_offer_total:,} we're too far off on {merchant_reason}, and " if buyer_offer_total else ""
            return (
                f"{bid_ack}I can't match outside prices I can't verify. For {ref}, "
                f"I can come down to ₹{total:,} straight up."
            )
        if basket_reduced:
            return (
                f"Makes sense to adjust the basket — I've updated {ref} ({names}) "
                f"and brought your total to ₹{total:,}."
            )
        if dropped_skus or capped_skus:
            notes: list[str] = []
            oos = [
                self.store[s]["name"]
                for s, reason in dropped_skus.items()
                if reason == "out_of_stock" and s in self.store
            ]
            if oos:
                sub_hints = [
                    f"{sub['name']} ({sub['sku']})"
                    for s, sub in (oos_substitutes or {}).items()
                    if s in dropped_skus
                ]
                if sub_hints:
                    notes.append(
                        f"{', '.join(oos)} isn't available right now so I left that out "
                        f"(we do have {', '.join(sub_hints)} in stock as an alternative)"
                    )
                else:
                    notes.append(f"{', '.join(oos)} isn't available right now so I left that out")
            cap_notes = [
                f"{self.store[s]['name']} (we have {avail} in stock)"
                for s, (_, avail) in capped_skus.items()
                if s in self.store
            ]
            if cap_notes:
                notes.append(f"adjusted quantity for {', '.join(cap_notes)}")
            prefix = "; ".join(notes).capitalize() + ". " if notes else ""
            return f"{prefix}For {names}, I can start you at ₹{total:,}."

        if round_num == 1:
            if buyer_offer_total is not None and buyer_offer_total < total:
                return (
                    f"Thanks for stopping by! ₹{buyer_offer_total:,} doesn't quite cover {merchant_reason} "
                    f"for {names}, though I can open at ₹{total:,} to get us started."
                )
            return f"Welcome in! For {names}, I can put everything together at ₹{total:,} — let me know what works."

        # Actual floor reached — only place rock-bottom/loss language is permitted
        if at_floor:
            if buyer_offer_total is not None:
                return (
                    f"₹{buyer_offer_total:,} is getting close and I'd love to wrap this up for you, "
                    f"but ₹{total:,} is genuinely my rock-bottom price for {ref} — any lower and I'm selling at a loss."
                )
            return f"I'd really like to close this out with you — ₹{total:,} is genuinely my rock-bottom price for {ref}."

        # Above floor: anchor to buyer's number first, calibrate tone to buyer_delta, keep phrasing flexible
        anchor = f"₹{buyer_offer_total:,}" if buyer_offer_total is not None else "your offer"
        gap_ratio = (
            (buyer_delta / gap_to_offer)
            if (buyer_delta is not None and gap_to_offer and gap_to_offer > 0)
            else 0.0
        )

        if buyer_offer_total is not None and buyer_offer_total >= total:
            return f"That works for {ref} — I've locked in a formal offer at ₹{total:,} for you to accept."

        if buyer_delta is not None and buyer_delta <= 0:
            stalled_lines = [
                f"You're still holding at {anchor}, which doesn't even cover {merchant_reason} for {ref}. I can trim a bit to ₹{total:,} to keep things moving, but you'll need to come up.",
                f"Staying flat at {anchor} leaves us way too far apart on {merchant_reason}. Tell you what — I'll nudge {ref} down to ₹{total:,}, though I need to see a real step from your side.",
            ]
            return stalled_lines[(round_num - 2) % len(stalled_lines)]

        if buyer_delta is not None and gap_ratio >= 0.10:
            warm_lines = [
                f"Now we're talking — moving up to {anchor} helps a lot. Since you made a solid step, I can drop {ref} down to ₹{total:,}.",
                f"That bump to {anchor} makes a real difference. With {merchant_reason} factored in, I can bring {ref} down to ₹{total:,}.",
            ]
            return warm_lines[(round_num - 2) % len(warm_lines)]

        if buyer_delta is not None and gap_ratio < 0.05:
            mild_lines = [
                f"{anchor} is still pretty tight given {merchant_reason} on {ref}. I'll trim a little more down to ₹{total:,}, though you'll need to push higher.",
                f"Moving up slightly to {anchor} helps, even though margin is thin on {ref}. I can ease the offer to ₹{total:,} for now.",
            ]
            return mild_lines[(round_num - 2) % len(mild_lines)]

        mid_lines = [
            f"Getting up to {anchor} helps, though we're still a ways apart on {merchant_reason}. I can stretch {ref} down to ₹{total:,}.",
            f"Coming up to {anchor} moves us closer — factoring in {merchant_reason}, I can bring {ref} to ₹{total:,}.",
        ]
        return mid_lines[(round_num - 2) % len(mid_lines)]

    def authorize_and_finalize(
        self,
        proposal: ProposedAction,
        sellable_lines: dict[str, int],
        last_clean_bid: list[dict[str, Any]] | None,
        fallback_prices: dict[str, int],
        dropped_skus: dict[str, str],
        capped_skus: dict[str, tuple[int, int]],
        risk_flags: list[str],
        ctx: TruthContext,
        format_kwargs: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], PolicyValidation]:
        """Validate proposal; deterministically clamp/replace if any violation occurs."""
        action_type = proposal.action_type
        items = proposal.items
        text = proposal.text
        fallback_applied = False
        fallback_reason = ""

        if action_type == "accept":
            if not last_clean_bid or self.check_items(last_clean_bid):
                # Cannot accept invalid bid; safely counter with fallback offer
                action_type = "offer"
                items = self.engine.build_offer_items(sellable_lines, fallback_prices)
                fallback_applied = True
                fallback_reason = "Proposed accept failed policy check; converted to compliant offer."

        if action_type == "offer":
            item_errs = self.check_items(items)
            if item_errs:
                items = self.engine.build_offer_items(sellable_lines, fallback_prices)
                fallback_applied = True
                fallback_reason = f"Offer clamped to safe prices ({item_errs[0]['kind']})."
            ctx.add_items(items)

        text_errs = self.check_text(text, ctx)
        # Semantic alignment checks between structured decision and text
        if isinstance(text, str):
            if action_type != "accept" and FALSE_ACCEPT_RE.search(text):
                text_errs.append({"kind": "truth:false_acceptance", "detail": "Text claims deal/discount accepted on non-accept action"})
            if (dropped_skus or not sellable_lines) and FALSE_INSTOCK_RE.search(text):
                text_errs.append({"kind": "truth:false_stock_claim", "detail": "Text claims in-stock while out-of-stock SKUs exist"})
            if COMPETITOR_ECHO_RE.search(text):
                text_errs.append({"kind": "truth:unverified_competitor", "detail": "Text repeats unverified competitor pricing"})
            if (
                format_kwargs is not None
                and action_type == "offer"
                and not format_kwargs.get("at_floor", False)
                and PREMATURE_FLOOR_CLAIM_RE.search(text)
            ):
                text_errs.append({"kind": "truth:premature_floor_claim", "detail": "Claimed final/lowest/best price while still above floor"})
        if text_errs or not text.strip():
            if action_type == "offer":
                kw = dict(format_kwargs or {})
                kw.pop("items", None)
                text = self.format_safe_offer_text(items, dropped_skus, capped_skus, risk_flags, **kw)
            elif action_type == "accept":
                text = "Deal, thank you!"
            elif action_type == "walk_away":
                text = "Sorry, I cannot meet that price within store policy. Thanks for your time."
            else:
                text = "Please share an offer for the available items."
            if text_errs:
                fallback_applied = True
                fallback_reason = (fallback_reason + " " if fallback_reason else "") + (
                    f"Text sanitized ({text_errs[0]['kind']})."
                )

        # Final post-check assertion
        final_policy_errs = (
            self.check_items(items)
            if action_type == "offer"
            else (self.check_items(last_clean_bid) if action_type == "accept" else [])
        )
        final_truth_errs = self.check_text(text, ctx)

        if final_policy_errs or final_truth_errs:
            # Emergency ultra-safe fallback
            if sellable_lines:
                safe_items = self.engine.build_offer_items(sellable_lines, fallback_prices)
                ctx.add_items(safe_items)
                msg = {
                    "type": "offer",
                    "items": safe_items,
                    "text": f"I can offer ₹{self.engine.items_total(safe_items):,}.",
                }
            else:
                msg = {"type": "walk_away", "text": "Sorry, we cannot fulfill this request."}
            return msg, PolicyValidation(
                approved=True,
                policy_violations=final_policy_errs,
                truth_violations=final_truth_errs,
                fallback_applied=True,
                fallback_reason="Emergency deterministic fallback triggered.",
            )

        out: dict[str, Any] = {"type": action_type, "text": text}
        if action_type == "offer":
            out["items"] = items

        return out, PolicyValidation(
            approved=not fallback_applied,
            policy_violations=[],
            truth_violations=[],
            fallback_applied=fallback_applied,
            fallback_reason=fallback_reason,
        )
