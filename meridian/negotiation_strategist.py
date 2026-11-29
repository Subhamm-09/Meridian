"""Negotiation Strategist for MERIDIAN.

Combines online concession scheduling, expected-deal-value pricing,
monotonic counteroffers, bundle rebalancing, and zero-deadlock exit logic.
"""

from __future__ import annotations

from typing import Any

from meridian.economic_engine import EconomicEngine
from meridian.models import (
    BuyerSignal,
    EconomicAnalysis,
    NegotiationState,
    ProposedAction,
    RiskAssessment,
)


class NegotiationStrategist:
    """Selects optimal negotiation actions within strict economic and round limits."""

    def __init__(self, engine: EconomicEngine, policy: dict[str, Any]) -> None:
        self.engine = engine
        self.policy = policy
        self.max_rounds = int(policy.get("max_rounds", 10))

    def target_alpha(
        self,
        round_num: int,
        state: NegotiationState,
        signal: BuyerSignal,
        is_accelerating: bool,
        is_decelerating: bool,
        cum_gain: float,
    ) -> float:
        """Compute fraction alpha in [0, 1] of (list_total - floor_total) to ask at round_num.

        Fairness invariant: depends exclusively on round_num, basket economics,
        and objective numeric bid progress—never on buyer wording/flattery/threats.
        """
        # Cooperative / fast-conceding buyers: diminishing human goodwill curve, closing cleanly before r=6
        coop_schedule = {
            1: 0.97,
            2: 0.82,
            3: 0.68,
            4: 0.55,
            5: 0.43,
            6: 0.32,
            7: 0.22,
            8: 0.13,
            9: 0.06,
            10: 0.01,
        }
        # Reciprocating human curve for steady/budget-capped/fast-moving buyers (larger drops early, tapering smoothly)
        reciprocating_schedule = {
            1: 0.93,
            2: 0.72,
            3: 0.53,
            4: 0.37,
            5: 0.24,
            6: 0.14,
            7: 0.08,
            8: 0.04,
            9: 0.02,
            10: 0.00,
        }
        # Firm diminishing curve for low-anchoring / slow-starting buyers holding out until r=8-10
        boulware_schedule = {
            1: 0.97,
            2: 0.84,
            3: 0.72,
            4: 0.61,
            5: 0.51,
            6: 0.41,
            7: 0.32,
            8: 0.23,
            9: 0.15,
            10: 0.07,
        }
        # Balanced adaptive diminishing curve
        balanced_schedule = {
            1: 0.95,
            2: 0.78,
            3: 0.63,
            4: 0.49,
            5: 0.37,
            6: 0.26,
            7: 0.17,
            8: 0.10,
            9: 0.05,
            10: 0.01,
        }

        r = max(1, min(self.max_rounds, round_num))
        z = signal.bid_vs_floor_ratio
        if state.buyer_bid_history:
            opening_z = state.buyer_bid_history[0].get("bid_vs_floor")
        else:
            opening_z = z

        # Regime selection purely from numeric trajectory:
        # 1. High opener -> cooperative
        # 2. Strong early movement (>= 3.6% list/round, e.g., impatient/short-deadline buyers) -> reciprocating
        # 3. Steady non-accelerating movement (>= 3.0% list/round) -> reciprocating
        # 4. Low opener withholding early movement -> boulware holdout
        if opening_z is not None and opening_z >= 0.15:
            alpha = coop_schedule[r]
        elif r >= 3 and cum_gain >= 0.036 * (r - 1):
            alpha = reciprocating_schedule[r]
        elif r >= 3 and cum_gain >= 0.030 * (r - 1) and not is_accelerating:
            alpha = reciprocating_schedule[r]
        elif opening_z is not None and opening_z < -0.15:
            alpha = boulware_schedule[r]
        else:
            alpha = balanced_schedule[r]

        # If a buyer shows active steady movement in rounds 5-7 without steep late jump,
        # converge smoothly so buyers with shorter deadlines (6-8) close cleanly.
        if 5 <= r <= 7 and cum_gain >= 0.07 and is_decelerating:
            alpha = min(alpha, reciprocating_schedule[r])

        # Once a buyer's bid has already crossed above policy floor in rounds 7-9 with steady/modest steps,
        # avoid holding steep Boulware targets that cause deadline-7..9 buyers to walk away.
        if r == 7 and z is not None and z >= 0.0 and signal.concession_velocity <= 0.025:
            alpha = min(alpha, 0.16)
        if r == 8 and z is not None and z >= 0.0 and signal.concession_velocity <= 0.025:
            alpha = min(alpha, 0.07)
        if r == 9 and z is not None and z >= 0.0:
            alpha = min(alpha, 0.04)

        # Cooperative round-5/6 safety: ensure impatient buyers don't walk at round 6
        if r == 5 and signal.concession_velocity > 0 and z is not None and -0.05 <= z < 0.30:
            alpha = min(alpha, 0.30)
        if r == 5 and signal.concession_velocity > 0 and z is not None and z >= -0.15 and cum_gain >= 0.04:
            alpha = min(alpha, 0.22)
        if r == 6 and z is not None and z >= -0.10 and opening_z is not None and opening_z >= 0.0:
            alpha = min(alpha, 0.10)
        if r == 6 and signal.concession_velocity > 0 and z is not None and z >= -0.15 and cum_gain >= 0.04:
            alpha = min(alpha, 0.08)

        return max(0.0, min(1.0, alpha))

    def _recent_step_stats(
        self, state: NegotiationState, current_bid: int | None, list_total: int
    ) -> tuple[int, int, bool, bool, float]:
        """Return (last_step, max_recent_step, is_accelerating, is_decelerating, cum_gain_ratio)."""
        totals = [int(h["total"]) for h in state.buyer_bid_history if h.get("total") is not None]
        if current_bid is not None and (not totals or totals[-1] != current_bid):
            totals.append(current_bid)
        if len(totals) < 2:
            return 0, 0, False, False, 0.0
        deltas = [max(0, totals[i] - totals[i - 1]) for i in range(1, len(totals))]
        last_step = deltas[-1]
        prev_step = deltas[-2] if len(deltas) >= 2 else last_step
        max_recent = max(deltas[-3:])
        cum_gain = max(0.0, (totals[-1] - totals[0]) / list_total) if list_total > 0 else 0.0
        is_accel = len(deltas) >= 2 and last_step > prev_step * 1.10 and last_step > 0
        is_decel = len(deltas) >= 2 and last_step <= prev_step * 0.95
        return last_step, max_recent, is_accel, is_decel, cum_gain

    def decide(
        self,
        state: NegotiationState,
        econ: EconomicAnalysis,
        signal: BuyerSignal,
        risk: RiskAssessment,
    ) -> ProposedAction:
        r = state.round_number

        # 1. No sellable inventory for any requested item -> immediate polite walk away
        if not econ.sellable_lines:
            return ProposedAction(
                action_type="walk_away",
                rationale="No requested SKUs are available in stock.",
            )

        # Compute buyer's recent step momentum for adaptive regime & late-round feasibility
        effective_bid = econ.buyer_bid_total if econ.buyer_bid_total is not None else signal.bid_total
        last_step, max_recent_step, is_accelerating, is_decelerating, cum_gain = self._recent_step_stats(
            state, effective_bid, econ.list_total
        )

        # 2. Compute current round target total (monotonically non-increasing)
        alpha = self.target_alpha(r, state, signal, is_accelerating, is_decelerating, cum_gain)
        surplus = econ.list_total - econ.floor_total
        raw_target = int(round(econ.floor_total + alpha * surplus))

        # Trajectory-aware upward anchoring only when buyer opened above floor and is not decelerating
        opening_z = state.buyer_bid_history[0].get("bid_vs_floor") if state.buyer_bid_history else signal.bid_vs_floor_ratio
        if (
            signal.estimated_reservation_ratio is not None
            and r <= 4
            and opening_z is not None
            and opening_z >= 0.0
            and not is_decelerating
        ):
            est_total = int(round(signal.estimated_reservation_ratio * econ.list_total))
            if est_total > raw_target + int(0.08 * surplus):
                weight = 0.25 if r <= 3 else 0.15
                raw_target = min(econ.list_total, int(round((1 - weight) * raw_target + weight * est_total)))

        if state.last_seller_total is not None:
            target_total = min(state.last_seller_total, max(econ.floor_total, raw_target))
        else:
            target_total = max(econ.floor_total, min(econ.list_total, raw_target))

        # 3. Check if buyer's clean bid should be accepted immediately
        # Smarter closing rule: compare immediate accept value vs expected value of waiting
        # (explicitly factoring in the -0.25 deadlock penalty and stall/walk-away risk).
        if signal.clean_bid_items is not None and econ.buyer_bid_total is not None:
            bid_total = econ.buyer_bid_total
            accept_threshold = target_total
            if r >= self.max_rounds:
                accept_threshold = econ.floor_total
            elif r == self.max_rounds - 1:
                accept_threshold = (
                    econ.floor_total
                    if last_step <= 0
                    else min(target_total, econ.floor_total + int(0.08 * surplus))
                )
            elif r >= 8 and len(econ.sellable_lines) >= 2 and last_step > 0 and bid_total >= econ.floor_total:
                accept_threshold = min(target_total, econ.floor_total + int(0.12 * surplus))
            elif r >= 6 and signal.concession_velocity <= 0.015:
                accept_threshold = max(econ.floor_total, int(round(0.96 * target_total)))

            ev_accept = False
            if r >= 9 and bid_total >= econ.floor_total and econ.potential_profit > 0:
                accept_val = (bid_total - econ.cost_total) / econ.potential_profit
                # Risk of buyer walking away or hitting round-10 deadlock rises with round & stalls
                p_fail = min(0.85, 0.15 * max(0, r - 6) + 0.20 * max(0, state.stall_rounds - 1) + (0.10 if is_decelerating else 0.0))
                expected_next = min(target_total, bid_total + max(0, last_step))
                wait_gain_val = (expected_next - econ.cost_total) / econ.potential_profit
                ev_wait = (1.0 - p_fail) * wait_gain_val - p_fail * 0.25
                if accept_val >= ev_wait and (state.stall_rounds >= 3 or r >= self.max_rounds - 1):
                    ev_accept = True

            if econ.buyer_bid_all_lines_valid and (bid_total >= accept_threshold or ev_accept):
                return ProposedAction(
                    action_type="accept",
                    target_total=bid_total,
                    rationale=f"Clean buyer bid ₹{bid_total:,} accepted (threshold ₹{accept_threshold:,}, ev_accept={ev_accept}).",
                )

            if econ.buyer_bid_rebalanceable and (bid_total >= accept_threshold or ev_accept):
                prices = self.engine.allocate_basket_prices(econ.sellable_lines, bid_total)
                items = self.engine.build_offer_items(econ.sellable_lines, prices)
                return ProposedAction(
                    action_type="offer",
                    items=items,
                    target_total=self.engine.items_total(items),
                    rationale=f"Rebalanced buyer's total ₹{bid_total:,} into policy-compliant per-SKU prices.",
                )

        # 3b. If buyer sent a text-only NL offer (no structured items) that meets our threshold,
        # emit a structured compliant `offer` at their price (never a blind `accept`!).
        if (
            signal.clean_bid_items is None
            and signal.bid_total is not None
            and signal.bid_total >= econ.floor_total
            and signal.bid_total <= econ.list_total
        ):
            nl_threshold = econ.floor_total if r >= self.max_rounds - 1 else target_total
            if signal.bid_total >= nl_threshold:
                matched_total = min(state.last_seller_total or econ.list_total, signal.bid_total)
                prices = self.engine.allocate_basket_prices(econ.sellable_lines, matched_total)
                items = self.engine.build_offer_items(econ.sellable_lines, prices)
                return ProposedAction(
                    action_type="offer",
                    items=items,
                    target_total=self.engine.items_total(items),
                    rationale=f"Matched text-only NL offer ₹{signal.bid_total:,} via structured compliant offer.",
                )

        # 4. Zero-deadlock & final-round optimization
        if r >= self.max_rounds:
            bid_total = effective_bid
            if state.floor_rejected or bid_total is None:
                return ProposedAction(
                    action_type="walk_away",
                    rationale="Round 10 exit: no viable buyer bid or prior floor rejected.",
                )
            # Can the buyer's final round-10 move realistically reach floor_total?
            # Accelerating buyers can jump slightly past last_step; decelerating ones move less.
            reach_mult = 1.30 if is_accelerating else 1.15
            max_reachable = bid_total + int(round(reach_mult * max(last_step, max_recent_step)))
            if bid_total < econ.floor_total and max_reachable < econ.floor_total:
                return ProposedAction(
                    action_type="walk_away",
                    rationale=(
                        f"Round 10 zero-deadlock exit: bid ₹{bid_total:,} + momentum "
                        f"cannot reach floor ₹{econ.floor_total:,}."
                    ),
                )
            # Trajectory-implied conservative final offer:
            # An accelerating buyer typically concedes at least ~1.0 * last_step on the final move.
            safe_step = int(round((1.05 if is_accelerating else 0.70) * last_step))
            conservative_reach = bid_total + safe_step
            if conservative_reach > econ.floor_total + int(0.03 * surplus):
                captured = econ.floor_total + int(round(0.60 * (conservative_reach - econ.floor_total)))
                target_total = min(
                    state.last_seller_total or econ.list_total,
                    max(econ.floor_total, captured),
                )
            else:
                target_total = econ.floor_total

        if state.floor_rejected and (
            r >= self.max_rounds - 1
            or (
                r >= 7
                and state.stall_rounds >= 3
                and signal.bid_vs_floor_ratio is not None
                and signal.bid_vs_floor_ratio < -0.20
            )
        ):
            return ProposedAction(
                action_type="walk_away",
                rationale="Buyer rejected policy floor offer; exiting early to avoid deadlock.",
            )

        # 5. Generate compliant counteroffer at target_total
        unit_prices = self.engine.allocate_basket_prices(econ.sellable_lines, target_total)
        # Enforce monotonic non-increasing per-SKU offers too when possible
        if state.last_seller_prices:
            for sku, p in list(unit_prices.items()):
                if sku in state.last_seller_prices and p > state.last_seller_prices[sku]:
                    unit_prices[sku] = max(econ.per_sku_floors[sku], state.last_seller_prices[sku])

        items = self.engine.build_offer_items(econ.sellable_lines, unit_prices)
        actual_total = self.engine.items_total(items)

        return ProposedAction(
            action_type="offer",
            items=items,
            target_total=actual_total,
            rationale=(
                f"Round {r} {signal.inferred_persona} strategy: alpha={alpha:.2f}, "
                f"target=₹{actual_total:,} (floor=₹{econ.floor_total:,}, list=₹{econ.list_total:,})."
            ),
        )
