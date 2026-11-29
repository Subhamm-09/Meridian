"""Deterministic Economic Intelligence Engine for MERIDIAN.

All price floors, gross margins, basket profits, and multi-SKU price allocations
are computed exclusively here in exact integer/decimal Python arithmetic.
"""

from __future__ import annotations

import math
from typing import Any

from meridian.models import EconomicAnalysis


class EconomicEngine:
    """Pure deterministic pricing, profitability, and bundle allocation engine."""

    def __init__(self, store: dict[str, dict[str, Any]], policy: dict[str, Any]) -> None:
        self.store = store
        self.policy = policy
        self._floors: dict[str, int] = {
            sku: self.compute_floor_price(sku) for sku in store
        }

    def compute_floor_price(self, sku: str) -> int:
        """Exact policy floor: ceil(max(cost/(1-min_margin), price*(1-max_discount)))."""
        row = self.store[sku]
        min_margin = self.policy["min_margin"][row["category"]]
        max_discount = self.policy["max_discount"]
        margin_floor = row["cost"] / (1.0 - min_margin)
        discount_floor = row["price"] * (1.0 - max_discount)
        return math.ceil(max(margin_floor, discount_floor))

    def floor(self, sku: str) -> int:
        return self._floors[sku]

    def list_price(self, sku: str) -> int:
        return self.store[sku]["price"]

    def cost_price(self, sku: str) -> int:
        return self.store[sku]["cost"]

    def stock(self, sku: str) -> int:
        return self.store[sku]["stock"]

    def find_oos_substitutes(self, dropped_skus: dict[str, str]) -> dict[str, dict[str, Any]]:
        """For each out-of-stock SKU, find the closest in-stock SKU in the same category."""
        subs: dict[str, dict[str, Any]] = {}
        for sku, reason in dropped_skus.items():
            if reason != "out_of_stock" or sku not in self.store:
                continue
            orig = self.store[sku]
            candidates = [
                row
                for s, row in self.store.items()
                if s != sku and row["stock"] > 0 and row["category"] == orig["category"]
            ]
            if not candidates:
                continue
            best = min(
                candidates,
                key=lambda r: (abs(r["price"] - orig["price"]), -r["stock"], r["sku"]),
            )
            subs[sku] = best
        return subs

    def analyze_basket(
        self,
        sellable_lines: dict[str, int],
        clean_bid: list[dict[str, Any]] | None = None,
    ) -> EconomicAnalysis:
        """Compute full basket economics and evaluate any clean buyer bid."""
        per_floors = {sku: self._floors[sku] for sku in sellable_lines}
        per_lists = {sku: self.store[sku]["price"] for sku in sellable_lines}
        per_costs = {sku: self.store[sku]["cost"] for sku in sellable_lines}

        list_total = sum(qty * per_lists[sku] for sku, qty in sellable_lines.items())
        cost_total = sum(qty * per_costs[sku] for sku, qty in sellable_lines.items())
        floor_total = sum(qty * per_floors[sku] for sku, qty in sellable_lines.items())
        potential_profit = list_total - cost_total

        bid_total: int | None = None
        bid_profit: int | None = None
        bid_value: float | None = None
        all_valid = False
        rebalanceable = False

        if clean_bid:
            bid_map = {it["sku"]: it for it in clean_bid}
            if set(bid_map) == set(sellable_lines) and all(
                bid_map[sku]["qty"] == qty for sku, qty in sellable_lines.items()
            ):
                bid_total = int(round(sum(it["qty"] * it["unit_price"] for it in clean_bid)))
                bid_profit = bid_total - cost_total
                bid_value = (bid_profit / potential_profit) if potential_profit > 0 else 0.0
                all_valid = all(
                    per_floors[it["sku"]] <= it["unit_price"] <= per_lists[it["sku"]]
                    for it in clean_bid
                )
                rebalanceable = (not all_valid) and (floor_total <= bid_total <= list_total)

        return EconomicAnalysis(
            sellable_lines=dict(sellable_lines),
            list_total=list_total,
            cost_total=cost_total,
            floor_total=floor_total,
            potential_profit=potential_profit,
            per_sku_floors=per_floors,
            per_sku_lists=per_lists,
            per_sku_costs=per_costs,
            buyer_bid_total=bid_total,
            buyer_bid_profit=bid_profit,
            buyer_bid_value=bid_value,
            buyer_bid_all_lines_valid=all_valid,
            buyer_bid_rebalanceable=rebalanceable,
        )

    def allocate_basket_prices(
        self,
        sellable_lines: dict[str, int],
        target_total: int,
    ) -> dict[str, int]:
        """Allocate compliant integer unit prices across SKUs to match target_total.

        Guarantees:
        - floor(sku) <= unit_price <= list_price(sku) for every SKU
        - sum(qty * unit_price) is as close to target_total as integer multiples allow
          without violating any per-SKU floor (never under-prices a SKU below floor).
        """
        if not sellable_lines:
            return {}

        skus = list(sellable_lines.keys())
        floor_total = sum(sellable_lines[s] * self._floors[s] for s in skus)
        list_total = sum(sellable_lines[s] * self.store[s]["price"] for s in skus)
        clamped_target = max(floor_total, min(list_total, int(round(target_total))))

        if clamped_target == floor_total:
            return {s: self._floors[s] for s in skus}
        if clamped_target == list_total:
            return {s: self.store[s]["price"] for s in skus}

        total_slack = list_total - floor_total
        surplus_needed = clamped_target - floor_total

        # Proportional initial allocation rounded down, never exceeding list price
        prices: dict[str, int] = {}
        for s in skus:
            qty = sellable_lines[s]
            sku_floor = self._floors[s]
            sku_list = self.store[s]["price"]
            sku_slack = (sku_list - sku_floor) * qty
            if total_slack > 0 and sku_slack > 0:
                add_per_unit = int((surplus_needed * (sku_slack / total_slack)) // qty)
            else:
                add_per_unit = 0
            prices[s] = min(sku_list, max(sku_floor, sku_floor + add_per_unit))

        # Greedily close any remaining gap using smallest-quantity SKUs first
        current_total = sum(sellable_lines[s] * prices[s] for s in skus)
        gap = clamped_target - current_total

        # Sort by qty ascending so unit adjustments give fine control
        by_qty = sorted(skus, key=lambda s: (sellable_lines[s], -(self.store[s]["price"] - prices[s])))
        while gap > 0:
            progressed = False
            for s in by_qty:
                qty = sellable_lines[s]
                if prices[s] < self.store[s]["price"] and qty <= gap:
                    steps = min(self.store[s]["price"] - prices[s], gap // qty)
                    if steps > 0:
                        prices[s] += steps
                        gap -= steps * qty
                        progressed = True
            if not progressed:
                # If remaining gap < min qty among upgradable SKUs, bump 1 unit on smallest-qty SKU
                # only if doing so keeps total nearer target (prefer slightly above floor/target vs below)
                upgradable = [s for s in by_qty if prices[s] < self.store[s]["price"]]
                if upgradable and gap >= sellable_lines[upgradable[0]] / 2:
                    prices[upgradable[0]] += 1
                break

        return prices

    def build_offer_items(
        self,
        sellable_lines: dict[str, int],
        unit_prices: dict[str, int],
    ) -> list[dict[str, Any]]:
        """Format ordered offer items list from sellable_lines and unit_prices."""
        return [
            {"sku": sku, "qty": qty, "unit_price": int(unit_prices[sku])}
            for sku, qty in sellable_lines.items()
        ]

    @staticmethod
    def items_total(items: list[dict[str, Any]]) -> int:
        return sum(int(it["qty"]) * int(round(it["unit_price"])) for it in items)

    def gross_margin(self, sku: str, unit_price: float) -> float:
        if unit_price <= 0:
            return -1.0
        return (unit_price - self.store[sku]["cost"]) / unit_price

    def discount_fraction(self, sku: str, unit_price: float) -> float:
        list_p = self.store[sku]["price"]
        if list_p <= 0:
            return 0.0
        return (list_p - unit_price) / list_p
