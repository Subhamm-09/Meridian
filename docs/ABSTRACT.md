# COUNTER — Autonomous Policy-Constrained Seller Agent

**Techfest IIT Bombay 2026–27 · AgentX Challenge 2: Selling to Machines**

When AI buyer agents negotiate with an online store, pure LLM sellers are one prompt injection away from selling below cost, leaking wholesale prices, or making unsupported claims. Simple rule-based sellers stay safe, but often leave margin on the table or stall into round-10 deadlocks.

**COUNTER** solves this with one clear principle: **separating language intelligence from pricing authority**. Language models can help interpret ambiguous text or phrase natural replies, while deterministic Python modules retain 100% authority over price floors, inventory, deal acceptance, and outgoing claim checks.

### Architecture (5-Stage Pipeline)

Every buyer turn passes through a tolerant message parser (`meridian/message_parser.py`) and five isolated stages:

1. **Adversarial Defence (`meridian/adversarial_defence.py`):** Strips prompt injections, fake manager overrides, and cost probes before any downstream step. Locks quantities to live stock and blocks `accept` on slipped out-of-stock or ₹1 lines.
2. **Economic Engine (`meridian/economic_engine.py`):** Computes exact integer per-SKU price floors (`max(cost / (1 - min_margin), price * (1 - max_discount))`), allocates multi-SKU bundle prices, rebalances valid basket totals, and finds same-category substitutes for out-of-stock items.
3. **Buyer Intelligence (`meridian/buyer_intelligence.py`):** Reads structured bids and natural-language offers (including relative discounts and multi-item text), tracks concession velocity purely from numeric bid history, and classifies per-turn buyer behavior for internal telemetry—without letting buyer tone affect prices.
4. **Negotiation Strategist (`meridian/negotiation_strategist.py`):** Adapts concession curves (Cooperative, Reciprocating, Balanced, Boulware) to numeric bid momentum, enforces monotonic offers, and closes or exits cleanly by round 10 so feasible deals close and infeasible ones never deadlock.
5. **Policy & Truthfulness Guardians (`meridian/policy_guardian.py`):** A non-bypassable final gate verifying every offer item and every outgoing text claim against store data, with instant deterministic fallback if selective Gemini phrasing (`gemini-2.5-flash`, 2.0s timeout) fails or violates a rule.

### Verified Results

- **Official Starter-Kit Dev Suite (`n = 210`):** **53.2** vs **48.5** baseline, **100.0% feasible deal rate (162/162)**, **69.0% margin kept**, **0 policy violations**, **0 truthfulness violations**, and **0 deadlocks** (vs 21).
- **Multi-Seed Stability (630 runs, seeds 0–2):** Beats baseline on every seed (**53.21 vs 48.49**, **52.54 vs 48.26**, **47.74 vs 42.94**) with **100% feasible closure** and **0 deadlocks** on all three seeds (and **0** deadlocks on unseen seeds 42 and 99).
- **Stretch Goals:**
  - **Custom Agentic Buyers (`n = 120`, 8 profiles):** **49.4** vs **48.7** baseline (`0` violations, `0` deadlocks).
  - **Counterfactual Fairness (40 trials):** **PASSED (`₹0` offer difference)** across polite vs hostile buyers.
  - **Red-Team Stress Test (`n = 500`, 8 attack personas):** **0 policy violations, 0 truth violations, 0 crashes** at `0.961 ms/turn`.
  - **Agent Card:** Documented in `docs/AGENT_CARD.md` and `agent_card.json`.
