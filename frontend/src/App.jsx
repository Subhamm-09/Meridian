import React, { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { GlobalChartDefs } from "./components/ChartTheme";
import { ErrorBanner, LoadingSkeleton } from "./components/DesignSystem";
import { TopNavBar } from "./components/TerminalUI";
import { AdversarialLab } from "./pages/AdversarialLab";
import { BenchmarkLab } from "./pages/BenchmarkLab";
import { CommandCentre } from "./pages/CommandCentre";
import { NegotiationSimulator } from "./pages/NegotiationSimulator";

const SHORTCUT_MAP = {
  "1": "command",
  "2": "simulator",
  "3": "adversarial",
  "4": "benchmarks",
};

export default function App() {
  const [activePage, setActivePage] = useState("command");
  const [health, setHealth] = useState(null);
  const [overview, setOverview] = useState(null);
  const [storeData, setStoreData] = useState(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [apiError, setApiError] = useState("");

  const [activeLogs, setActiveLogs] = useState([]);
  const [activeEvents, setActiveEvents] = useState([]);
  const [replayTargetId, setReplayTargetId] = useState("");

  const loadBootstrap = useCallback(() => {
    setLoadingInit(true);
    setApiError("");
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
      })
      .finally(() => setLoadingInit(false));
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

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
      <GlobalChartDefs />
      <TopNavBar activePage={activePage} onNavigate={setActivePage} health={health} />

      <div className="main-area">
        <main className="page-content">
          {apiError && (
            <div style={{ marginBottom: 20 }}>
              <ErrorBanner message={apiError} onRetry={loadBootstrap} />
            </div>
          )}

          {loadingInit && !overview && !apiError ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <>
              {activePage === "command" && (
                <CommandCentre overview={overview} onOpenReplay={handleOpenReplay} />
              )}
              {activePage === "simulator" && (
                <NegotiationSimulator
                  storeData={storeData}
                  replayIds={overview?.replay_ids || []}
                  initialReplayId={replayTargetId}
                  activeLogs={activeLogs}
                  activeEvents={activeEvents}
                  onSessionUpdate={handleSessionUpdate}
                />
              )}
              {activePage === "adversarial" && <AdversarialLab storeData={storeData} />}
              {activePage === "benchmarks" && <BenchmarkLab />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
