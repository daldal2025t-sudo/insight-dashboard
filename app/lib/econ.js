// 미국 경제지표(물가·고용·성장률): 세인트루이스 연은 FRED 공식 API. 서버에서만 사용(FRED_API_KEY 필요).
//   https://api.stlouisfed.org/fred/series/observations?series_id=&units=&file_type=json&api_key=
//   units: pc1 = 전년 동월 대비 %, chg = 직전 대비 증감, lin = 원래 값
// 주의: 요청 URL에 키가 들어가므로 오류 메시지·로그에 URL을 절대 넣지 않는다.
import { unstable_cache } from 'next/cache';

const CACHE_SECONDS = 60 * 60 * 3; // 월 1회 발표되는 자료라 3시간이면 충분
const START = '1990-01-01';

// event: 다음 발표일을 찾을 marketCalendar 일정 종류. scale: 표시 단위로 바꾸는 배율.
export const ECON_SERIES = [
  { code: 'ECON_CPI', id: 'CPIAUCNS', units: 'pc1', name: '소비자물가 CPI', suffix: '%', deltaUnit: '%p', digits: 1, event: 'cpi', desc: '전년 동월 대비 상승률' },
  { code: 'ECON_CORE_CPI', id: 'CPILFENS', units: 'pc1', name: '근원 CPI', suffix: '%', deltaUnit: '%p', digits: 1, event: 'cpi', desc: '식품·에너지를 뺀 소비자물가, 전년 동월 대비' },
  { code: 'ECON_PCE', id: 'PCEPI', units: 'pc1', name: 'PCE 물가', suffix: '%', deltaUnit: '%p', digits: 1, event: 'pce', desc: '연준이 2% 목표의 기준으로 삼는 물가, 전년 동월 대비' },
  { code: 'ECON_UNRATE', id: 'UNRATE', units: 'lin', name: '실업률', suffix: '%', deltaUnit: '%p', digits: 1, event: 'jobs', desc: '계절조정 실업률' },
  { code: 'ECON_PAYROLLS', id: 'PAYEMS', units: 'chg', name: '비농업 고용', suffix: '만명', deltaUnit: '만', digits: 1, scale: 0.1, event: 'jobs', desc: '전월 대비 늘어난 일자리 수(계절조정)' },
  { code: 'ECON_GDP', id: 'A191RL1Q225SBEA', units: 'lin', name: 'GDP 성장률', suffix: '%', deltaUnit: '%p', digits: 1, event: 'pce', quarterly: true, desc: '실질 GDP, 직전 분기 대비 연율' }
];

export const findEconSeries = (code) => ECON_SERIES.find((s) => s.code === code) || null;

async function fetchSeriesRaw(id, units) {
  const key = process.env.FRED_API_KEY;
  if (!key) throw new Error('FRED_API_KEY 없음');
  const qs = new URLSearchParams({ series_id: id, units, file_type: 'json', observation_start: START, api_key: key });
  let res;
  try {
    res = await fetch(`https://api.stlouisfed.org/fred/series/observations?${qs}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
  } catch (e) {
    throw new Error(`FRED 접속 실패 (${e?.name || 'error'})`);
  }
  if (!res.ok) throw new Error(`FRED 응답 오류 (HTTP ${res.status})`);
  const json = await res.json();
  const rows = [];
  for (const o of json?.observations || []) {
    // 값이 없는 달은 숫자가 아닌 문자(예: ".")로 온다 → 건너뜀
    const v = o?.value === '' || o?.value == null ? NaN : Number(o.value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(o?.date || '') && Number.isFinite(v)) rows.push({ d: o.date, v });
  }
  if (rows.length < 2) throw new Error('FRED 데이터가 비어 있음'); // 예외를 던지면 캐시에 저장되지 않는다
  return rows;
}

const getSeriesCached = unstable_cache(fetchSeriesRaw, ['fred-series-v1'], { revalidate: CACHE_SECONDS, tags: ['fred-econ'] });

export async function getEconRows(series) {
  const rows = await getSeriesCached(series.id, series.units);
  const k = series.scale || 1;
  return rows.map((r) => ({ d: r.d, v: Math.round(r.v * k * 1000) / 1000 }));
}

export function periodLabel(series, iso) {
  const y = iso.slice(2, 4);
  const m = Number(iso.slice(5, 7));
  return series.quarterly ? `${y}년 ${Math.floor((m - 1) / 3) + 1}분기` : `${y}년 ${m}월`;
}

// 화면에 보이는 자릿수로 먼저 반올림한 뒤 차이를 구한다(표시된 두 값의 차이와 어긋나지 않게)
export function summarizeEcon(series, rows) {
  const p = 10 ** series.digits;
  const r = (v) => Math.round(v * p) / p;
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  return { value: r(last.v), prev: r(prev.v), delta: r(r(last.v) - r(prev.v)), date: last.d, period: periodLabel(series, last.d), prevPeriod: periodLabel(series, prev.d) };
}
