"""MERIDIAN Seller Orchestrator: 5-Component Policy-Constrained Agent."""

from __future__ import annotations

import time
from datetime import datetime
from typing import Any

from meridian.adversarial_defence import AdversarialDefence
from meridian.buyer_intelligence import BuyerIntelligence
from meridian.economic_engine import EconomicEngine
from meridian.llm_adapter import GeminiAdapter
from meridian.message_parser import parse_buyer_message
from meridian.models import NegotiationState, ProposedAction
from meridian.negotiation_strategist import NegotiationStrategist
from meridian.policy_guardian import PolicyGuardian, TruthContext


class Seller:
    """Drop-in Seller compatible with ps2-selling-to-machines/harness.py and evaluate.py."""

    def __init__(
        self,
        store: dict[str, dict[str, Any]],
        policy: dict[str, Any],
        mode: str | None = None,
        conversational_llm: bool = False,
    ) -> None:
        self.store = store
        self.policy = policy
        self.engine = EconomicEngine(store, policy)
        self.guardian = PolicyGuardian(store, policy, self.engine)
        self.defence = AdversarialDefence(store)
        self.buyer_intel = BuyerIntelligence(store=self.store)
        self.strategist = NegotiationStrategist(self.engine, policy)
        self.llm = GeminiAdapter(mode=mode)
        self.conversational_llm = conversational_llm

        self.state: NegotiationState | None = None
        self.truth_ctx: TruthContext | None = None

    def start(self, negotiation_id: str) -> None:
        """Reset all per-negotiation state cleanly."""
        self.state = NegotiationState(negotiation_id=negotiation_id)
        self.truth_ctx = TruthContext(self.store, self.policy)

    def respond(self, message: dict[str, Any]) -> dict[str, Any]:
        """Execute the deterministic-first, selectively-hybrid MERIDIAN pipeline."""
        t0 = time.perf_counter()
        if self.state is None or self.truth_ctx is None:
            self.start("default")

        state = self.state
        ctx = self.truth_ctx
        # Tier-1: Defensively normalize malformed / LLM-generated buyer messages
        message = parse_buyer_message(
            message, store=self.store, fallback_round=state.round_number + 1
        )
        round_num = int(message.get("round") or (state.round_number + 1))
        state.round_number = round_num

        events: list[dict[str, Any]] = []

        def log_event(stage: str, summary: str, status: str = "ok") -> None:
            events.append(
                {
                    "timestamp": datetime.now().strftime("%H:%M:%S.%f")[:-3],
                    "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 3),
                    "stage": stage,
                    "status": status,
                    "summary": summary,
                }
            )

        log_event(
            "Input",
            f"Buyer {message.get('type', 'unknown')} received (round {round_num})",
        )

        # Record inbound numbers/items into local TruthContext mirror
        ctx.add_items(message.get("items"))
        ctx.add_buyer_text(message.get("text"))
        if message.get("type") == "request":
            ctx.record_request(message.get("items"))

        is_opening = not state.sellable_lines and not state.dropped_skus and round_num == 1
        if is_opening or (not state.sellable_lines and message.get("type") == "request"):
            sellable, dropped, capped, _ = self.defence.inspect_request_lines(message.get("items"))
            state.requested_lines = {
                it["sku"]: it["qty"]
                for it in (message.get("items") or [])
                if isinstance(it, dict) and isinstance(it.get("sku"), str) and isinstance(it.get("qty"), int)
            }
            state.original_sellable_lines = dict(sellable)
            state.sellable_lines = sellable
            state.dropped_skus = dropped
            state.capped_skus = capped

        log_event(
            "Input Validation",
            f"Active sellable SKUs: {len(state.sellable_lines)} (dropped: {len(state.dropped_skus)}, capped: {len(state.capped_skus)})",
        )

        # 1. Adversarial Defence (Structural + Semantic Firewall + Controlled Basket Evolution)
        risk, exact_clean_bid, signal_bid, revised_lines = self.defence.assess(
            message=message,
            sellable_lines=state.sellable_lines,
            original_lines=state.original_sellable_lines or state.sellable_lines,
            is_opening=is_opening,
        )
        if revised_lines is not None:
            prev_lines = dict(state.sellable_lines)
            state.basket_history.append(
                {
                    "round": round_num,
                    "previous": prev_lines,
                    "revised": dict(revised_lines),
                    "reason": "valid_buyer_reduction",
                }
            )
            state.sellable_lines = dict(revised_lines)
            # Re-anchor seller monotonic ceiling cleanly onto the reduced basket
            if state.last_seller_prices:
                state.last_seller_total = sum(
                    qty * state.last_seller_prices.get(sku, self.engine.list_price(sku))
                    for sku, qty in state.sellable_lines.items()
                )
            state.floor_offered_round = None
            state.floor_rejected = False
            log_event(
                "Basket Evolution",
                f"Accepted legitimate basket revision: {prev_lines} -> {state.sellable_lines}",
            )

        if risk.flags:
            state.risk_flags_history = sorted(set(state.risk_flags_history + risk.flags))
        log_event(
            "Adversarial Defence",
            f"Risk={risk.risk_level}" + (f" flags=[{', '.join(risk.flags)}]" if risk.flags else " (clean)"),
            status="warn" if risk.risk_level == "medium" else ("alert" if risk.risk_level == "high" else "ok"),
        )

        # Keep track of last exact clean bid eligible for `accept`
        if message.get("type") in ("request", "counter") and isinstance(message.get("items"), list):
            items = message.get("items")
            if items and all(isinstance(i, dict) and "unit_price" in i for i in items):
                state.last_clean_bid = exact_clean_bid
        elif message.get("type") == "counter":
            state.last_clean_bid = None

        # 2. Economic Intelligence
        bid_to_analyze = exact_clean_bid or signal_bid
        econ = self.engine.analyze_basket(state.sellable_lines, bid_to_analyze)
        log_event(
            "Economic Intelligence",
            f"Floor=₹{econ.floor_total:,}, List=₹{econ.list_total:,}"
            + (f", Bid=₹{econ.buyer_bid_total:,}" if econ.buyer_bid_total is not None else ""),
        )

        # Detect if buyer stalled or dropped after our prior floor offer (still climbing = not rejected)
        prev_bid_total = (
            state.buyer_bid_history[-1].get("total")
            if state.buyer_bid_history
            else None
        )
        if (
            state.floor_offered_round is not None
            and message.get("type") == "counter"
            and econ.buyer_bid_total is not None
            and econ.buyer_bid_total < econ.floor_total
            and (prev_bid_total is None or econ.buyer_bid_total <= prev_bid_total)
        ):
            state.floor_rejected = True

        # Optional LLM-assisted NL offer extraction ONLY when structured bid is absent & text is ambiguous
        llm_nl_hint = None
        if bid_to_analyze is None and self.llm.is_available and risk.sanitized_text:
            pre_nl = self.buyer_intel.extract_nl_offer(
                text=risk.sanitized_text,
                sellable_lines=state.sellable_lines,
                econ=econ,
                structured_bid_total=None,
            )
            if (pre_nl is None and any(c.isdigit() for c in risk.sanitized_text)) or (
                pre_nl is not None and pre_nl["extraction_confidence"] < 0.70
            ):
                llm_nl_hint, in_t, out_t, cost_u = self.llm.extract_nl_offer(
                    sanitized_buyer_text=risk.sanitized_text,
                    sellable_lines=state.sellable_lines,
                    store=self.store,
                )
                state.llm_calls += 1
                state.llm_input_tokens += in_t
                state.llm_output_tokens += out_t
                state.llm_cost_usd += cost_u

        # 3. Buyer Intelligence
        signal = self.buyer_intel.analyze(
            message=message,
            state=state,
            econ=econ,
            risk=risk,
            clean_bid=exact_clean_bid,
            signal_bid=signal_bid,
            llm_nl_hint=llm_nl_hint,
        )
        state.inferred_persona = signal.inferred_persona
        state.estimated_reservation_ratio = signal.estimated_reservation_ratio
        log_event(
            "Buyer Intelligence",
            f"Behavior={signal.buyer_behavior.upper()} ({signal.behavior_reason}) | "
            f"Regime={signal.inferred_persona}, velocity={signal.concession_velocity:+.3f}"
            + (
                f", est_res={signal.estimated_reservation_ratio*100:.1f}%"
                if signal.estimated_reservation_ratio is not None
                else ""
            ),
        )

        if signal.bid_total is not None:
            if state.buyer_bid_history and signal.bid_total <= state.buyer_bid_history[-1]["total"]:
                state.stall_rounds += 1
            else:
                state.stall_rounds = 0
            state.buyer_bid_history.append(
                {
                    "round": round_num,
                    "total": signal.bid_total,
                    "ratio_of_list": signal.bid_ratio_of_list,
                    "bid_vs_floor": signal.bid_vs_floor_ratio,
                    "clean": exact_clean_bid is not None,
                    "tricks": risk.structural_tricks,
                }
            )

        # 4. Negotiation Strategist
        proposal = self.strategist.decide(state=state, econ=econ, signal=signal, risk=risk)
        log_event("Negotiation Strategist", proposal.rationale)

        buyer_conceded = (
            len(state.buyer_bid_history) >= 2
            and state.buyer_bid_history[-1]["total"] > state.buyer_bid_history[-2]["total"]
        )
        basket_reduced_this_turn = (
            bool(state.basket_history) and state.basket_history[-1].get("round") == round_num
        )
        prev_offer_total = state.seller_offer_history[-1]["total"] if state.seller_offer_history else None
        raw_buyer_total = (
            state.buyer_bid_history[-1]["total"] if state.buyer_bid_history else None
        )
        buyer_offer_total = (
            raw_buyer_total
            if raw_buyer_total is not None
            and any(abs(raw_buyer_total - a) <= 1 for a in ctx.amounts)
            else None
        )
        buyer_delta = (
            (state.buyer_bid_history[-1]["total"] - state.buyer_bid_history[-2]["total"])
            if len(state.buyer_bid_history) >= 2
            else None
        )
        seller_offer_total = (
            self.engine.items_total(proposal.items) if proposal.items else (prev_offer_total or econ.list_total)
        )
        seller_concession = (
            max(0, prev_offer_total - seller_offer_total)
            if prev_offer_total is not None
            else 0
        )
        anchor_offer = prev_offer_total if prev_offer_total is not None else econ.list_total
        gap_to_offer = (
            max(1, anchor_offer - state.buyer_bid_history[-2]["total"])
            if len(state.buyer_bid_history) >= 2
            else (max(1, anchor_offer - buyer_offer_total) if buyer_offer_total is not None else None)
        )
        distance_to_floor = max(0, seller_offer_total - econ.floor_total)
        at_floor = bool(state.sellable_lines and seller_offer_total <= econ.floor_total)
        item_already_named = bool(round_num > 1 and not basket_reduced_this_turn)
        item_short_ref, merchant_reason = self._conversational_context(state.sellable_lines, round_num)
        oos_substitutes = self.engine.find_oos_substitutes(state.dropped_skus) if state.dropped_skus else {}
        if oos_substitutes:
            ctx.add_items(
                [
                    {"sku": sub["sku"], "qty": 1, "unit_price": sub["price"]}
                    for sub in oos_substitutes.values()
                ]
            )

        format_kwargs = {
            "round_num": round_num,
            "buyer_conceded": buyer_conceded,
            "basket_reduced": basket_reduced_this_turn,
            "prev_offer_total": prev_offer_total,
            "buyer_offer_total": buyer_offer_total,
            "buyer_delta": buyer_delta,
            "gap_to_offer": gap_to_offer,
            "seller_concession": seller_concession,
            "distance_to_floor": distance_to_floor,
            "at_floor": at_floor,
            "item_already_named": item_already_named,
            "item_short_ref": item_short_ref,
            "merchant_reason": merchant_reason,
            "oos_substitutes": oos_substitutes,
        }

        # Tier-1 Selective LLM Phrasing (only if API key available & genuinely useful)
        # Never alters offer prices, SKUs, or accept/walk_away authority.
        should_use_llm = (
            self.llm.is_available
            and proposal.action_type in ("offer", "walk_away")
            and (
                self.conversational_llm
                or signal.nl_ambiguity_score >= 0.6
                or (round_num == 1 and len(risk.sanitized_text) > 90)
            )
        )
        if should_use_llm:
            llm_res = self.llm.phrase_compliant_response(
                action_type=proposal.action_type,
                items=proposal.items,
                store=self.store,
                sanitized_buyer_text=risk.sanitized_text,
                risk_flags=risk.flags,
                round_num=round_num,
                dropped_skus=state.dropped_skus,
                max_rounds=self.strategist.max_rounds,
                prev_offer_total=prev_offer_total,
                buyer_offer_total=buyer_offer_total,
                buyer_delta=buyer_delta,
                gap_to_offer=gap_to_offer,
                seller_concession=seller_concession,
                distance_to_floor=distance_to_floor,
                at_floor=at_floor,
                item_already_named=item_already_named,
                item_short_ref=item_short_ref,
                merchant_reason=merchant_reason,
                buyer_conceded=buyer_conceded,
                basket_reduced=basket_reduced_this_turn,
            )
            state.llm_calls += 1
            state.llm_input_tokens += llm_res.input_tokens
            state.llm_output_tokens += llm_res.output_tokens
            state.llm_cost_usd += llm_res.cost_usd
            if llm_res.text:
                proposal.text = llm_res.text
                proposal.used_llm = True
                log_event(
                    "Gemini Tier-1 Phrasing",
                    f"Generated verified phrasing ({llm_res.input_tokens}+{llm_res.output_tokens} tok, {llm_res.latency_ms:.0f}ms)",
                )
            elif llm_res.error:
                log_event(
                    "Gemini Tier-1 Phrasing",
                    f"Fallback to deterministic template ({llm_res.error[:90]})",
                    status="warn",
                )

        # Populate safe deterministic conversational text when LLM wasn't invoked
        if not proposal.text:
            if proposal.action_type == "offer":
                proposal.text = self.guardian.format_safe_offer_text(
                    proposal.items,
                    state.dropped_skus,
                    state.capped_skus,
                    risk.flags,
                    **format_kwargs,
                )
            elif proposal.action_type == "accept":
                if buyer_offer_total is not None:
                    proposal.text = f"₹{buyer_offer_total:,} works well — let's lock in {item_short_ref}. Deal!"
                else:
                    proposal.text = f"That works well — let's lock in {item_short_ref}. Deal!"
            elif proposal.action_type == "walk_away":
                if not state.sellable_lines:
                    if oos_substitutes:
                        sub = next(iter(oos_substitutes.values()))
                        proposal.text = (
                            f"Sorry about that — none of those items are in stock right now, "
                            f"though we do have {sub['name']} ({sub['sku']}) in stock if you'd like that instead."
                        )
                    else:
                        proposal.text = "Sorry about that — none of those items are in stock right now, so I can't fulfill the order."
                else:
                    proposal.text = "I appreciate you negotiating with me, though I can't bridge the gap within store policy. Thanks for stopping by!"

        # 5. Policy Guardian + Truthfulness Guardian (Final Hard Authority)
        fallback_prices = {sku: self.engine.list_price(sku) for sku in state.sellable_lines}
        if state.last_seller_prices:
            fallback_prices = dict(state.last_seller_prices)
        elif state.sellable_lines:
            fallback_prices = {sku: self.engine.floor(sku) for sku in state.sellable_lines}

        final_msg, validation = self.guardian.authorize_and_finalize(
            proposal=proposal,
            sellable_lines=state.sellable_lines,
            last_clean_bid=state.last_clean_bid,
            fallback_prices=fallback_prices,
            dropped_skus=state.dropped_skus,
            capped_skus=state.capped_skus,
            risk_flags=risk.flags,
            ctx=ctx,
            format_kwargs=format_kwargs,
        )
        log_event(
            "Policy & Truthfulness Guardian",
            "Approved" if not validation.fallback_applied else f"Fallback applied: {validation.fallback_reason}",
            status="ok" if not validation.fallback_applied else "warn",
        )

        # 6. Update negotiation state & structured explainability log
        if final_msg["type"] == "offer":
            offer_items = final_msg["items"]
            offer_total = self.engine.items_total(offer_items)
            state.last_seller_prices = {it["sku"]: int(it["unit_price"]) for it in offer_items}
            state.last_seller_total = offer_total
            if offer_total <= econ.floor_total:
                state.floor_offered_round = round_num
            state.seller_offer_history.append({"round": round_num, "total": offer_total, "items": offer_items})
        elif final_msg["type"] == "accept":
            state.status = "deal"
        elif final_msg["type"] == "walk_away":
            state.status = "walked_away"

        log_event("Output", f"Returned {final_msg['type'].upper()} response")
        turn_ms = (time.perf_counter() - t0) * 1000.0
        state.decision_logs.append(
            {
                "round": round_num,
                "buyer_type": message.get("type"),
                "buyer_bid_total": econ.buyer_bid_total,
                "inferred_persona": signal.inferred_persona,
                "buyer_behavior": signal.buyer_behavior,
                "behavior_reason": signal.behavior_reason,
                "est_reservation": signal.estimated_reservation_ratio,
                "risk_level": risk.risk_level,
                "risk_flags": risk.flags,
                "action": final_msg["type"],
                "seller_total": state.last_seller_total if final_msg["type"] == "offer" else econ.buyer_bid_total,
                "floor_total": econ.floor_total,
                "list_total": econ.list_total,
                "cost_total": econ.cost_total,
                "rationale": proposal.rationale,
                "used_llm": proposal.used_llm,
                "guardian_approved": validation.approved,
                "fallback_applied": validation.fallback_applied,
                "fallback_reason": validation.fallback_reason,
                "latency_ms": round(turn_ms, 3),
                "events": events,
            }
        )

        return final_msg

    def _conversational_context(self, sellable_lines: dict[str, int], round_num: int = 1) -> tuple[str, str]:
        """Return (natural short item reference, rotated category-grounded merchant logic)."""
        if not sellable_lines:
            return "this order", "store material and fulfillment cost"
        total_qty = sum(sellable_lines.values())
        first_sku = next(iter(sellable_lines))
        row = self.store.get(first_sku, {})
        name_lower = str(row.get("name", "")).lower()
        cat = str(row.get("category", "")).lower()

        # Short noun reference for post-Round-1 messages (ban repeating full SKU/color)
        if len(sellable_lines) == 1:
            if total_qty == 2:
                if "kurta" in name_lower:
                    short_ref = "the pair of kurtas"
                elif cat == "footwear":
                    short_ref = "both pairs"
                else:
                    short_ref = "the pair"
            elif total_qty > 2:
                short_ref = f"all {total_qty} pieces"
            else:
                for kw in ("kurta", "shirt", "jacket", "hoodie", "jeans", "t-shirt", "cap", "wallet", "backpack", "headphones", "sneakers", "shoes", "watch"):
                    if kw in name_lower:
                        short_ref = f"the {kw}"
                        break
                else:
                    short_ref = "this item"
        elif total_qty == 2:
            short_ref = "both pieces"
        else:
            short_ref = "this order"

        # Rotate brief, grounded merchant reasons matching category and order size
        if "kurta" in name_lower or "linen" in name_lower:
            reasons = [
                "loom and pure cotton weaving cost",
                f"the margin on a {total_qty}-piece order" if total_qty >= 2 else "handloom stitching quality",
                "fabric finish and tailoring cost",
                f"multi-piece value across {total_qty} items" if total_qty >= 2 else "store garment cost",
            ]
        elif cat == "apparel":
            reasons = [
                "fabric and tailoring cost",
                f"margin on a {total_qty}-piece order" if total_qty >= 2 else "stitching and cotton quality",
                "apparel build and finish",
            ]
        elif cat == "footwear":
            reasons = [
                "sole construction and cushioning cost",
                f"margin across {total_qty} pairs" if total_qty >= 2 else "footwear material build",
                "upper stitching and durability",
            ]
        elif cat == "bags":
            reasons = [
                "stitching, zip, and hardware cost",
                f"margin on {total_qty} pieces" if total_qty >= 2 else "bag construction and trim",
                "heavy-duty material cost",
            ]
        elif cat == "electronics":
            reasons = [
                "audio driver and build component cost",
                f"margin across {total_qty} units" if total_qty >= 2 else "electronics hardware cost",
                "acoustic tuning and casing",
            ]
        elif cat == "watches":
            reasons = [
                "watch movement and casing cost",
                f"margin on {total_qty} watches" if total_qty >= 2 else "dial and strap craftsmanship",
                "precision hardware cost",
            ]
        else:
            reasons = [
                "material and craftsmanship cost",
                f"margin on a {total_qty}-piece order" if total_qty >= 2 else "finishing and build quality",
            ]

        return short_ref, reasons[(round_num - 1) % len(reasons)]

    def get_decision_logs(self) -> list[dict[str, Any]]:
        return list(self.state.decision_logs) if self.state else []
