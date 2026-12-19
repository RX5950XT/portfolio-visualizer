import { analyze, simulate, type Simulation } from './simulation.ts';
import type { SimulationRequest, SimulationResponse } from './simulation-client.ts';

// 隨機路徑留在 worker 裡，只改提領金額時直接重新統計
let cache: { key: string; simulation: Simulation } | null = null;

function getSimulation(params: SimulationRequest['params']): Simulation {
  const key = JSON.stringify(params);
  if (cache?.key !== key) {
    cache = null; // 先放掉舊路徑（最多約 120MB）再配置新的，避免手機記憶體尖峰
    cache = { key, simulation: simulate(params) };
  }
  return cache.simulation;
}

self.onmessage = ({ data: request }: MessageEvent<SimulationRequest>): void => {
  let response: SimulationResponse;
  try {
    const simulation = getSimulation(request.params);
    response = { request, analysis: analyze(simulation, request.annualRate, request.portfolioIndex) };
  } catch (error) {
    response = { request, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
};
