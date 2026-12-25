// 메인 "미국 경제지표" 줄: GET /api/econ → { items: [{ code, name, value, ... }] }
// 일부 지표만 실패하면 나머지는 그대로 주고, 전부 실패하면 502 + 원인.
import { NextResponse } from 'next/server';
import { ECON_SERIES, getEconRows, summarizeEcon } from '../../lib/econ';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!process.env.FRED_API_KEY) {
    return NextResponse.json({ error: 'FRED_API_KEY 환경변수가 설정되지 않았습니다.', items: [] }, { status: 500 });
  }
  const settled = await Promise.allSettled(ECON_SERIES.map((s) => getEconRows(s)));
  const errors = [];
  const items = ECON_SERIES.map((s, i) => {
    const r = settled[i];
    const base = { code: s.code, name: s.name, suffix: s.suffix, deltaUnit: s.deltaUnit, digits: s.digits, event: s.event, desc: s.desc };
    if (r.status !== 'fulfilled') {
      errors.push(r.reason?.message || '알 수 없는 오류');
      return { ...base, value: null };
    }
    const rows = r.value;
    // 작은 그래프: 월별 지표는 최근 3년(36개), 분기 지표는 최근 5년(20개)
    return { ...base, ...summarizeEcon(s, rows), spark: rows.slice(s.quarterly ? -20 : -36).map((x) => x.v) };
  });
  if (errors.length) console.error('econ:', errors.join(' / '));
  if (errors.length === ECON_SERIES.length) return NextResponse.json({ error: errors[0], items: [] }, { status: 502 });
  return NextResponse.json({ items });
}
