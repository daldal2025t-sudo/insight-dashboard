// 차트 화면(/chart)용 시세 이력
//   GET /api/chart?symbol=SPY&interval=1d
//     → { kind: 'ohlc', symbol, interval, currency, gmtoffset, quote: { price, prevClose }, candles: [{ t, d, o, h, l, c, v }] }
//   GET /api/chart?symbol=FED_FUNDS_RATE
//     → { kind: 'rate', summary, rows: [{ d, effr, lo, hi }] }   (뉴욕연준 EFFR + FOMC 목표범위, 2000-07~)
// 봉 단위(interval)마다 야후가 허용하는 최대 기간이 달라서, 그 안에서 넉넉히 받아 두고
// 화면의 기간 버튼(오늘/1주/…/5년)은 "보이는 구간"만 바꾼다 → 받아 둔 범위 안에서는 자유롭게 끌어서 볼 수 있다.
import { NextResponse } from 'next/server';
import { FED_RATE_SYMBOL, getFedRateHistory, summarizeFedRate } from '../../lib/fedRate';
import { findEconSeries, getEconRows, summarizeEcon } from '../../lib/econ';

export const dynamic = 'force-dynamic';

// 야후 차트 API 제한: 1분봉 최근 ~7일, 5·15분봉 ~60일, 1시간봉 ~730일
const INTERVAL_RANGE = {
  '1m': '5d',
  '5m': '1mo',
  '15m': '1mo',
  '60m': '1y',
  '1d': '10y',
  '1wk': 'max',
  '1mo': 'max'
};
const SYMBOL_RE = /^[0-9A-Za-z.\-^=]{1,20}$/;

const fetchOptions = {
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    Accept: 'application/json'
  },
  cache: 'no-store'
};

const round4 = (v) => Math.round(v * 10000) / 10000;

async function fetchYahooChart(symbol, interval, range, includePrePost) {
  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}${includePrePost ? '&includePrePost=true' : ''}`;
  const res = await fetch(url, { ...fetchOptions, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`야후 차트 응답 오류 (HTTP ${res.status})`);
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result?.meta) throw new Error('야후 차트 응답에 데이터가 없습니다.');
  return result;
}

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const symbol = (params.get('symbol') || '').trim();
  const interval = params.get('interval') || '1d';

  // ===== 미국 기준금리: 뉴욕연준 일별 이력 =====
  if (symbol === FED_RATE_SYMBOL) {
    try {
      const { rows, fetchedAt } = await getFedRateHistory();
      return NextResponse.json({ kind: 'rate', symbol, summary: summarizeFedRate(rows), rows, fetchedAt });
    } catch (e) {
      console.error('chart: NY Fed history failed', e);
      return NextResponse.json({ error: '뉴욕연준 기준금리 데이터를 불러오지 못했습니다.' }, { status: 502 });
    }
  }

  // ===== 미국 경제지표(ECON_*): FRED 이력 =====
  const econ = findEconSeries(symbol);
  if (econ) {
    try {
      const rows = await getEconRows(econ);
      return NextResponse.json({ kind: 'econ', symbol, suffix: econ.suffix, deltaUnit: econ.deltaUnit, digits: econ.digits, quarterly: Boolean(econ.quarterly), desc: econ.desc, summary: summarizeEcon(econ, rows), rows });
    } catch (e) {
      console.error('chart: FRED failed', e?.message);
      return NextResponse.json({ error: '경제지표 이력을 불러오지 못했습니다.' }, { status: 502 });
    }
  }

  if (!SYMBOL_RE.test(symbol)) {
    return NextResponse.json({ error: '올바르지 않은 종목 코드입니다.' }, { status: 400 });
  }
  const range = INTERVAL_RANGE[interval];
  if (!range) {
    return NextResponse.json({ error: '지원하지 않는 봉 단위입니다.' }, { status: 400 });
  }
  const intraday = /^\d+m$/.test(interval);

  try {
    // 봉 데이터 + 상단 현재가용(1분봉 하루치: 장전·장후 포함 마지막 체결가와 전일 종가)
    const [result, quoteResult] = await Promise.all([
      fetchYahooChart(symbol, interval, range, intraday),
      fetchYahooChart(symbol, '1m', '1d', true).catch(() => null)
    ]);

    const meta = result.meta;
    const gmtoffset = Number(meta.gmtoffset) || 0;
    const ts = result.timestamp || [];
    const q = result.indicators?.quote?.[0] || {};
    const seen = new Map(); // 같은 날짜(일·주·월봉) 또는 같은 시각(분봉)이 중복되면 마지막 값을 쓴다
    for (let i = 0; i < ts.length; i++) {
      const c = q.close?.[i];
      if (c == null || !Number.isFinite(c)) continue;
      const o = q.open?.[i] ?? c;
      const h = q.high?.[i] ?? Math.max(o, c);
      const l = q.low?.[i] ?? Math.min(o, c);
      const t = ts[i];
      const d = new Date((t + gmtoffset) * 1000).toISOString().slice(0, 10); // 거래소 현지 날짜
      seen.set(intraday ? t : d, {
        t,
        d,
        o: round4(o),
        h: round4(Math.max(h, o, c)),
        l: round4(Math.min(l, o, c)),
        c: round4(c),
        v: Number(q.volume?.[i]) || 0
      });
    }
    const candles = [...seen.values()].sort((a, b) => a.t - b.t);
    if (candles.length === 0) throw new Error('표시할 시세 이력이 없습니다.');

    // 상단 현재가: 1분봉의 마지막 체결가(장전·장후 포함), 없으면 정규장 가격
    let price = meta.regularMarketPrice ?? candles[candles.length - 1].c;
    let prevClose = null;
    if (quoteResult) {
      const qm = quoteResult.meta;
      const qc = (quoteResult.indicators?.quote?.[0]?.close || []).filter((v) => v != null && Number.isFinite(v));
      if (qc.length) price = qc[qc.length - 1];
      else if (qm.regularMarketPrice != null) price = qm.regularMarketPrice;
      prevClose = qm.chartPreviousClose ?? qm.previousClose ?? null;
    }

    return NextResponse.json({
      kind: 'ohlc',
      symbol,
      interval,
      currency: meta.currency || null,
      gmtoffset,
      exchangeTimezoneName: meta.exchangeTimezoneName || null,
      quote: { price: price != null ? round4(price) : null, prevClose: prevClose != null ? round4(prevClose) : null },
      candles
    });
  } catch (e) {
    console.error(`chart: fetch failed for ${symbol} ${interval}`, e);
    return NextResponse.json({ error: e?.message || '시세 이력을 불러오지 못했습니다.' }, { status: 502 });
  }
}
