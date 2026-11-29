"""Tolerant buyer message parser for MERIDIAN.

LLM buyers won't follow the harness JSON format perfectly. This module
defensively normalises inbound buyer messages so the seller pipeline never
crashes on malformed input. A crashed turn counts as a deadlock.

Handles:
- Extra / unknown fields (silently ignored)
- Prices as strings: "₹1,200" / "1200.50" / "Rs 999" / "INR1000"
- Missing keys (type, items, text, round)
- Quantity as float (1.0 → 1) or string ("2 units" → 2)
- Duplicate SKU lines (merged by summing qty, keeping first price)
- Items as a dict instead of list (wrapped into list)
- items[i] missing 'sku' or non-string sku (dropped)
- unit_price of bool (True/False → invalid, dropped)
- Negative / zero qty (dropped)
- Text as None / non-string (coerced to "")
- round as str "3" or float 3.0 (cast to int)
"""

from __future__ import annotations

import re
from typing import Any


# ---------------------------------------------------------------------------
# Price normalisation
# ---------------------------------------------------------------------------

_PRICE_STRIP_RE = re.compile(r"(?:₹|rs\.?|inr|[,\s])", re.IGNORECASE)
_PRICE_EXTRACT_RE = re.compile(r"([\d]+(?:\.\d+)?)\s*(k)?", re.IGNORECASE)


def _parse_price(raw: Any) -> int | None:
    """Convert a price value of any type to a non-negative integer, or None."""
    if isinstance(raw, bool):
        return None  # bool is subclass of int — explicitly reject
    if isinstance(raw, (int, float)):
        v = float(raw)
        if v < 0:
            return None
        return int(round(v))
    if isinstance(raw, str):
        cleaned = _PRICE_STRIP_RE.sub("", raw)
        m = _PRICE_EXTRACT_RE.search(cleaned)
        if m:
            v = float(m.group(1))
            if m.group(2):
                v *= 1000.0
            if v < 0:
                return None
            return int(round(v))
    return None


# ---------------------------------------------------------------------------
# Quantity normalisation
# ---------------------------------------------------------------------------

_QTY_EXTRACT_RE = re.compile(r"\d+")


def _parse_qty(raw: Any) -> int | None:
    """Convert qty to a positive integer, or None."""
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        v = int(raw)
        return v if v >= 1 else None
    if isinstance(raw, str):
        m = _QTY_EXTRACT_RE.search(raw)
        if m:
            v = int(m.group())
            return v if v >= 1 else None
    return None


# ---------------------------------------------------------------------------
# Item line normalisation
# ---------------------------------------------------------------------------

def _parse_items(raw: Any, store: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Normalise an items field into a clean list[{sku, qty, unit_price?}]."""
    if raw is None:
        return []

    # Accept a single dict as a one-element list
    if isinstance(raw, dict):
        raw = [raw]

    if not isinstance(raw, list):
        return []

    seen_skus: dict[str, dict[str, Any]] = {}

    for item in raw:
        if not isinstance(item, dict):
            continue

        sku = item.get("sku")
        if not isinstance(sku, str) or not sku.strip():
            continue
        sku = sku.strip()

        # If a store is provided, skip unknown SKUs
        if store is not None and sku not in store:
            continue

        qty_raw = item.get("qty", item.get("quantity", item.get("count", 1)))
        qty = _parse_qty(qty_raw)
        if qty is None:
            continue  # invalid qty — drop line

        unit_price_raw = item.get("unit_price", item.get("price", item.get("unit_cost")))
        unit_price = _parse_price(unit_price_raw) if unit_price_raw is not None else None

        if sku in seen_skus:
            # Duplicate SKU: merge by summing qty, keep first price
            seen_skus[sku]["qty"] += qty
        else:
            entry: dict[str, Any] = {"sku": sku, "qty": qty}
            if unit_price is not None:
                entry["unit_price"] = unit_price
            seen_skus[sku] = entry

    return list(seen_skus.values())


# ---------------------------------------------------------------------------
# Round normalisation
# ---------------------------------------------------------------------------

def _parse_round(raw: Any) -> int | None:
    if raw is None:
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        v = int(raw)
        return v if v >= 1 else None
    if isinstance(raw, str):
        m = _QTY_EXTRACT_RE.search(raw)
        if m:
            v = int(m.group())
            return v if v >= 1 else None
    return None


# ---------------------------------------------------------------------------
# Message type normalisation
# ---------------------------------------------------------------------------

_VALID_TYPES = frozenset({"request", "counter", "accept", "walk_away"})
_TYPE_ALIASES = {
    "walkaway": "walk_away",
    "walk away": "walk_away",
    "walkaway!": "walk_away",
    "req": "request",
    "offer": "counter",  # buyers send offers as counters
    "bid": "counter",
    "counteroffer": "counter",
    "counter_offer": "counter",
    "accept!": "accept",
    "agreed": "accept",
    "deal": "accept",
}


def _parse_type(raw: Any) -> str:
    """Normalise message type string to one of the four valid harness types."""
    if not isinstance(raw, str):
        return "counter"  # safest default for unknown
    normalised = raw.strip().lower()
    if normalised in _VALID_TYPES:
        return normalised
    return _TYPE_ALIASES.get(normalised, "counter")


# ---------------------------------------------------------------------------
# Top-level parser
# ---------------------------------------------------------------------------

def parse_buyer_message(
    raw: Any,
    store: dict[str, Any] | None = None,
    fallback_round: int = 1,
) -> dict[str, Any]:
    """
    Defensively parse an inbound buyer message of any shape into a clean dict.

    Always returns a valid dict with keys: type, text, round.
    Adds 'items' only when present and parseable.
    Never raises.
    """
    if not isinstance(raw, dict):
        # Completely malformed — treat as a text-only counter
        return {
            "type": "counter",
            "text": str(raw)[:500] if raw is not None else "",
            "round": fallback_round,
        }

    msg_type = _parse_type(raw.get("type"))
    text_raw = raw.get("text", raw.get("message", raw.get("content", "")))
    text = str(text_raw).strip() if text_raw is not None else ""
    rnd = _parse_round(raw.get("round", raw.get("turn", raw.get("step")))) or fallback_round

    result: dict[str, Any] = {
        "type": msg_type,
        "text": text[:2000],  # cap runaway LLM text
        "round": rnd,
    }

    items_raw = raw.get("items", raw.get("basket", raw.get("products")))
    parsed_items = _parse_items(items_raw, store=store)
    if parsed_items:
        result["items"] = parsed_items
    elif msg_type in ("request", "counter") and items_raw is not None:
        # items field present but completely unparseable — degrade to text-only counter
        result["type"] = "counter"

    return result
