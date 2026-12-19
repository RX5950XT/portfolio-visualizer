import { analyzeLifetime, simulateLifetime } from './lifetime.ts';
import { analyze, simulate } from './simulation.ts';
import type { PlannerRequest, SimulationResponse } from './simulation-client.ts';

// 隨機路徑留在 worker 裡，只改金額時直接重新統計
function keepLatest<P, S>(run: (params: P) => S): (params: P) => S {
  let cache: { key: string; value: S } | null = null;
  return (params) => {
    const key = JSON.stringify(params);
    if (cache?.key !== key) {
      cache = null; // 先放掉舊路徑（最多約 120MB）再配置新的，避免手機記憶體尖峰
      cache = { key, value: run(params) };
    }
    return cache.value;
  };
}

const getSimulation = keepLatest((params: Parameters<typeof simulate>[0]) => simulate(params));
const getLifetime = keepLatest((params: Parameters<typeof simulateLifetime>[0]) => simulateLifetime(params));

function respond(request: PlannerRequest): SimulationResponse {
  return request.kind === 'life'
    ? { request, analysis: analyzeLifetime(getLifetime(request.params), request.amounts, request.rule) }
    : { request, analysis: analyze(getSimulation(request.params), request.annualRate, request.portfolioIndex, request.rule) };
}

self.onmessage = ({ data: request }: MessageEvent<PlannerRequest>): void => {
  let response: SimulationResponse;
  try {
    response = respond(request);
  } catch (error) {
    response = { request, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
};
