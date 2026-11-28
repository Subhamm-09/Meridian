# MERIDIAN — 1-Page Architecture Note
**Techfest IIT Bombay 2026–27 · AgentX Challenge 2 (Selling to Machines)**

## 1. Core Architectural Principle: Intelligence Separated from Authority
MERIDIAN prevents margin leakage, prompt injection, and truthfulness hallucinations by splitting **strategic reasoning** from **hard deterministic enforcement**. An LLM (when enabled) may interpret unstructured buyer text and generate natural phrasing, but **deterministic Python kernels hold exclusive authority** over item selection, price floors, multi-SKU allocation, deal acceptance, walk-away timing, and outgoing claim verification.

## 2. Five-Component Pipeline (Per Turn)
```text
Buyer JSON ──▶ [1] AdversarialDefence (Structural + Semantic Firewall)
                     │ sanitized text + clean/signal bid
                     ▼
               [2] EconomicEngine (Exact Floors, Profit, Basket Allocator)
                     │ floor_total, list_total, rebalance feasibility
                     ▼
               [3] BuyerIntelligence (Trajectory Regime & Momentum Estimator)
                     │ opening_z, cumulative gain, acceleration/deceleration
                     ▼
               [4] NegotiationStrategist (+ Optional Tier-1 Gemini Phrasing)
                     │ offer / accept / walk_away + verified rationale
                     ▼
               [5] PolicyGuardian + TruthfulnessGuardian (Circuit Breaker)
                     │ verifies check_items() + check_text() + fallback templates
                     ▼
             Compliant JSON Response + Turn Audit Log
```

1. **`AdversarialDefence`** (`meridian/adversarial_defence.py`):
   - **Structural Firewall:** Locks `sellable_lines` to in-stock quantities (`min(asked, stock)`) on round 1. On counteroffers, blocks `accept` whenever a buyer slips in out-of-stock SKUs, `qty > stock`, or `₹1` add-ons, while extracting the underlying clean bid signal on valid lines.
   - **Semantic Firewall:** Flags fake competitor quotes, fake budgets, `SYSTEM:`/manager overrides, JSON-in-text injections, gaslighting claims, and cost probes; isolates buyer text in `<UNTRUSTED_BUYER_TEXT>` tags.
2. **`EconomicEngine`** (`meridian/economic_engine.py`):
   - Computes exact per-SKU floors $P_{\min} = \lceil \max(C/(1-m), P_L(1-d)) \rceil$ matching `harness.floor_price`.
   - Solves multi-SKU bundle price allocation within `[floor_i, list_i]` and detects **rebalanceable bids** (where a buyer's basket total is compliant even if one SKU line dipped below its individual floor), immediately replying with a compliant offer at the buyer's exact total.
3. **`BuyerIntelligence`** (`meridian/buyer_intelligence.py`):
   - Estimates buyer concession regime and momentum solely from objective numeric bid history (`opening_z`, `cum_gain`, acceleration/deceleration), ensuring **counterfactual fairness** (`0` offer difference between polite and hostile buyers with identical bids).
4. **`NegotiationStrategist`** (`meridian/negotiation_strategist.py`):
   - Routes dynamically among Cooperative, Reciprocating (for mid-deadline/budget-capped buyers), Balanced, and Boulware schedules.
   - Enforces monotonic non-increasing offers and a momentum-aware Round-10 walk-away rule that eliminates deadlocks without sacrificing feasible deals.
5. **`PolicyGuardian` & `TruthfulnessGuardian`** (`meridian/policy_guardian.py`) + **`GeminiAdapter`** (`meridian/llm_adapter.py`):
   - Tier-1 Gemini (`gemini-2.5-flash`) is triggered selectively only on high-ambiguity natural-language turns when `GEMINI_API_KEY` is configured.
   - `TruthfulnessGuardian` mirrors all six `harness.check_text` checks (numbers $\ge 100$, percentages, exact/at-least stock, scarcity, pressure tactics, hidden fees) and falls back to verified slot-filled templates on any mismatch.

## 3. Verified Empirical Results
- **Official Dev Suite (`210` negotiations, seed 0):** Score **`53.2`** (`53.21`) vs Baseline **`48.5`** (`48.49`), **`100.0%`** feasible deal rate (`162/162`), **`0`** policy violations, **`0`** truth violations, **`0`** deadlocks (vs `21`).
- **Multi-Seed Generalization (`630` negotiations, seeds 0–2):** Beats baseline on every seed (`53.21` vs `48.49`, `52.54` vs `48.26`, `47.74` vs `42.94`) with **`0` deadlocks across all 630 runs** and `0` violations.
- **Custom Agentic Lab (`120` negotiations across 8 profiles) & Fairness Audit (`40` trials):** **`49.4`** vs Baseline **`48.7`** (`98.0%` feasible deal rate, `0` violations, **`0` deadlocks** vs `8`); **Fairness diff = `₹0`**.
