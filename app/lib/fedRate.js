// 미국 기준금리(FOMC 목표범위) + 실효연방기금금리(EFFR) 일별 이력
// 출처: 뉴욕연준(NY Fed) Markets API — 키 없이 공개되는 공식 데이터.
//   https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
//   응답 refRates[]: effectiveDate, percentRate(EFFR), targetRateFrom(목표 하단), targetRateTo(목표 상단)
//   - 최신순(내림차순)으로 오고, 2000-07-03부터 있다.
//   - 2008년 12월 이전처럼 목표가 단일 금리였던 기간은 targetRateTo 가 없다 → 상단 = 하단으로 처리.
// 원본 응답은 1.5MB 정도라서, 날짜·EFFR·하단·상단만 남긴 작은 배열로 줄여 캐시한다(Next 데이터 캐시 항목 2MB 제한).
import { unstable_cache } from 'next/cache';

export const FED_RATE_SYMBOL = 'FED_FUNDS_RATE';
const HISTORY_START = '2000-07-01';
const CACHE_SECONDS = 60 * 60 * 6; // EFFR은 하루 한 번(미국 영업일 오전 9시경) 발표되므로 6시간이면 충분

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

async function fetchFedRateHistoryRaw() {
  const end = new Date().toISOString().slice(0, 10);
  const url = `https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=${HISTORY_START}&endDate=${end}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'application/json'
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000) // 막혀 있으면 오래 기다리지 않고 바로 대체 경로로 넘어간다
  });
  if (!res.ok) throw new Error(`NY Fed EFFR fetch failed: HTTP ${res.status}`);
  const json = await res.json();
  const byDate = new Map();
  for (const r of json?.refRates || []) {
    const d = r?.effectiveDate;
    const effr = num(r?.percentRate);
    if (!d || effr === null) continue;
    const lo = num(r?.targetRateFrom);
    const hi = num(r?.targetRateTo) ?? lo;
    byDate.set(d, { d, effr, lo, hi });
  }
  const rows = [...byDate.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  // 실패한 응답을 캐시하지 않도록, 데이터가 비정상적으로 적으면 예외를 던진다
  if (rows.length < 100) throw new Error(`NY Fed EFFR returned too few rows (${rows.length})`);
  return { rows, fetchedAt: new Date().toISOString() };
}

export const getFedRateHistory = unstable_cache(fetchFedRateHistoryRaw, ['nyfed-effr-history-v1'], {
  revalidate: CACHE_SECONDS,
  tags: ['fed-rate']
});

// 최신 목표범위, EFFR, 그리고 "직전 발표(목표범위 변경) 대비" 변화폭
export function summarizeFedRate(rows) {
  const last = rows[rows.length - 1];
  let i = rows.length - 1;
  while (i > 0 && rows[i - 1].hi === last.hi && rows[i - 1].lo === last.lo) i--;
  const prev = i > 0 ? rows[i - 1] : null;
  const delta = prev && last.hi !== null && prev.hi !== null ? Math.round((last.hi - prev.hi) * 100) / 100 : 0;
  return {
    lo: last.lo,
    hi: last.hi,
    effr: last.effr,
    date: last.d, // 마지막 EFFR 적용일
    changedOn: rows[i].d, // 현재 목표범위가 처음 적용된 날
    prevLo: prev ? prev.lo : null,
    prevHi: prev ? prev.hi : null,
    delta // %p, 인상 +, 인하 -
  };
}

export const formatTargetRange = (lo, hi) => {
  if (lo === null && hi === null) return '-';
  if (lo === null || hi === null || lo === hi) return (hi ?? lo).toFixed(2);
  return `${lo.toFixed(2)}~${hi.toFixed(2)}`;
};
