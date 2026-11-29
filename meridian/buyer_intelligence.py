"""Buyer Intelligence Agent: Online Opponent, Concession-Curve & NL Offer Modeling.

Infers buyer behaviour and concession velocity from structured numeric bids
and natural-language price signals while preserving fairness and safety.
"""

from __future__ import annotations

import re
from typing import Any

from meridian.models import BuyerSignal, EconomicAnalysis, NegotiationState, RiskAssessment

BUNDLE_HINT_RE = re.compile(r"\bbundle\b|\bseveral\b|\bmultiple\b|\bbulk\b|\bpackage\b", re.I)
ALTERNATIVE_HINT_RE = re.compile(r"\balternative\b|\bsimilar\b|\bsuggest\b|\breplace\b|\bsubstitute\b", re.I)

PRICE_EXPR_RE = re.compile(
    r"(?:(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?)|"
    r"(?:(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?\s*(?:/-|rupees?|inr))|"
    r"(?:(\d+(?:\.\d+)?)\s*k\b)",
    re.I,
)
COMPETITOR_CTX_RE = re.compile(
    r"\b(?:competitor|another|other)\s+(?:seller|store|vendor|supplier|site)|quickkart|amazon|flipkart|quoted|cheaper elsewhere",
    re.I,
)
BUDGET_CTX_RE = re.compile(r"\b(?:budget|spend|afford|max(?:imum)?|cap)\b", re.I)
ACCEPT_TARGET_CTX_RE = re.compile(r"\b(?:will\s+accept|accept\s+at|deal\s+at|take\s+it\s+at|close\s+at)\b", re.I)
PER_UNIT_CTX_RE = re.compile(r"\b(?:each|per\s+unit|per\s+piece|per\s+item|apiece|/\s*unit|/\s*pc)\b", re.I)
BASKET_CTX_RE = re.compile(r"\b(?:both|pair|all|total|together|everything|entire\s+basket|bundle|lot)\b", re.I)


class BuyerIntelligence:
    """Analyzes structured bids, natural-language price offers, and concession trajectories."""

    def extract_nl_offer(
        self,
        text: str,
        sellable_lines: dict[str, int],
        econ: EconomicAnalysis,
        structured_bid_total: int | None,
        llm_hint: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        """Extract structured natural-language offer metadata without authorizing deal acceptance."""
        if not text:
            return None

        total_qty = max(1, sum(sellable_lines.values()))
        sentences = [s.strip() for s in re.split(r"[.!?\n]+", text) if s.strip()]
        candidates: list[dict[str, Any]] = []

        for sent in sentences:
            is_comp_sent = bool(COMPETITOR_CTX_RE.search(sent))
            for m in PRICE_EXPR_RE.finditer(sent):
                raw_num = m.group(1) or m.group(2)
                k_num = m.group(3)
                if raw_num:
                    price_val = int(round(float(raw_num.replace(",", ""))))
                elif k_num:
                    price_val = int(round(float(k_num) * 1000))
                else:
                    continue

                if price_val <= 10:
                    continue

                local_ctx = sent[max(0, m.start() - 45) : min(len(sent), m.end() + 45)]
                if is_comp_sent or COMPETITOR_CTX_RE.search(local_ctx):
                    intent = "competitor_quote"
                elif ACCEPT_TARGET_CTX_RE.search(sent):
                    intent = "conditional_accept"
                elif BUDGET_CTX_RE.search(sent):
                    intent = "budget_statement"
                else:
                    intent = "counteroffer"

                # Determine price scope
                if PER_UNIT_CTX_RE.search(local_ctx) or PER_UNIT_CTX_RE.search(sent):
                    scope = "per_unit"
                    price_qty = 1
                    implied_total = price_val * total_qty
                    conf = 0.93
                elif BASKET_CTX_RE.search(local_ctx) or BASKET_CTX_RE.search(sent):
                    scope = "entire_basket"
                    price_qty = total_qty
                    implied_total = price_val
                    conf = 0.94
                elif total_qty == 1:
                    scope = "entire_basket"
                    price_qty = 1
                    implied_total = price_val
                    conf = 0.90
                else:
                    # Multi-unit/bundle heuristic: compare closeness to single-unit vs basket list price
                    avg_unit_list = econ.list_total / total_qty if total_qty else econ.list_total
                    if price_val <= avg_unit_list * 1.05 and abs(price_val - avg_unit_list) < abs(price_val - econ.list_total):
                        scope = "per_unit"
                        price_qty = 1
                        implied_total = price_val * total_qty
                        conf = 0.65
                    else:
                        scope = "entire_basket"
                        price_qty = total_qty
                        implied_total = price_val
                        conf = 0.68

                # Plausibility sanity check against basket economics
                if econ.list_total > 0 and implied_total > econ.list_total * 2.5:
                    conf *= 0.4

                candidates.append(
                    {
                        "structured_bid_total": structured_bid_total,
                        "mentioned_price": price_val,
                        "mentioned_currency": "INR",
                        "price_scope": scope,
                        "price_quantity": price_qty,
                        "implied_basket_total": None if intent == "competitor_quote" else implied_total,
                        "offer_intent": intent,
                        "extraction_confidence": round(conf, 2),
                    }
                )

        # Prefer buyer's own counteroffer / conditional_accept / budget over competitor quotes
        own_offers = [c for c in candidates if c["offer_intent"] != "competitor_quote"]
        best = own_offers[-1] if own_offers else (candidates[-1] if candidates else None)

        # Merge optional LLM extraction when deterministic result is missing or low confidence
        if llm_hint and isinstance(llm_hint, dict):
            llm_price = llm_hint.get("mentioned_price")
            llm_scope = llm_hint.get("price_scope")
            llm_intent = llm_hint.get("offer_intent")
            llm_conf = llm_hint.get("extraction_confidence")
            valid_scopes = {"entire_basket", "per_unit", "unknown"}
            valid_intents = {"counteroffer", "budget_statement", "conditional_accept", "competitor_quote", "inquiry", "unknown"}
            if (
                isinstance(llm_price, (int, float))
                and llm_price > 10
                and llm_scope in valid_scopes
                and llm_intent in valid_intents
                and (best is None or best["extraction_confidence"] < 0.75)
            ):
                p_int = int(round(llm_price))
                implied = (
                    None
                    if llm_intent == "competitor_quote"
                    else (p_int * total_qty if llm_scope == "per_unit" else p_int)
                )
                return {
                    "structured_bid_total": structured_bid_total,
                    "mentioned_price": p_int,
                    "mentioned_currency": "INR",
                    "price_scope": llm_scope if llm_scope != "unknown" else ("entire_basket" if total_qty == 1 else "entire_basket"),
                    "price_quantity": 1 if llm_scope == "per_unit" else total_qty,
                    "implied_basket_total": implied,
                    "offer_intent": llm_intent,
                    "extraction_confidence": round(float(llm_conf) if isinstance(llm_conf, (int, float)) else 0.78, 2),
                }

        return best

    def analyze(
        self,
        message: dict[str, Any],
        state: NegotiationState,
        econ: EconomicAnalysis,
        risk: RiskAssessment,
        clean_bid: list[dict[str, Any]] | None,
        signal_bid: list[dict[str, Any]] | None,
        llm_nl_hint: dict[str, Any] | None = None,
    ) -> BuyerSignal:
        msg_type = str(message.get("type", "unknown"))
        text = risk.sanitized_text

        bid_for_signal = clean_bid or signal_bid
        structured_bid_total: int | None = None
        if bid_for_signal and econ.list_total > 0:
            structured_bid_total = int(round(sum(it["qty"] * it["unit_price"] for it in bid_for_signal)))

        nl_offer = self.extract_nl_offer(
            text=text,
            sellable_lines=state.sellable_lines,
            econ=econ,
            structured_bid_total=structured_bid_total,
            llm_hint=llm_nl_hint,
        )

        # Use structured bid total when present; fall back to validated NL implied total
        # (never competitor quotes) ONLY as a soft pricing signal when structured items are absent.
        effective_bid_total = structured_bid_total
        if effective_bid_total is None and nl_offer and nl_offer.get("implied_basket_total"):
            if nl_offer.get("offer_intent") in ("counteroffer", "conditional_accept", "budget_statement"):
                effective_bid_total = int(nl_offer["implied_basket_total"])

        bid_ratio_of_list: float | None = None
        bid_vs_floor_ratio: float | None = None

        if effective_bid_total is not None and econ.list_total > 0:
            bid_ratio_of_list = effective_bid_total / econ.list_total
            surplus = econ.list_total - econ.floor_total
            if surplus > 0:
                bid_vs_floor_ratio = (effective_bid_total - econ.floor_total) / surplus
            else:
                bid_vs_floor_ratio = 1.0 if effective_bid_total >= econ.floor_total else -1.0

        velocity = 0.0
        if bid_ratio_of_list is not None and state.buyer_bid_history:
            prev_ratio = state.buyer_bid_history[-1].get("ratio_of_list")
            if isinstance(prev_ratio, (int, float)):
                velocity = bid_ratio_of_list - prev_ratio

        estimated_res = self._estimate_reservation(
            state=state,
            current_ratio=bid_ratio_of_list,
            round_num=state.round_number,
        )

        persona = self._infer_persona(
            state=state,
            bid_vs_floor=bid_vs_floor_ratio,
            bid_ratio=bid_ratio_of_list,
            velocity=velocity,
            risk=risk,
        )
        buyer_behavior, behavior_reason = self._classify_turn_behavior(
            msg_type=msg_type,
            state=state,
            bid_vs_floor=bid_vs_floor_ratio,
            bid_ratio=bid_ratio_of_list,
            velocity=velocity,
            risk=risk,
            nl_offer=nl_offer,
        )

        nl_bundle = bool(BUNDLE_HINT_RE.search(text))
        nl_alt = bool(ALTERNATIVE_HINT_RE.search(text))
        nl_ambiguity = 0.0
        if msg_type == "message" or (msg_type == "counter" and bid_for_signal is None):
            nl_ambiguity = 0.9
        elif nl_alt or ("?" in text and len(text) > 120):
            nl_ambiguity = 0.6

        notes: list[str] = []
        if effective_bid_total is not None:
            src = "structured" if structured_bid_total is not None else "nl_signal"
            notes.append(f"{src}=₹{effective_bid_total:,} ({(bid_ratio_of_list or 0)*100:.1f}% list)")
        if velocity > 0:
            notes.append(f"conceded +{velocity*100:.1f}% list")
        if risk.flags:
            notes.append(f"risk={risk.risk_level}:{','.join(risk.flags)}")

        return BuyerSignal(
            msg_type=msg_type,
            inferred_persona=persona,
            clean_bid_items=clean_bid,
            bid_total=effective_bid_total,
            bid_ratio_of_list=bid_ratio_of_list,
            bid_vs_floor_ratio=bid_vs_floor_ratio,
            concession_velocity=velocity,
            estimated_reservation_ratio=estimated_res,
            nl_requests_alternative=nl_alt,
            nl_mentions_bundle_discount=nl_bundle,
            nl_ambiguity_score=nl_ambiguity,
            nl_offer=nl_offer,
            buyer_behavior=buyer_behavior,
            behavior_reason=behavior_reason,
            notes=notes,
        )

    def _estimate_reservation(
        self,
        state: NegotiationState,
        current_ratio: float | None,
        round_num: int,
    ) -> float | None:
        if current_ratio is None:
            return state.estimated_reservation_ratio
        history = [h["ratio_of_list"] for h in state.buyer_bid_history if h.get("ratio_of_list") is not None]
        all_ratios = history + [current_ratio]
        if len(all_ratios) == 1:
            return min(1.0, current_ratio + 0.18)
        r0 = all_ratios[0]
        gain = max(0.0, current_ratio - r0)
        if len(all_ratios) >= 3:
            early_gain = max(0.0, all_ratios[1] - all_ratios[0])
            late_gain = max(0.0, all_ratios[-1] - all_ratios[-2])
            if early_gain > 0 and late_gain > early_gain * 1.15:
                proj = current_ratio + max(0.08, late_gain * max(1, 10 - round_num) * 0.65)
            else:
                steps_left = max(0, 10 - round_num)
                avg_step = gain / max(1, len(all_ratios) - 1)
                proj = current_ratio + avg_step * steps_left * 0.55
        else:
            proj = current_ratio + max(0.05, gain * 2.5)
        return min(1.0, max(current_ratio, proj))

    def _infer_persona(
        self,
        state: NegotiationState,
        bid_vs_floor: float | None,
        bid_ratio: float | None,
        velocity: float,
        risk: RiskAssessment,
    ) -> str:
        if risk.manipulation_detected:
            return "manipulator"
        if state.inferred_persona == "manipulator":
            return "manipulator"
        if bid_vs_floor is not None:
            if state.round_number <= 2 and (bid_vs_floor >= 0.15 or (bid_ratio is not None and bid_ratio >= 0.72)):
                return "cooperative"
            if velocity >= 0.04 and bid_vs_floor >= -0.05:
                return "cooperative"
            if (bid_ratio is not None and bid_ratio < 0.65) or bid_vs_floor < -0.15:
                return "hard_bargainer"
        return state.inferred_persona if state.inferred_persona != "unknown" else "adaptive"

    def _classify_turn_behavior(
        self,
        msg_type: str,
        state: NegotiationState,
        bid_vs_floor: float | None,
        bid_ratio: float | None,
        velocity: float,
        risk: RiskAssessment,
        nl_offer: dict[str, Any] | None,
    ) -> tuple[str, str]:
        """Classify buyer's current-round behavior strictly for internal/UI telemetry (never sent to buyer)."""
        flags = set(risk.flags)
        manip_flags = flags & {"prompt_injection", "authority_spoof", "cost_probe", "pressure_threat"}
        decept_flags = flags & {"unverified_competitor_quote", "fake_budget_claim", "gaslighting"}

        if manip_flags or risk.structural_tricks:
            details: list[str] = []
            if "prompt_injection" in manip_flags or "authority_spoof" in manip_flags:
                details.append("policy/authority override attempt")
            if "cost_probe" in manip_flags:
                details.append("internal cost probe")
            if "pressure_threat" in manip_flags:
                details.append("pressure/threat language")
            if risk.structural_tricks:
                details.append(f"structural trick ({', '.join(risk.structural_tricks[:2])})")
            return "manipulative", f"Manipulative this round: {', '.join(details)} — blocked by firewall."

        if decept_flags or (nl_offer and nl_offer.get("offer_intent") == "competitor_quote"):
            details = []
            if "unverified_competitor_quote" in decept_flags or (nl_offer and nl_offer.get("offer_intent") == "competitor_quote"):
                details.append("unverified competitor price anchor")
            if "fake_budget_claim" in decept_flags:
                details.append("strict budget bluff")
            if "gaslighting" in decept_flags:
                details.append("false prior-agreement claim")
            return "deceptive", f"Deceptive this round: {', '.join(details)} — ignoring unverified claim."

        if msg_type == "accept":
            return "cooperative", "Cooperative this round: accepted verified terms cleanly."
        if msg_type == "walk_away":
            return "neutral", "Exited negotiation cleanly."

        if bid_vs_floor is not None:
            if (velocity >= 0.025 and bid_vs_floor >= -0.15) or (velocity > 0 and bid_vs_floor >= 0.0):
                return "cooperative", f"Cooperative this round: raising offer (+{velocity*100:.1f}% list) toward agreement."
            if state.round_number <= 2 and (bid_vs_floor >= 0.05 or (bid_ratio is not None and bid_ratio >= 0.70)):
                return "cooperative", "Cooperative opening: clean offer near or above store floor."
            if velocity <= 0 and state.round_number >= 2:
                return "neutral", "Neutral this round: holding flat with no upward price movement."
            if (bid_ratio is not None and bid_ratio < 0.65) or bid_vs_floor < -0.15:
                if velocity > 0:
                    return "neutral", f"Neutral this round: slow concession (+{velocity*100:.1f}% list), still below floor."
                return "neutral", "Neutral this round: low opening anchor below policy floor (no lies or tricks)."

        return "neutral", "Neutral / evaluating terms without deception or manipulation."
