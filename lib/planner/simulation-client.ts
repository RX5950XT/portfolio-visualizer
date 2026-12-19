import type { LifetimeAmounts, LifetimeAnalysis, LifetimeParams } from './lifetime.ts';
import type { Analysis, SimulationParams } from './simulation.ts';
import type { SpendRule } from './spending.ts';

export interface SimulationRequest {
  kind: 'spend';
  params: SimulationParams;
  rule: SpendRule;
  annualRate: number;
  portfolioIndex: number;
  initial: number; // 僅供結果換算回金額，不影響模擬
}

export interface LifetimeRequest {
  kind: 'life';
  params: LifetimeParams;
  rule: SpendRule;
  amounts: LifetimeAmounts;
}

export type PlannerRequest = SimulationRequest | LifetimeRequest;

type AnalysisOf<R extends PlannerRequest> = R extends LifetimeRequest ? LifetimeAnalysis : Analysis;

export type SimulationResponse<R extends PlannerRequest = PlannerRequest> =
  | { request: R; analysis: AnalysisOf<R>; error?: undefined }
  | { request: R; analysis?: undefined; error: string };

// 拖動滑桿會連續送出請求：同時只算一個，排隊只留最新的
export class SimulationClient<R extends PlannerRequest> {
  private readonly worker: Worker;
  private busy = false;
  private queued: R | null = null;

  constructor(onResponse: (response: SimulationResponse<R>) => void, onCrash: () => void) {
    this.worker = new Worker(new URL('./planner.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<SimulationResponse<R>>) => {
      this.busy = false;
      this.flush();
      onResponse(data);
    };
    this.worker.onerror = onCrash;
  }

  run(request: R): void {
    this.queued = request;
    this.flush();
  }

  dispose(): void {
    this.worker.terminate();
  }

  private flush(): void {
    if (this.busy || !this.queued) return;
    this.busy = true;
    this.worker.postMessage(this.queued);
    this.queued = null;
  }
}
