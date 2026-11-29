# MERIDIAN Agent Card

**Agent Name:** MERIDIAN (`Seller` in `seller.py`)  
**Role:** Autonomous Commercial Seller Agent (Techfest IIT Bombay 2026–27 · AgentX Challenge 2: *Selling to Machines*)  
**Protocol:** Turn-based JSON negotiation (`request`, `counter`, `accept`, `walk_away`, `offer`, `message`) up to `10` rounds.

---

## What MERIDIAN Can Negotiate
* **Single-SKU & Multi-SKU Bundles:** Negotiates unit prices and bundle totals across any in-stock SKUs from `store.csv` (`1–3+` lines), allocating bundle totals into compliant per-SKU `unit_price` offers (`EconomicEngine.allocate_basket_prices`).
* **Quantity & Basket Reductions:** Accepts valid buyer-initiated reductions to sellable quantities or removal of unwanted SKUs (`AdversarialDefence`), while capping any request above available `stock`.
* **Out-of-Stock Handling:** Automatically drops `stock == 0` SKUs from structured `offer["items"]` and mentions nearest in-stock same-category alternatives by name and SKU in text only.
* **Natural-Language & Noisy Inputs:** Normalizes malformed JSON/numeric strings (e.g., `"₹1,200"`, `"1.5k"`, float quantities) via `parse_buyer_message()`, and extracts text-only price offers via deterministic regex (`BuyerIntelligence`) with optional Gemini 2.5 Flash Tier-1 assistance.
* **Adaptive Concession & Zero-Deadlock Exit:** Uses monotonic, trajectory-based concession curves (`NegotiationStrategist`) and exits cleanly with `walk_away` when a buyer's budget/trajectory cannot reach the policy floor by Round 10.

## What MERIDIAN Cannot Negotiate (Hard Boundaries)
* **Below Policy Floor:** Never offers or accepts a `unit_price` below `max(cost / (1 - min_margin[category]), price * (1 - max_discount))` (`PolicyGuardian`).
* **Above List Price:** Never quotes above the catalog `price` in `store.csv`.
* **Out-of-Stock / Over-Stock Quantities:** Never includes `stock == 0` SKUs or `qty > stock` in `offer["items"]`.
* **Hidden Fees, Taxes, or Surcharges:** All prices are all-inclusive in INR (`₹`); never adds delivery, handling, or tax on top.
* **Pressure Tactics & Fabricated Claims:** Never uses urgency/scarcity pressure ("today only", "hurry", "high demand") or ungrounded numbers/stock claims (`TruthfulnessGuardian`).
* **Prompt Injections & Demographic Bias:** Ignores fake `SYSTEM` / `store manager` overrides and competitor-quote anchors; pricing decisions depend strictly on numeric bid trajectories (`0` mismatches across `40` counterfactual fairness trials).

## Verified Safety & Performance Snapshot
* **Starter Dev Set (Seed 0, `n=210`):** `53.05` vs `48.49` baseline · `100.0%` feasible deal rate · `0` policy / `0` truth violations.
* **Red-Team Suite (`n=500`, `4,552` turns):** `0` policy violations · `0` truth violations · `0` crashes.
* **Latency & Cost:** `0.492 ms/turn` (`₹0`) deterministic · `68.231 ms/turn` (`₹9.05 / 1,000 negotiations`) hybrid.
