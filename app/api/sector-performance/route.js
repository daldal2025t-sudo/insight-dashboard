import { NextResponse } from 'next/server';
import { unstable_cache, revalidateTag } from 'next/cache';
import YahooFinance from 'yahoo-finance2';
import { SECTOR_ETFS } from '../../lib/sectors'; // 미국 GICS 11개 섹터 대표 SPDR ETF (이름·순서는 app/lib/sectors.js 한 곳에서 관리)

const yahooFinance = new YahooFinance();
const CACHE_SECONDS = 60 * 60 * 24 * 7; // 7일
const CACHE_TAG = 'sector-performance';
// 수동 새로고침(?refresh=1) 연타 방지: 같은 서버 인스턴스 기준 1분에 한 번만 실제로 다시 계산합니다.
const REFRESH_COOLDOWN_MS = 60 * 1000;
let lastRefreshAt = 0;

// symbol 하나의 최근 1년 등락률 / (최대) 10년 연평균 등락률(CAGR)을 계산.
// 상장 10년 미만인 ETF(XLRE, XLC 등)는 실제 확보 가능한 기간만큼만 계산하고 dataYears로 알려준다.
const fetchOnePerformanceRaw = async (symbol) => {
  try {
    const now = new Date();
    const tenYearsAgo = new Date(now);
    tenYearsAgo.setFullYear(now.getFullYear() - 10);

    const result = await yahooFinance.chart(symbol, {
      period1: tenYearsAgo,
      period2: now,
      interval: '1wk',
    });

    const priceOf = (q) => (q.adjclose ?? q.close);
    const quotes = (result?.quotes || []).filter((q) => priceOf(q) != null && q.date);
    if (quotes.length < 2) return null;

    const first = quotes[0];
    const last = quotes[quotes.length - 1];
    const currentPrice = priceOf(last);
    const oldestPrice = priceOf(first);
    const lastDate = new Date(last.date);
    const oldestDate = new Date(first.date);

    // 1년 전과 가장 가까운 시점 찾기
    const oneYearAgoTarget = new Date(lastDate);
    oneYearAgoTarget.setFullYear(lastDate.getFullYear() - 1);
    let closest = quotes[0];
    let minDiff = Infinity;
    for (const q of quotes) {
      const diff = Math.abs(new Date(q.date).getTime() - oneYearAgoTarget.getTime());
      if (diff < minDiff) { minDiff = diff; closest = q; }
    }
    const oneYearAgoPrice = priceOf(closest);

    // 5년 전과 가장 가까운 시점 → 5년 연평균(상장 5년 미만이면 계산하지 않음)
    const fiveYearAgoTarget = new Date(lastDate);
    fiveYearAgoTarget.setFullYear(lastDate.getFullYear() - 5);
    let closest5 = null;
    let minDiff5 = Infinity;
    for (const q of quotes) {
      const diff = Math.abs(new Date(q.date).getTime() - fiveYearAgoTarget.getTime());
      if (diff < minDiff5) { minDiff5 = diff; closest5 = q; }
    }
    let fiveYearCagr = null;
    if (closest5) {
      const years5 = (lastDate.getTime() - new Date(closest5.date).getTime()) / (1000 * 60 * 60 * 24 * 365.25);
      const price5 = priceOf(closest5);
      if (years5 > 4.5 && price5 > 0) {
        fiveYearCagr = (Math.pow(currentPrice / price5, 1 / years5) - 1) * 100;
      }
    }

    const oneYearReturn = oneYearAgoPrice ? ((currentPrice - oneYearAgoPrice) / oneYearAgoPrice) * 100 : null;

    const yearsSpan = (lastDate.getTime() - oldestDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
    const longTermCagr = yearsSpan > 0 && oldestPrice > 0
      ? (Math.pow(currentPrice / oldestPrice, 1 / yearsSpan) - 1) * 100
      : null;

    return {
      oneYearReturn: oneYearReturn !== null ? Math.round(oneYearReturn * 10) / 10 : null,
      fiveYearCagr: fiveYearCagr !== null ? Math.round(fiveYearCagr * 10) / 10 : null,
      longTermCagr: longTermCagr !== null ? Math.round(longTermCagr * 10) / 10 : null,
      dataYears: Math.round(yearsSpan * 10) / 10,
      dataMonths: Math.round(yearsSpan * 12),
      fetchedAt: new Date().toISOString(), // 이 데이터를 실제로 계산한 시각(화면의 "마지막 갱신"에 사용)
    };
  } catch (e) {
    return null;
  }
};

// symbol별로 7일간 캐싱 (태그를 달아 두어 수동 새로고침 때 한 번에 만료시킬 수 있음)
const fetchOnePerformance = unstable_cache(
  fetchOnePerformanceRaw,
  ['sector-etf-performance-v4'],
  { revalidate: CACHE_SECONDS, tags: [CACHE_TAG] }
);

// getPerf: 캐시를 거치는 함수(일반 조회) 또는 캐시를 건너뛰는 함수(수동 새로고침)
async function buildPayload(getPerf) {
  const results = await Promise.all(
    SECTOR_ETFS.map(async (etf) => {
      const perf = await getPerf(etf.symbol);
      return {
        symbol: etf.symbol,
        label: etf.label,
        oneYearReturn: perf?.oneYearReturn ?? null,
        fiveYearCagr: perf?.fiveYearCagr ?? null,
        longTermCagr: perf?.longTermCagr ?? null,
        dataYears: perf?.dataYears ?? null,
        dataMonths: perf?.dataMonths ?? null,
        fetchedAt: perf?.fetchedAt ?? null,
      };
    })
  );
  // 장단기 성과 차이를 "S&P500 대비" 로 비교하기 위한 기준(SPY)
  const bench = await getPerf('SPY');
  const benchmark = {
    symbol: 'SPY',
    oneYearReturn: bench?.oneYearReturn ?? null,
    fiveYearCagr: bench?.fiveYearCagr ?? null,
    longTermCagr: bench?.longTermCagr ?? null,
    dataYears: bench?.dataYears ?? null,
  };
  // "마지막 갱신" = 가장 오래된 데이터의 계산 시각
  const times = [...results.map((r) => r.fetchedAt), bench?.fetchedAt].filter(Boolean).sort();
  return { sectors: results, benchmark, updatedAt: times[0] || null };
}

// 사용법: /api/sector-performance            → 캐시된 데이터(7일마다 자동 갱신)
//        /api/sector-performance?refresh=1   → 지금 시점으로 다시 계산해서 받아옴(+ 캐시도 만료시켜 다음 조회부터 최신 반영)
export async function GET(request) {
  const refresh = new URL(request.url).searchParams.get('refresh') === '1';

  try {
    if (refresh) {
      const now = Date.now();
      if (now - lastRefreshAt < REFRESH_COOLDOWN_MS) {
        return NextResponse.json({ ...(await buildPayload(fetchOnePerformance)), throttled: true });
      }
      lastRefreshAt = now;

      // 캐시를 거치지 않고 바로 새로 계산 → 정상일 때만 기존 캐시를 만료시킴(야후 오류 시 기존 데이터 보존)
      const fresh = await buildPayload(fetchOnePerformanceRaw);
      const okCount = fresh.sectors.filter((s) => s.oneYearReturn !== null).length;
      if (okCount < Math.ceil(SECTOR_ETFS.length / 2)) {
        lastRefreshAt = 0;
        return NextResponse.json({ error: '최신 데이터를 받아오지 못했어요. 잠시 후 다시 시도해 주세요.' }, { status: 502 });
      }
      revalidateTag(CACHE_TAG); // 다음 일반 조회 때 새로 계산해 캐시에 저장됨
      return NextResponse.json({ ...fresh, refreshed: true });
    }

    return NextResponse.json(await buildPayload(fetchOnePerformance));
  } catch (error) {
    return NextResponse.json({ error: '섹터별 ETF 수익률 데이터를 불러오지 못했습니다.' }, { status: 500 });
  }
}
