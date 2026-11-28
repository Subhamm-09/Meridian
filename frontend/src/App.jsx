import React, { useEffect, useState } from "react";
import { api } from "./api";
import { Sidebar, TopStatusBar } from "./components/TerminalUI";
import { AdversarialLab } from "./pages/AdversarialLab";
import { AgentMonitor } from "./pages/AgentMonitor";
import { BenchmarkLab } from "./pages/BenchmarkLab";
import { CommandCentre } from "./pages/CommandCentre";
import { EconomicIntelligence } from "./pages/EconomicIntelligence";
import { NegotiationSimulator } from "./pages/NegotiationSimulator";

const SHORTCUT_MAP = {
  "1": "command",
  "2": "simulator",
  "3": "monitor",
  "4": "economics",
  "5": "adversarial",
  "6": "benchmarks",
};

export default function App() {
  const [activePage, setActivePage] = useState("command");
  const [health, setHealth] = useState(null);
  const [overview, setOverview] = useState(null);
  const [storeData, setStoreData] = useState(null);
  const [apiError, setApiError] = useState("");

  const [activeLogs, setActiveLogs] = useState([]);
  const [activeEvents, setActiveEvents] = useState([]);
  const [replayTargetId, setReplayTargetId] = useState("");

  useEffect(() => {
    Promise.all([api.health(), api.overview(), api.store()])
      .then(([h, o, s]) => {
        setHealth(h);
        setOverview(o);
        setStoreData(s);
      })
      .catch((err) => {
        setApiError(
          `Backend Service API unavailable (${err.message}). Start it with: uvicorn api.server:app --port 8000`
        );
      });
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [activePage]);

  useEffect(() => {
    function onKeyDown(e) {
      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (SHORTCUT_MAP[e.key]) {
        setActivePage(SHORTCUT_MAP[e.key]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function handleSessionUpdate(logs, events) {
    setActiveLogs(logs || []);
    setActiveEvents(events || []);
  }

  function handleOpenReplay(negId) {
    setReplayTargetId(negId);
    setActivePage("simulator");
  }

  return (
    <div className="app-shell">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        health={health}
        kpis={overview?.kpis}
      />

      <div className="main-area">
        <TopStatusBar kpis={overview?.kpis} health={health} />

        <main className="page-content">
          {apiError && (
            <div className="card tone-red" style={{ marginBottom: "1rem" }}>
              <b>API Connection Error:</b> {apiError}
            </div>
          )}

          {activePage === "command" && (
            <CommandCentre overview={overview} onOpenReplay={handleOpenReplay} />
          )}
          {activePage === "simulator" && (
            <NegotiationSimulator
              storeData={storeData}
              replayIds={overview?.replay_ids || []}
              initialReplayId={replayTargetId}
              onSessionUpdate={handleSessionUpdate}
            />
          )}
          {activePage === "monitor" && (
            <AgentMonitor
              activeLogs={activeLogs}
              activeEvents={activeEvents}
              onSessionUpdate={handleSessionUpdate}
            />
          )}
          {activePage === "economics" && <EconomicIntelligence storeData={storeData} />}
          {activePage === "adversarial" && <AdversarialLab storeData={storeData} />}
          {activePage === "benchmarks" && <BenchmarkLab />}
        </main>
      </div>
    </div>
  );
}
