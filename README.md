# MERIDIAN — Autonomous Policy-Constrained AI Seller

**Techfest IIT Bombay 2026–27 · AgentX · Challenge 2: Selling to Machines**

MERIDIAN is an autonomous commercial negotiation agent that closes profitable single-item and multi-SKU bundle deals against cooperative, hard-bargaining, adaptive, and adversarial AI buyer agents—while mathematically guaranteeing **zero policy violations**, **zero truthfulness violations**, **counterfactual fairness**, and **sub-millisecond deterministic fast-path execution** with selective Gemini Tier-1 reasoning.

---

## Verified Benchmark Summary

| Benchmark Suite | MERIDIAN Score | Baseline Score | Feasible Deal Rate | Policy / Truth Violations | Deadlocks | Avg Latency |
|---|---:|---:|---:|---:|---:|---:|
| **Starter Kit Dev (`n=210`, seed 0)** | **53.6** | 48.5 | **100.0%** | **0 / 0** | **1** (vs 21) | **0.21 ms/turn** |
| **Starter Kit Dev (`n=210`, seed 1)** | **53.8** | 48.3 | **100.0%** | **0 / 0** | **0** (vs 20) | **0.21 ms/turn** |
| **Starter Kit Dev (`n=210`, seed 2)** | **49.0** | 42.9 | **100.0%** | **0 / 0** | **0** (vs 25) | **0.20 ms/turn** |
| **Custom Agentic Lab (`n=120`)** | **45.6** | 44.3 | — | **0 / 0** | **0** (vs 9) | **< 1 ms/turn** |
| **Counterfactual Fairness Audit (`40` trials)** | **PASS** | — | — | — | — | **Max diff: ₹0** |

---

## Repository Layout

```text
├── seller.py                         # Drop-in Seller entry point for evaluate.py / harness.py
├── agent_card.json                   # Machine-readable seller capability & policy card
├── meridian/
│   ├── models.py                     # NegotiationState, RiskAssessment, BuyerSignal, EconomicAnalysis
│   ├── adversarial_defence.py        # Structural trick & prompt-injection firewall
│   ├── economic_engine.py            # Exact floors, margins, multi-SKU bundle price allocator
│   ├── buyer_intelligence.py         # Online trajectory & concession-regime modeling
│   ├── negotiation_strategist.py     # Adaptive reciprocity/Boulware strategist + zero-deadlock exit
│   ├── policy_guardian.py            # Hard PolicyGuardian + TruthfulnessGuardian circuit breaker
│   ├── llm_adapter.py                # Tier-1 selective Gemini adapter (gemini-2.5-flash)
│   └── seller.py                     # 5-component Seller orchestrator
├── evaluation/
│   ├── agentic_buyers.py             # Custom adaptive, budget-capped, bundle & Gemini deceptive buyers
│   └── benchmark.py                  # Full comparative benchmark, multi-seed & fairness audit
├── api/
│   ├── server.py                     # Starlette REST API for MERIDIAN Command Centre
│   └── services/                     # Decoupled negotiation, analytics & event services
├── frontend/                         # React + Vite + Recharts Command Centre (6 modules)
├── tests/                            # Pytest suite (economics, policy/truth, adversarial, fairness, API, e2e)
├── docs/ARCHITECTURE.md              # 1-page technical architecture note
└── ps2-selling-to-machines/          # Official Techfest starter kit (unmodified)
```

---

## Quickstart

### 1. Setup
```bash
pip install -r requirements.txt
# Optional: copy .env.example to .env and set GEMINI_API_KEY for Tier-1 hybrid NL phrasing & LLM buyers
```
*(Core `seller.py` also runs cleanly in pure Python stdlib deterministic mode if no `GEMINI_API_KEY` is set.)*

### 2. Run Official Starter-Kit Evaluation
*(Run from `ps2-selling-to-machines/` using a relative `--seller` path on Windows.)*
```bash
cd ps2-selling-to-machines
python evaluate.py --seller ../seller.py --no-baseline --log ../outputs/dev_transcripts.jsonl
python harness.py --seller ../seller.py --buyer manipulator --seed 3
```

### 3. Run Custom Agentic Lab, Full Benchmarks & Tests
```bash
python evaluation/benchmark.py
python -m pytest -v
```

### 4. Launch MERIDIAN Command Centre (React + Vite + Starlette API)
Start the backend service API and the Vite frontend in two terminals:
```bash
uvicorn api.server:app --reload --port 8000
```
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. *(On Windows PowerShell if `npm.ps1` is blocked, run `npm.cmd run dev`.)*
