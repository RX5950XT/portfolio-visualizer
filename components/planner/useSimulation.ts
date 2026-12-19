'use client';

import { useEffect, useRef, useState } from 'react';
import { SimulationClient, type PlannerRequest, type SimulationResponse } from '@/lib/planner/simulation-client';

export interface SimulationState<R extends PlannerRequest> {
  response: SimulationResponse<R> | null;
  pending: boolean;
  failed: boolean;
  retry: () => void;
}

export function useSimulation<R extends PlannerRequest>(request: R): SimulationState<R> {
  const [response, setResponse] = useState<SimulationResponse<R> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [crashedAttempt, setCrashedAttempt] = useState<number | null>(null);
  const client = useRef<SimulationClient<R> | null>(null);
  const key = JSON.stringify(request);

  useEffect(() => {
    const current = new SimulationClient<R>(setResponse, () => setCrashedAttempt(attempt));
    client.current = current;
    return () => current.dispose();
  }, [attempt]);

  useEffect(() => {
    client.current?.run(JSON.parse(key) as R);
  }, [key, attempt]);

  const upToDate = response !== null && JSON.stringify(response.request) === key;
  // 算不出來的是舊條件時不算失敗，等新條件的結果
  const failed = crashedAttempt === attempt || (upToDate && response.error !== undefined);
  return {
    response,
    pending: !failed && !upToDate,
    failed,
    retry: () => {
      setResponse(null);
      setAttempt((count) => count + 1);
    },
  };
}
