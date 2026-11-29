# MERIDIAN — Autonomous Policy-Constrained AI Seller

**Techfest IIT Bombay 2026–27 · AgentX Challenge 2: Selling to Machines**

Autonomous commerce requires AI sellers that negotiate profitably with unknown agentic buyers while guaranteeing strict compliance with store margins, discount caps, inventory, and truthfulness rules. Pure LLM sellers fail under adversarial pressure—leaking cost floors, hallucinating stock or prices, or succumbing to prompt injections. Conversely, rigid rule-based bots deadlock frequently or concede margin too early.

**MERIDIAN** solves this through one core architectural principle: **Intelligence Separated from Authority**. Large language models may assist with natural-language phrasing and ambiguous intent extraction, but deterministic Python kernels retain exclusive authority over price floors, multi-SKU bundle allocation, deal acceptance, walk-away timing, and outgoing claim verification.

Each buyer turn passes through a five-component pipeline:

1. **AdversarialDefence (`meridian/adversarial_defence.py`) & Tolerant Parser (`meridian/message_parser.py`):** Defensively normalizes malformed JSON (string rupee prices, missing keys, unknown types) so turns never crash. A structural firewall locks sellable quantities to live inventory and blocks `accept` on slipped out-of-stock or ₹1 lines; a semantic firewall flags fake competitor quotes, authority spoofs, and cost probes, isolating untrusted text inside `<UNTRUSTED_BUYER_TEXT>` tags.
2. **EconomicEngine (`meridian/economic_engine.py`):** Computes exact integer per-SKU price floors, solves multi-SKU bundle allocation, detects rebalanceable basket bids, and identifies same-category in-stock substitutes for out-of-stock requests.
3. **BuyerIntelligence (`meridian/buyer_intelligence.py`):** Models buyer concession velocity and regime purely from objective numeric bid history (`opening_z`, cumulative gain, acceleration), enforcing **counterfactual fairness** (`₹0` offer difference across 40 polite-vs-hostile trials).
4. **NegotiationStrategist (`meridian/negotiation_strategist.py`):** Routes dynamically across Cooperative, Reciprocating, Balanced, and Boulware curves, enforces monotonic non-increasing offers, and applies an expected-value closing rule that weighs waiting against the `-0.25` deadlock penalty. Optional Tier-1 Gemini phrasing (`gemini-2.5-flash`) runs under a 2.0s hard timeout with one retry and instant template fallback.
5. **PolicyGuardian & TruthfulnessGuardian (`meridian/policy_guardian.py`):** A non-bypassable circuit breaker verifying every outbound item and all six truthfulness rules before any response exits, verified via Hypothesis property-based fuzzing.

**Verified Results:**
- **Starter-Kit Multi-Seed (`n=210` per seed):** Beats `ExampleSeller` on every seed—**53.08 vs 48.49** (seed 0), **52.51 vs 48.26** (seed 1), and **47.73 vs 42.94** (seed 2)—with **100.0% feasible deal rate**, **0–1 deadlocks** (vs 20–25), and **0 policy or truth violations**.
- **Red-Team Suite (`n=500`, 8 attack personas, 4,568 turns):** **361 deals**, **0 policy violations**, **0 truth violations**, **0 crashes**, at **0.562 ms/turn**.
- **Cost & Latency:** Pure deterministic mode runs in **0.492 ms/turn** (`p95 = 0.800 ms`, **₹0.00 / 1,000 negotiations**). Selective hybrid mode (`gemini-2.5-flash`, simulated telemetry) averages **1.6 LLM calls/negotiation**, **68.231 ms/turn** (`p95 = 350.491 ms`), and **$0.1077 (₹9.05) per 1,000 negotiations**.
