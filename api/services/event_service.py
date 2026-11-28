"""Event Service: extracts real per-stage execution timelines from Seller decision logs."""

from __future__ import annotations

from typing import Any


def extract_timeline_events(decision_logs: list[dict[str, Any]], round_filter: int | None = None) -> list[dict[str, Any]]:
    """Flatten real Seller execution events across rounds (or a specific round)."""
    timeline: list[dict[str, Any]] = []
    for log in decision_logs:
        r = log.get("round")
        if round_filter is not None and r != round_filter:
            continue
        events = log.get("events") or []
        if events:
            for ev in events:
                timeline.append(
                    {
                        "round": r,
                        "timestamp": ev.get("timestamp", "--:--:--"),
                        "elapsed_ms": ev.get("elapsed_ms", 0.0),
                        "stage": ev.get("stage", ""),
                        "status": ev.get("status", "ok"),
                        "summary": ev.get("summary", ""),
                    }
                )
        else:
            # Synthesize deterministic trace strictly from logged turn fields if older log format
            timeline.append(
                {
                    "round": r,
                    "timestamp": f"R{r:02d}",
                    "elapsed_ms": log.get("latency_ms", 0.0),
                    "stage": "Turn Completed",
                    "status": "ok" if log.get("guardian_approved") else "warn",
                    "summary": f"{log.get('action', '').upper()} · {log.get('rationale', '')}",
                }
            )
    return timeline
