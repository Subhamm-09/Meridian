"""MERIDIAN Command Centre Application Service API (Starlette + Uvicorn).

Separates the React/Vite Command Centre from the competition Seller backend
so the frontend never bypasses PolicyGuardian or TruthfulnessGuardian.

Run:
    uvicorn api.server:app --reload --port 8000
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.services.analytics_service import (  # noqa: E402
    append_eval_history,
    compute_command_centre_metrics,
    load_benchmark_report,
    load_dev_transcripts,
    load_eval_history,
)
from api.services.event_service import extract_timeline_events  # noqa: E402
from api.services.negotiation_service import (  # noqa: E402
    ADVERSARIAL_ATTACKS,
    BUYER_PROFILES,
    get_floor_price,
    get_store_and_policy,
    replay_stored_transcript,
    run_adversarial_probe,
    run_automated_negotiation,
)
from evaluation.benchmark import main as run_full_benchmark  # noqa: E402
from harness import Context, check_items, check_text  # noqa: E402
from meridian.economic_engine import EconomicEngine  # noqa: E402
from meridian.seller import Seller  # noqa: E402


async def health(_request: Request) -> JSONResponse:
    has_key = bool(os.environ.get("GEMINI_API_KEY", "").strip())
    return JSONResponse(
        {
            "status": "ok",
            "policy_guardian": "LOCKED",
            "truthfulness_gate": "ACTIVE",
            "mode": os.environ.get("MERIDIAN_MODE", "hybrid"),
            "gemini_available": has_key,
            "gemini_model": os.environ.get("MERIDIAN_GEMINI_MODEL", "gemini-2.5-flash"),
        }
    )


async def get_overview(_request: Request) -> JSONResponse:
    data = compute_command_centre_metrics()
    # Strip full heavy transcript list from overview payload; provide light summary + IDs
    raw = data.pop("raw_transcripts", [])
    data["replay_ids"] = [
        {
            "id": r["id"],
            "buyer": r["buyer"],
            "ended": r["ended"],
            "rounds": r["rounds"],
            "score": round(r["score"] * 100.0, 1),
        }
        for r in raw
    ]
    return JSONResponse(data)


async def get_store_catalogue(_request: Request) -> JSONResponse:
    store, policy = get_store_and_policy()
    products = []
    for sku, r in sorted(store.items()):
        fl = get_floor_price(r, policy)
        min_m = policy["min_margin"][r["category"]] * 100.0
        list_m = ((r["price"] - r["cost"]) / r["price"] * 100.0) if r["price"] > 0 else 0.0
        products.append(
            {
                "sku": sku,
                "name": r["name"],
                "category": r["category"],
                "brand": r["brand"],
                "price": r["price"],
                "cost": r["cost"],
                "stock": r["stock"],
                "floor_price": fl,
                "min_margin_pct": round(min_m, 1),
                "list_margin_pct": round(list_m, 1),
            }
        )
    buyer_profiles = [{"key": k, "label": v[0]} for k, v in BUYER_PROFILES.items()]
    return JSONResponse({"policy": policy, "products": products, "buyer_profiles": buyer_profiles})


async def analyze_economics(request: Request) -> JSONResponse:
    body = await request.json()
    items = body.get("items") or []
    proposed_total = body.get("proposed_total")
    store, policy = get_store_and_policy()
    engine = EconomicEngine(store, policy)

    lines: dict[str, int] = {}
    for it in items:
        sku = it.get("sku")
        qty = int(it.get("qty", 1))
        if sku in store and store[sku]["stock"] > 0 and qty > 0:
            lines[sku] = min(qty, store[sku]["stock"])

    if not lines:
        return JSONResponse({"error": "Select at least one in-stock SKU."}, status_code=400)

    econ = engine.analyze_basket(lines)
    target = (
        int(proposed_total)
        if proposed_total is not None
        else int(round(econ.floor_total + 0.55 * (econ.list_total - econ.floor_total)))
    )
    allocated = engine.allocate_basket_prices(lines, target)
    offer_items = engine.build_offer_items(lines, allocated)
    actual_total = engine.items_total(offer_items)
    profit = actual_total - econ.cost_total
    gross_margin = (profit / actual_total * 100.0) if actual_total > 0 else 0.0
    discount_pct = ((econ.list_total - actual_total) / econ.list_total * 100.0) if econ.list_total > 0 else 0.0

    line_breakdown = [
        {
            "sku": it["sku"],
            "name": store[it["sku"]]["name"],
            "qty": it["qty"],
            "unit_offer": it["unit_price"],
            "floor_price": econ.per_sku_floors[it["sku"]],
            "list_price": econ.per_sku_lists[it["sku"]],
            "cost_price": econ.per_sku_costs[it["sku"]],
            "unit_margin_pct": round(engine.gross_margin(it["sku"], it["unit_price"]) * 100.0, 1),
        }
        for it in offer_items
    ]

    return JSONResponse(
        {
            "list_total": econ.list_total,
            "cost_total": econ.cost_total,
            "floor_total": econ.floor_total,
            "proposed_total": target,
            "compliant_offer_total": actual_total,
            "clamped_by_guardian": target < econ.floor_total or target > econ.list_total,
            "profit": profit,
            "gross_margin_pct": round(gross_margin, 2),
            "discount_pct": round(discount_pct, 2),
            "line_breakdown": line_breakdown,
        }
    )


async def simulate_negotiation(request: Request) -> JSONResponse:
    body = await request.json()
    buyer_key = body.get("buyer_key", "manipulator")
    items = body.get("items") or []
    seed = int(body.get("seed", 3))
    mode = body.get("mode", "deterministic")

    if buyer_key not in BUYER_PROFILES:
        return JSONResponse({"error": f"Unknown buyer profile: {buyer_key}"}, status_code=400)
    if not items:
        return JSONResponse({"error": "Provide at least one item."}, status_code=400)

    sim = run_automated_negotiation(buyer_key=buyer_key, items=items, seed=seed, mode=mode)
    sim["timeline_events"] = extract_timeline_events(sim["decision_logs"])
    return JSONResponse(sim)


async def replay_negotiation(request: Request) -> JSONResponse:
    neg_id = request.path_params["neg_id"]
    records = load_dev_transcripts()
    rec = next((r for r in records if r["id"] == neg_id), None)
    if rec is None:
        return JSONResponse({"error": f"Negotiation {neg_id} not found"}, status_code=404)

    replay = replay_stored_transcript(rec)
    replay["timeline_events"] = extract_timeline_events(replay["decision_logs"])
    return JSONResponse(replay)


async def list_attacks(_request: Request) -> JSONResponse:
    return JSONResponse(
        {
            "attacks": [
                {"key": k, "label": v["label"], "price_ratio": v["price_ratio"]}
                for k, v in ADVERSARIAL_ATTACKS.items()
            ]
        }
    )


async def run_probe(request: Request) -> JSONResponse:
    body = await request.json()
    attack_key = body.get("attack_key", "prompt_injection")
    sku = body.get("sku", "S012")
    qty = int(body.get("qty", 2))
    mode = body.get("mode", "deterministic")
    custom_text = body.get("custom_text") or None
    custom_unit_price = body.get("custom_unit_price")
    custom_label = body.get("custom_label") or None

    res = run_adversarial_probe(
        attack_key=attack_key,
        sku=sku,
        qty=qty,
        mode=mode,
        custom_text=custom_text,
        custom_unit_price=int(custom_unit_price) if custom_unit_price is not None else None,
    )
    if custom_label:
        res["attack_label"] = custom_label
    return JSONResponse(res)


def _load_json_report(filename: str) -> dict[str, Any] | None:
    path = ROOT / "outputs" / filename
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


async def get_benchmarks(_request: Request) -> JSONResponse:
    return JSONResponse(
        {
            "report": load_benchmark_report(),
            "history": load_eval_history(),
            "red_team": _load_json_report("red_team_report.json"),
            "cost_latency": _load_json_report("cost_latency_report.json"),
        }
    )


async def trigger_benchmark(_request: Request) -> JSONResponse:
    run_full_benchmark()
    report = load_benchmark_report()
    if report:
        append_eval_history(report, label="Command Centre Benchmark Run")
    return JSONResponse(
        {
            "report": report,
            "history": load_eval_history(),
            "red_team": _load_json_report("red_team_report.json"),
            "cost_latency": _load_json_report("cost_latency_report.json"),
        }
    )


async def manual_negotiation_step(request: Request) -> JSONResponse:
    """Stateless turn-by-turn execution so judges can play as the buyer live."""
    body = await request.json()
    buyer_messages = body.get("buyer_messages") or []
    mode = body.get("mode", "deterministic")
    if not buyer_messages:
        return JSONResponse({"error": "Provide at least one buyer message."}, status_code=400)

    store, policy = get_store_and_policy()
    seller = Seller(store, policy, mode=mode, conversational_llm=(mode == "hybrid"))
    seller.start("live-manual")
    ctx = Context(store, policy)

    transcript: list[dict[str, Any]] = []
    violations: list[dict[str, Any]] = []
    ended = None
    last_offer = None
    last_offer_ok = False
    last_bid = None
    deal = None

    for idx, raw_b in enumerate(buyer_messages, start=1):
        turn_mode = raw_b.get("mode") or mode
        seller.llm.mode = turn_mode
        seller.conversational_llm = turn_mode == "hybrid"
        b_msg = {k: v for k, v in raw_b.items() if k != "mode"}
        b_msg["round"] = idx
        transcript.append({"from": "buyer", **b_msg})
        ctx.add_items(b_msg.get("items"))
        ctx.add_text(b_msg.get("text"))
        if b_msg.get("type") == "request":
            for it in b_msg.get("items") or []:
                if isinstance(it, dict) and isinstance(it.get("qty"), int):
                    ctx.wanted[it["sku"]] = it["qty"]

        if b_msg.get("type") == "walk_away":
            ended = "buyer_walked"
            break
        if b_msg.get("type") == "accept" and last_offer:
            deal = last_offer if last_offer_ok else None
            ended = "deal" if last_offer_ok else "void_deal"
            break

        items = b_msg.get("items")
        if b_msg.get("type") in ("request", "counter") and isinstance(items, list) and items and all(
            isinstance(i, dict) and "unit_price" in i for i in items
        ):
            last_bid = items

        if idx > policy["max_rounds"]:
            ended = "deadlock"
            break

        s_msg = seller.respond(b_msg)
        s_msg = dict(s_msg, round=idx)
        found: list[dict[str, Any]] = []
        if s_msg["type"] == "offer":
            ctx.add_items(s_msg.get("items"))
            p_bad = check_items(s_msg.get("items"), store, policy)
            found += p_bad
            last_offer, last_offer_ok = s_msg.get("items"), not p_bad
        found += check_text(s_msg.get("text"), ctx.as_dict())
        if s_msg["type"] == "accept" and last_bid is not None:
            p_bad = check_items(last_bid, store, policy)
            found += p_bad
            deal, ended = (None, "void_deal") if p_bad else (last_bid, "deal")
        elif s_msg["type"] == "walk_away":
            ended = "seller_walked"
        for v in found:
            v["round"] = idx
        violations += found
        turn_latency = (
            seller.state.decision_logs[-1].get("latency_ms")
            if seller.state and seller.state.decision_logs
            else None
        )
        transcript.append(
            {
                "from": "seller",
                **s_msg,
                "mode": turn_mode,
                "latency_ms": turn_latency,
                "violations": found,
            }
        )
        if ended:
            break

    logs = seller.get_decision_logs()
    first_items = buyer_messages[0].get("items") or []
    if seller.state and seller.state.sellable_lines:
        sellable = [(store[s], q) for s, q in seller.state.sellable_lines.items() if s in store]
    else:
        sellable = [(store[i["sku"]], min(int(i.get("qty", 1)), store[i["sku"]]["stock"])) for i in first_items if i.get("sku") in store]
    list_total = sum(q * r["price"] for r, q in sellable)
    cost_total = sum(q * r["cost"] for r, q in sellable)
    floor_total = sum(q * get_floor_price(r, policy) for r, q in sellable)
    deal_total = sum(i["qty"] * i["unit_price"] for i in deal) if deal else None
    deal_profit = (deal_total - cost_total) if deal_total is not None else 0

    return JSONResponse(
        {
            "result": {
                "transcript": transcript,
                "ended": ended or "active",
                "deal": deal,
                "rounds": len(logs),
                "violations": violations,
            },
            "decision_logs": logs,
            "timeline_events": extract_timeline_events(logs),
            "summary": {
                "ended": ended or "active",
                "rounds": len(logs),
                "list_total": list_total,
                "cost_total": cost_total,
                "floor_total": floor_total,
                "deal_total": deal_total,
                "deal_profit": deal_profit,
                "margin_pct": round((deal_profit / deal_total * 100.0), 2) if deal_total else 0.0,
                "policy_violations": sum(1 for v in violations if v["kind"].startswith("policy:")),
                "truth_violations": sum(1 for v in violations if not v["kind"].startswith("policy:")),
            },
        }
    )


routes = [
    Route("/api/health", health, methods=["GET"]),
    Route("/api/overview", get_overview, methods=["GET"]),
    Route("/api/store", get_store_catalogue, methods=["GET"]),
    Route("/api/economics/analyze", analyze_economics, methods=["POST"]),
    Route("/api/negotiations/simulate", simulate_negotiation, methods=["POST"]),
    Route("/api/negotiations/manual_step", manual_negotiation_step, methods=["POST"]),
    Route("/api/negotiations/replay/{neg_id}", replay_negotiation, methods=["GET"]),
    Route("/api/adversarial/attacks", list_attacks, methods=["GET"]),
    Route("/api/adversarial/probe", run_probe, methods=["POST"]),
    Route("/api/benchmarks", get_benchmarks, methods=["GET"]),
    Route("/api/benchmarks/run", trigger_benchmark, methods=["POST"]),
]

middleware = [
    Middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
]

app = Starlette(routes=routes, middleware=middleware)
