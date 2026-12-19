import type { Analysis, SimulationParams } from './simulation.ts';

export interface SimulationRequest {
  params: SimulationParams;
  annualRate: number;
  portfolioIndex: number;
  initial: number; // 僅供結果換算回金額，不影響模擬
}

export type SimulationResponse =
  | { request: SimulationRequest; analysis: Analysis; error?: undefined }
  | { request: SimulationRequest; analysis?: undefined; error: string };

// 拖動滑桿會連續送出請求：同時只算一個，排隊只留最新的
export class SimulationClient {
  private readonly worker: Worker;
  private busy = false;
  private queued: SimulationRequest | null = null;

  constructor(onResponse: (response: SimulationResponse) => void, onCrash: () => void) {
    this.worker = new Worker(new URL('./planner.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<SimulationResponse>) => {
      this.busy = false;
      this.flush();
      onResponse(data);
    };
    this.worker.onerror = onCrash;
  }

  run(request: SimulationRequest): void {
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
