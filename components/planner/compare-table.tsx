import type { ReactElement } from 'react';
import { formatChance, formatWan } from '@/components/planner/format';
import { BAND, type MethodComparison, type SpendRule } from '@/lib/planner/spending';

interface CompareTableProps {
  title: string;
  note?: string;
  corner: string;
  columns: readonly { id: string; label: string; color?: string }[];
  rows: readonly { label: string; cells: readonly string[] }[];
  selected: number;
}

export function CompareTable({ title, note, corner, columns, rows, selected }: CompareTableProps): ReactElement {
  return (
    <section>
      <h3 className="text-sm font-semibold">{title}</h3>
      {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
      <table className="mt-2 w-full text-right text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border">
            <th className="py-2 text-left font-medium text-muted">{corner}</th>
            {columns.map(({ id, label, color }) => (
              <th key={id} className="py-2 pl-2 font-medium">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  {color && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />}
                  {label}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, cells }) => (
            <tr key={label} className="border-b border-border/50">
              <th scope="row" className="py-2.5 text-left font-normal text-muted">{label}</th>
              {cells.map((cell, index) => (
                <td key={columns[index].id}
                  className={`whitespace-nowrap py-2.5 pl-2 ${index === selected ? 'font-semibold' : ''}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const RULES: readonly SpendRule[] = ['fixed', 'band'];
export const RULE_OPTIONS = [{ value: 'fixed', label: '固定金額' }, { value: 'band', label: '上下限法' }] as const;
export const BAND_HINT = `隨市場增減，一年最多加 ${BAND.up * 100}%、減 ${BAND.down * 100}%`;

// 「每年」「每月」；上下限法只有第一年是自己決定的，改成「第一年」「第一年每月」
export function spendLabel(rule: SpendRule, freq: 1 | 12): string {
  if (rule === 'band') return freq === 12 ? '第一年每月' : '第一年';
  return freq === 12 ? '每月' : '每年';
}

interface MethodTableProps {
  methods: MethodComparison;
  rule: SpendRule;
  years: number;
  freq: 1 | 12;
  scale: number; // 結果換算成萬元的倍數
  note: string;
}

export function MethodTable({ methods, rule, years, freq, scale, note }: MethodTableProps): ReactElement {
  const period = freq === 12 ? '月' : '年';
  const money = (annual: number): string => formatWan((annual * scale) / freq);
  const row = (label: string, read: (method: MethodComparison[SpendRule]) => string): { label: string; cells: string[] } =>
    ({ label, cells: RULES.map((id) => read(methods[id])) });
  return (
    <CompareTable
      title="兩種領法比一比"
      note={note}
      corner={`換算成每${period}領`}
      columns={RULE_OPTIONS.map(({ value, label }) => ({ id: value, label }))}
      selected={RULES.indexOf(rule)}
      rows={[
        row(`領滿 ${years} 年`, (m) => formatChance(m.success)),
        row('九成把握，第一年可領', (m) => money(m.safeFirst)),
        row('平均可領（運氣普通）', (m) => money(m.average)),
        row('最少的一年（運氣普通）', (m) => money(m.lowestTypical)),
        row('最少的一年（運氣很差）', (m) => money(m.lowestUnlucky)),
        row('最後剩下（運氣普通）', (m) => formatWan(m.medianEnd * scale)),
      ]}
    />
  );
}
