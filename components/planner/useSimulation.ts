'use client';

import { useEffect, useRef, useState } from 'react';
import { SimulationClient, type SimulationRequest, type SimulationResponse } from '@/lib/planner/simulation-client';

interface SimulationState {
  response: SimulationResponse | null;
  pending: boolean;
  failed: boolean;
  retry: () => void;
}

export function useSimulation(request: SimulationRequest): SimulationState {
  const [response, setResponse] = useState<SimulationResponse | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [crashedAttempt, setCrashedAttempt] = useState<number | null>(null);
  const client = useRef<SimulationClient | null>(null);
  const key = JSON.stringify(request);

  useEffect(() => {
    const current = new SimulationClient(setResponse, () => setCrashedAttempt(attempt));
    client.current = current;
    return () => current.dispose();
  }, [attempt]);

  useEffect(() => {
    client.current?.run(JSON.parse(key) as SimulationRequest);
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
