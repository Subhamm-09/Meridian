const API_BASE = "/api";

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => request("/health"),
  overview: () => request("/overview"),
  store: () => request("/store"),
  analyzeEconomics: (payload) =>
    request("/economics/analyze", { method: "POST", body: JSON.stringify(payload) }),
  simulateNegotiation: (payload) =>
    request("/negotiations/simulate", { method: "POST", body: JSON.stringify(payload) }),
  manualStep: (payload) =>
    request("/negotiations/manual_step", { method: "POST", body: JSON.stringify(payload) }),
  replayNegotiation: (negId) => request(`/negotiations/replay/${encodeURIComponent(negId)}`),
  listAttacks: () => request("/adversarial/attacks"),
  runProbe: (payload) =>
    request("/adversarial/probe", { method: "POST", body: JSON.stringify(payload) }),
  benchmarks: () => request("/benchmarks"),
  runBenchmarks: () => request("/benchmarks/run", { method: "POST" }),
};
