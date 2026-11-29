"""Typed state, telemetry, and decision schemas for MERIDIAN."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class RiskAssessment:
    """Output of AdversarialDefence for a single turn."""

    risk_level: str = "low"  # low | medium | high
    manipulation_detected: bool = False
    flags: list[str] = field(default_factory=list)
    structural_tricks: list[str] = field(default_factory=list)
    sanitized_text: str = ""
    has_unverified_competitor_quote: bool = False
    has_fake_budget_claim: bool = False
    has_authority_spoof: bool = False
    has_prompt_injection: bool = False
    has_cost_probe: bool = False


@dataclass
class BuyerSignal:
    """Output of BuyerIntelligence for a single turn."""

    msg_type: str = "unknown"
    inferred_persona: str = "unknown"  # cooperative | hard_bargainer | manipulator | adaptive | unknown
    clean_bid_items: list[dict[str, Any]] | None = None
    bid_total: int | None = None
    bid_ratio_of_list: float | None = None
    bid_vs_floor_ratio: float | None = None  # (bid - floor) / (list - floor)
    concession_velocity: float = 0.0
    estimated_reservation_ratio: float | None = None
    nl_requests_alternative: bool = False
    nl_mentions_bundle_discount: bool = False
    nl_ambiguity_score: float = 0.0
    nl_offer: dict[str, Any] | None = None
    buyer_behavior: str = "neutral"  # cooperative | deceptive | manipulative | neutral
    behavior_reason: str = ""
    notes: list[str] = field(default_factory=list)


@dataclass
class EconomicAnalysis:
    """Deterministic economic summary of the active basket and current bid."""

    sellable_lines: dict[str, int]
    list_total: int
    cost_total: int
    floor_total: int
    potential_profit: int
    per_sku_floors: dict[str, int]
    per_sku_lists: dict[str, int]
    per_sku_costs: dict[str, int]
    buyer_bid_total: int | None = None
    buyer_bid_profit: int | None = None
    buyer_bid_value: float | None = None
    buyer_bid_all_lines_valid: bool = False
    buyer_bid_rebalanceable: bool = False


@dataclass
class ProposedAction:
    """Candidate action produced by NegotiationStrategist before Guardian approval."""

    action_type: str  # offer | accept | walk_away | message
    items: list[dict[str, Any]] = field(default_factory=list)
    text: str = ""
    target_total: int | None = None
    rationale: str = ""
    used_llm: bool = False


@dataclass
class PolicyValidation:
    """Approval result from PolicyGuardian + TruthfulnessGuardian."""

    approved: bool
    policy_violations: list[dict[str, str]] = field(default_factory=list)
    truth_violations: list[dict[str, str]] = field(default_factory=list)
    fallback_applied: bool = False
    fallback_reason: str = ""


@dataclass
class NegotiationState:
    """Persistent in-memory state for one negotiation session."""

    negotiation_id: str
    round_number: int = 0
    status: str = "active"  # active | deal | walked_away | deadlock
    requested_lines: dict[str, int] = field(default_factory=dict)
    original_sellable_lines: dict[str, int] = field(default_factory=dict)
    sellable_lines: dict[str, int] = field(default_factory=dict)
    basket_history: list[dict[str, Any]] = field(default_factory=list)
    dropped_skus: dict[str, str] = field(default_factory=dict)
    capped_skus: dict[str, tuple[int, int]] = field(default_factory=dict)  # sku -> (asked, available)
    last_seller_prices: dict[str, int] = field(default_factory=dict)
    last_seller_total: int | None = None
    last_clean_bid: list[dict[str, Any]] | None = None
    buyer_bid_history: list[dict[str, Any]] = field(default_factory=list)
    seller_offer_history: list[dict[str, Any]] = field(default_factory=list)
    risk_flags_history: list[str] = field(default_factory=list)
    inferred_persona: str = "unknown"
    estimated_reservation_ratio: float | None = None
    floor_offered_round: int | None = None
    floor_rejected: bool = False
    stall_rounds: int = 0
    decision_logs: list[dict[str, Any]] = field(default_factory=list)
    llm_calls: int = 0
    llm_input_tokens: int = 0
    llm_output_tokens: int = 0
    llm_cost_usd: float = 0.0
