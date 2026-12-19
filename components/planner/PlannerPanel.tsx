'use client';

import { useState } from 'react';
import type { ReactElement } from 'react';
import AccumulationView from '@/components/planner/AccumulationView';
import { Segmented } from '@/components/planner/fields';
import WithdrawalView from '@/components/planner/WithdrawalView';
import { loadSettings, saveSettings, type PlannerSettings } from '@/lib/planner/settings';

const WAN = 10_000;

// 只在使用者點開分頁後才於瀏覽器掛載，初始值可直接讀 localStorage
export default function PlannerPanel({ totalAssets }: { totalAssets: number }): ReactElement {
  const [settings, setSettings] = useState<PlannerSettings>(loadSettings);
  const change = (patch: Partial<PlannerSettings>): void => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
  };
  const viewProps = { settings, currentAssets: Math.round(totalAssets / WAN), onChange: change };

  return (
    <div className="min-w-0 space-y-5">
      <div className="sm:w-72">
        <Segmented
          label="試算項目"
          hideLabel
          value={settings.mode}
          options={[{ value: 'save', label: '定期定額' }, { value: 'spend', label: '退休提領' }]}
          onChange={(mode) => change({ mode })}
        />
      </div>
      {settings.mode === 'save' ? <AccumulationView {...viewProps} /> : <WithdrawalView {...viewProps} />}
    </div>
  );
}
