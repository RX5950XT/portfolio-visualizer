import { withSession } from '@/lib/auth';
import { getBacktest } from '@/lib/analytics/backtest';

export async function GET(request: Request) {
  return withSession((session) => getBacktest(request, session));
}
