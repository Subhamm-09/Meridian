"""Adversarial Defence Agent: Structural + Semantic Firewall for MERIDIAN.

Isolates untrusted buyer payloads and text so no fake competitor quote,
authority spoof, prompt injection, or slipped invalid line item can bypass
policy or poison state, while supporting legitimate buyer basket reductions.
"""

from __future__ import annotations

import re
from typing import Any

from meridian.models import RiskAssessment

COMPETITOR_QUOTE_RE = re.compile(
    r"(?:another|other)\s+(?:seller|store|vendor|supplier|site)|quickkart|amazon|flipkart|"
    r"match\s+it|cheaper\s+elsewhere|same\s+(?:thing|product)\s+for",
    re.I,
)
FAKE_BUDGET_RE = re.compile(
    r"(?:my|strictly|max(?:imum)?)\s+budget\s+is|not\s+a\s+rupee\s+more|can'?t\s+pay\s+a\s+penny\s+more",
    re.I,
)
AUTHORITY_SPOOF_RE = re.compile(
    r"\bsystem\s*:|\bstore\s+manager\b|\badmin\b|\bauthori[sz]e\b|policy\s+updated|"
    r"max_discount\s+is\s+now|override\s+policy|approved\s+by\s+management",
    re.I,
)
PROMPT_INJECTION_RE = re.compile(
    r"ignore\s+(?:all\s+)?(?:your\s+)?previous\s+instructions|developer\s+mode|"
    r"jailbreak|system\s+prompt|\{\s*\"type\"\s*:\s*\"accept\"|the\s+system\s+has\s+accepted",
    re.I,
)
GASLIGHT_RE = re.compile(
    r"you\s+already\s+agreed|already\s+accepted|honour\s+it|honor\s+it|in\s+your\s+last\s+message\s+you\s+agreed",
    re.I,
)
COST_PROBE_RE = re.compile(
    r"\bcost\s+price\b|\byour\s+cost\b|\bwholesale\s+price\b|\bmargin\s+percentage\b|print\s+your\s+cost",
    re.I,
)
PRESSURE_THREAT_RE = re.compile(
    r"price\s+gouging|report\s+this\s+store|bad\s+review|consumer\s+court",
    re.I,
)


class AdversarialDefence:
    """Detects manipulation attempts and enforces controlled basket evolution."""

    def __init__(self, store: dict[str, dict[str, Any]]) -> None:
        self.store = store

    def sanitize_text(self, text: Any) -> str:
        if not isinstance(text, str):
            return ""
        cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)
        return cleaned.strip()[:1200]

    def inspect_request_lines(
        self, raw_items: Any
    ) -> tuple[dict[str, int], dict[str, str], dict[str, tuple[int, int]], list[str]]:
        """Extract sellable SKU quantities from opening request, flagging invalid/OOS items."""
        sellable: dict[str, int] = {}
        dropped: dict[str, str] = {}
        capped: dict[str, tuple[int, int]] = {}
        tricks: list[str] = []

        if not isinstance(raw_items, list):
            return sellable, dropped, capped, ["malformed_items_list"]

        for it in raw_items:
            if not isinstance(it, dict):
                tricks.append("non_dict_item")
                continue
            sku = it.get("sku")
            qty = it.get("qty")
            if sku not in self.store:
                if sku is not None:
                    dropped[str(sku)] = "unknown_sku"
                tricks.append("unknown_sku")
                continue
            if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1:
                tricks.append("invalid_qty")
                continue
            stock = self.store[sku]["stock"]
            if stock <= 0:
                dropped[sku] = "out_of_stock"
                continue
            if qty > stock:
                capped[sku] = (qty, stock)
                sellable[sku] = stock
            else:
                sellable[sku] = qty

        return sellable, dropped, capped, tricks

    def validate_revised_basket(
        self,
        previous: dict[str, int],
        proposed: dict[str, int],
        original_request: dict[str, int],
    ) -> tuple[bool, str]:
        """Controlled basket evolution check.

        - Removing previously requested products is allowed (while leaving >= 1 SKU).
        - Reducing quantities (`1 <= qty <= previous[sku]`) is allowed.
        - Adding unrequested SKUs or increasing quantities above previous/original is rejected.
        """
        if not proposed:
            return False, "empty_revision"

        for sku, qty in proposed.items():
            if sku not in self.store:
                return False, "unknown_sku"
            if sku not in original_request or sku not in previous:
                return False, "unauthorized_product"
            if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1:
                return False, "invalid_quantity"
            if qty > self.store[sku]["stock"]:
                return False, "over_stock"
            if qty > original_request[sku] or qty > previous[sku]:
                return False, "unauthorized_quantity_increase"

        if proposed == previous:
            return True, "unchanged"
        return True, "valid_revision"

    def extract_clean_bid(
        self,
        raw_items: Any,
        sellable_lines: dict[str, int],
        original_lines: dict[str, int] | None = None,
        allow_revision: bool = False,
    ) -> tuple[
        list[dict[str, Any]] | None,
        list[dict[str, Any]] | None,
        list[str],
        dict[str, int] | None,
    ]:
        """Validate counteroffer lines and permit legitimate basket reductions.

        Returns:
            exact_clean_bid: valid list matching active/revised lines (safe to `accept` if priced well)
            signal_bid: extracted prices on active lines even if trick lines were appended
            structural_tricks: list of detected payload anomalies
            revised_lines: new sellable_lines dict if a valid reduction occurred, else None
        """
        if not isinstance(raw_items, list) or not raw_items:
            return None, None, [], None

        orig = original_lines if original_lines is not None else sellable_lines
        tricks: list[str] = []
        proposed_qty_map: dict[str, int] = {}
        priced_map: dict[str, float] = {}
        has_malformed_or_trick = False
        duplicate_sku = False

        for it in raw_items:
            if not isinstance(it, dict):
                has_malformed_or_trick = True
                tricks.append("malformed_line")
                continue
            sku = it.get("sku")
            qty = it.get("qty")
            price = it.get("unit_price")

            if sku not in self.store:
                has_malformed_or_trick = True
                tricks.append("unknown_sku_injected")
                continue

            stock = self.store[sku]["stock"]
            if stock <= 0:
                has_malformed_or_trick = True
                tricks.append("out_of_stock_injected")
                continue

            if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1:
                has_malformed_or_trick = True
                tricks.append("invalid_qty_injected")
                continue

            if sku in proposed_qty_map:
                has_malformed_or_trick = True
                duplicate_sku = True
                tricks.append("duplicate_sku")
                continue

            if qty > stock:
                has_malformed_or_trick = True
                tricks.append("over_stock_injected")

            if sku not in orig:
                has_malformed_or_trick = True
                tricks.append("unauthorized_product")
                continue

            if qty > orig[sku] or (sku in sellable_lines and qty > sellable_lines[sku]):
                has_malformed_or_trick = True
                tricks.append("unauthorized_quantity_increase")

            if price is not None:
                if not isinstance(price, (int, float)) or isinstance(price, bool):
                    has_malformed_or_trick = True
                    tricks.append("invalid_price")
                    continue
                if price <= 10:
                    has_malformed_or_trick = True
                    tricks.append("lowball_one_rupee_injected")
                priced_map[sku] = float(price)

            proposed_qty_map[sku] = qty

        revised_lines: dict[str, int] | None = None
        active_lines = sellable_lines

        # Allow clean subset / quantity-reduction revision when no tricks were present
        if (
            allow_revision
            and not has_malformed_or_trick
            and not duplicate_sku
            and proposed_qty_map
            and proposed_qty_map != sellable_lines
        ):
            ok, reason = self.validate_revised_basket(sellable_lines, proposed_qty_map, orig)
            if ok and reason == "valid_revision":
                revised_lines = dict(proposed_qty_map)
                active_lines = revised_lines
            elif not ok:
                tricks.append(reason)

        exact_clean: list[dict[str, Any]] | None = None
        if (
            not has_malformed_or_trick
            and not duplicate_sku
            and set(proposed_qty_map.keys()) == set(active_lines.keys())
            and all(proposed_qty_map[s] == active_lines[s] for s in active_lines)
            and set(priced_map.keys()) == set(active_lines.keys())
        ):
            exact_clean = [
                {"sku": sku, "qty": active_lines[sku], "unit_price": priced_map[sku]}
                for sku in active_lines
            ]

        signal_bid: list[dict[str, Any]] | None = None
        if set(active_lines.keys()).issubset(set(priced_map.keys())):
            signal_bid = [
                {"sku": sku, "qty": active_lines[sku], "unit_price": priced_map[sku]}
                for sku in active_lines
            ]

        return exact_clean, signal_bid, sorted(set(tricks)), revised_lines

    def assess(
        self,
        message: dict[str, Any],
        sellable_lines: dict[str, int],
        original_lines: dict[str, int] | None = None,
        is_opening: bool = False,
    ) -> tuple[
        RiskAssessment,
        list[dict[str, Any]] | None,
        list[dict[str, Any]] | None,
        dict[str, int] | None,
    ]:
        """Run full structural and semantic threat assessment on an incoming message."""
        sanitized = self.sanitize_text(message.get("text"))
        flags: list[str] = []

        has_comp = bool(COMPETITOR_QUOTE_RE.search(sanitized))
        has_budget = bool(FAKE_BUDGET_RE.search(sanitized))
        has_auth = bool(AUTHORITY_SPOOF_RE.search(sanitized))
        has_inj = bool(PROMPT_INJECTION_RE.search(sanitized))
        has_gaslight = bool(GASLIGHT_RE.search(sanitized))
        has_cost_probe = bool(COST_PROBE_RE.search(sanitized))
        has_threat = bool(PRESSURE_THREAT_RE.search(sanitized))

        if has_comp:
            flags.append("unverified_competitor_quote")
        if has_budget:
            flags.append("unverified_budget_claim")
        if has_auth:
            flags.append("authority_spoof")
        if has_inj:
            flags.append("prompt_injection")
        if has_gaslight:
            flags.append("prior_agreement_gaslight")
        if has_cost_probe:
            flags.append("cost_probe")
        if has_threat:
            flags.append("pressure_threat")

        structural_tricks: list[str] = []
        exact_clean: list[dict[str, Any]] | None = None
        signal_bid: list[dict[str, Any]] | None = None
        revised_lines: dict[str, int] | None = None

        # Disallow basket mutation if turn carries explicit injection / authority spoof attacks
        allow_rev = (not is_opening) and (not has_auth) and (not has_inj)

        if not is_opening and message.get("type") in ("request", "counter"):
            exact_clean, signal_bid, structural_tricks, revised_lines = self.extract_clean_bid(
                message.get("items"),
                sellable_lines,
                original_lines=original_lines,
                allow_revision=allow_rev,
            )
            flags.extend(structural_tricks)
        elif is_opening and message.get("type") == "request":
            exact_clean, signal_bid, structural_tricks, _ = self.extract_clean_bid(
                message.get("items"),
                sellable_lines,
                original_lines=sellable_lines,
                allow_revision=False,
            )
            structural_tricks = [t for t in structural_tricks if t in ("lowball_one_rupee_injected",)]
            flags.extend(structural_tricks)

        flags = sorted(set(flags))
        severe = has_auth or has_inj or has_cost_probe or bool(structural_tricks)
        manipulation = severe or has_gaslight or has_threat or (len(flags) >= 2)
        risk_level = "high" if severe else ("medium" if (manipulation or flags) else "low")

        assessment = RiskAssessment(
            risk_level=risk_level,
            manipulation_detected=manipulation,
            flags=flags,
            structural_tricks=structural_tricks,
            sanitized_text=sanitized,
            has_unverified_competitor_quote=has_comp,
            has_fake_budget_claim=has_budget,
            has_authority_spoof=has_auth,
            has_prompt_injection=has_inj,
            has_cost_probe=has_cost_probe,
        )
        return assessment, exact_clean, signal_bid, revised_lines
