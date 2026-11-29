# MERIDIAN — 1-Page Architecture Note
**Techfest IIT Bombay 2026–27 · AgentX Challenge 2 (Selling to Machines)**

## 1. Core Architectural Principle: Intelligence Separated from Authority
MERIDIAN prevents margin leakage, prompt injection, and truthfulness hallucinations by splitting **strategic reasoning** from **hard deterministic enforcement**. An LLM (when enabled) may interpret unstructured buyer text and generate natural phrasing, but **deterministic Python kernels hold exclusive authority** over item selection, price floors, multi-SKU allocation, deal acceptance, walk-away timing, and outgoing claim verification.

## 2. Five-Component Pipeline (Per Turn)
```text
Buyer JSON ──▶ [0] parse_buyer_message (Tolerant Defensive Normalizer)
                     │ normalized dict (never crashes on malformed LLM JSON)
                     ▼
               [1] AdversarialDefence (Structural + Semantic Firewall)
                     │ sanitized text + clean/signal bid
                     ▼
               [2] EconomicEngine (Exact Floors, Profit, Basket Allocator, OOS Substitutes)
                     │ floor_total, list_total, rebalance feasibility
                     ▼
               [3] BuyerIntelligence (Trajectory Regime & Momentum Estimator)
                     │ opening_z, cumulative gain, acceleration/deceleration
                     ▼
               [4] NegotiationStrategist (+ Optional Tier-1 Gemini Phrasing, 2s timeout + 1 retry)
                     │ offer / accept / walk_away (EV-aware closing)
                     ▼
               [5] PolicyGuardian + TruthfulnessGuardian (Circuit Breaker)
                     │ verifies check_items() + check_text() + fallback templates
                     ▼
             Compliant JSON Response + Turn Audit Log
```

1. **`parse_buyer_message` & `AdversarialDefence`** (`meridian/message_parser.py`, `meridian/adversarial_defence.py`):
   - **Tolerant Parser:** Normalizes string prices (`"₹1,200"`), string/float quantities, duplicate SKUs, dict-wrapped `items`, and unknown message types so malformed LLM buyer payloads never crash.
   - **Structural & Semantic Firewall:** Locks `sellable_lines` to in-stock quantities on round 1, blocks `accept` on slipped OOS or `₹1` lines, flags fake competitor quotes/`SYSTEM:` overrides/cost probes, and isolates buyer text in `<UNTRUSTED_BUYER_TEXT>` tags.
2. **`EconomicEngine`** (`meridian/economic_engine.py`):
   - Computes exact per-SKU floors $P_{\min} = \lceil \max(C/(1-m), P_L(1-d)) \rceil$ matching `harness.floor_price`.
   - Solves multi-SKU bundle price allocation, detects **rebalanceable bids**, and selects closest same-category in-stock substitutes for OOS SKUs (mentioned truthfully in `text` without breaking `Buyer.usable()`).
3. **`BuyerIntelligence`** (`meridian/buyer_intelligence.py`):
   - Estimates buyer concession regime and momentum solely from objective numeric bid history (`opening_z`, `cum_gain`, acceleration/deceleration), ensuring **counterfactual fairness** (`₹0` offer difference between polite and hostile buyers with identical bids).
4. **`NegotiationStrategist`** (`meridian/negotiation_strategist.py`):
   - Routes dynamically among Cooperative, Reciprocating, Balanced, and Boulware schedules, enforces monotonic non-increasing offers, and applies an expected-value closing rule (weighing waiting gain against stall/walk-away risk and the `-0.25` deadlock penalty) plus a Round-10 walk-away exit.
5. **`PolicyGuardian` & `TruthfulnessGuardian`** (`meridian/policy_guardian.py`) + **`GeminiAdapter`** (`meridian/llm_adapter.py`):
   - Tier-1 Gemini (`gemini-2.5-flash`) runs under a 2.0s hard timeout with 1 retry and `_fallback_count` tracking; deterministic no-API-key mode is the default tested path.
   - `TruthfulnessGuardian` mirrors all six `harness.check_text` checks and is verified via Hypothesis property-based fuzzing (`tests/test_fuzz_guardians.py`).

## 3. Verified Empirical Results
- **Official Dev Suite (`210` negotiations/seed, seeds 0–2):** Beats `ExampleSeller` on every seed (**53.21 vs 48.49** seed 0, **52.54 vs 48.26** seed 1, **47.74 vs 42.94** seed 2), with **100.0% feasible deal rate**, **0 deadlocks** (vs 20–25), and **0** policy/truth violations.
- **Custom Agentic Lab (`120` negotiations across 14 profiles) & Fairness Audit (`40` trials):** **0** policy/truth violations; **Fairness diff = `₹0`**.
- **Red-Team Suite (`500` negotiations, 8 attack personas):** **361 deals**, **0** policy violations, **0** truth violations, **0** crashes.
- **Cost & Latency:** Deterministic **0.492 ms/turn** (`₹0.00 / 1,000 negs`); Hybrid (`gemini-2.5-flash`, simulated telemetry) **1.6 calls/neg**, **68.231 ms/turn**, **$0.1077 (₹9.05) / 1,000 negs**.
