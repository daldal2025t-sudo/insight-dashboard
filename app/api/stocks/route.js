import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { getFedRateHistory, summarizeFedRate } from '../../lib/fedRate';

export const dynamic = 'force-dynamic';

// ===== 미국 ETF 세션 판별 / 스파크라인 도우미 =====
const etClockFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

// 시계열의 한 점(unix 초)이 미국 동부시간 기준 어느 세션인지 판별: PRE(장전) / REGULAR(정규장) / POST(장후) / OVERNIGHT(오버나이트)
// 야후가 알려주는 거래시간대(currentTradingPeriod)에 들어가면 그것을 우선 쓰고, 벗어나면 ET 시계로 판단한다.
const sessionOf = (unixSec, meta) => {
  const p = meta?.currentTradingPeriod;
  if (p) {
    for (const [key, name] of [['pre', 'PRE'], ['regular', 'REGULAR'], ['post', 'POST']]) {
      const w = p[key];
      if (w && unixSec >= w.start && unixSec < w.end) return name;
    }
  }
  const parts = Object.fromEntries(etClockFormatter.formatToParts(new Date(unixSec * 1000)).map((x) => [x.type, x.value]));
  const mins = Number(parts.hour) * 60 + Number(parts.minute);
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return 'PRE';
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) return 'REGULAR';
  if (mins >= 16 * 60 && mins < 20 * 60) return 'POST';
  return 'OVERNIGHT';
};

const SESSION_LABEL = { PRE: '장전', REGULAR: '정규장', POST: '장후', OVERNIGHT: '오버나이트' };

// 점이 너무 많으면 화면에 그릴 수 있게 균등 간격으로 줄인다(마지막 점은 항상 포함)
const downsample = (values, maxPoints = 48) => {
  if (values.length <= maxPoints) return values.map((v) => Math.round(v * 10000) / 10000);
  const out = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(values[Math.round((i * (values.length - 1)) / (maxPoints - 1))]);
  }
  return out.map((v) => Math.round(v * 10000) / 10000);
};

const etDebugTime = (unixSec) =>
  new Date(unixSec * 1000).toLocaleString('sv-SE', { timeZone: 'America/New_York' });

const FED_RATE_CACHE_SECONDS = 60 * 60 * 24; // 기준금리는 자주 바뀌지 않으므로 하루 캐싱으로 충분

export async function GET(request) {
  const debugMode = new URL(request.url).searchParams.get('debug') === '1';

  const symbols = [
    { code: 'SPY', spotCode: 'SPY', name: 'S&P 500', type: 'etf', showDrawdown: true },
    { code: 'QQQ', spotCode: 'QQQ', name: 'NASDAQ 100', type: 'etf', showDrawdown: true },
    { code: 'DIA', spotCode: 'DIA', name: 'DOW JONES', type: 'etf', showDrawdown: true },
    { code: 'IWM', spotCode: 'IWM', name: 'RUSSELL 2000', type: 'etf', showDrawdown: true },
    { code: 'TQQQ', spotCode: 'TQQQ', name: 'TQQQ', type: 'etf', showDrawdown: true },
    { code: 'SOXL', spotCode: 'SOXL', name: 'SOXL', type: 'etf', showDrawdown: true },
    { code: '^KS11', spotCode: '^KS11', name: 'KOSPI', type: 'index' },
    { code: '^KQ11', spotCode: '^KQ11', name: 'KOSDAQ', type: 'index' },

    // spark24h: 24시간 거래되는 항목은 작은 그래프를 "오늘"이 아니라 "최근 24시간"으로 그린다(아침에도 그래프가 꽉 차게)
    { code: 'KRW=X', name: '원/달러 환율', suffix: '원', type: 'macro', spark24h: true },
    { code: '^TNX', name: '미국 10년물 국채금리', suffix: '%', type: 'macro' },
    { code: 'CL=F', name: 'WTI 원유', suffix: '달러', type: 'macro', spark24h: true },
    { code: 'FED_FUNDS_RATE', name: '미국 기준금리', type: 'rate' },
    { code: 'GLD', name: '금', type: 'etf' },
    { code: 'BTC-USD', name: '비트코인', type: 'macro', spark24h: true }
  ];

  const fetchOptions = {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json'
    },
    cache: 'no-store'
  };

  const fetchChart = async (code, includePrePost = false) => {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${code}?interval=1m&range=1d${includePrePost ? '&includePrePost=true' : ''}`;
    const res = await fetch(url, fetchOptions);
    if (!res.ok) throw new Error(`Chart API Fetch failed for ${code}`);
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta) throw new Error(`No meta data found for ${code}`);
    const ts = result?.timestamp || [];
    const closes = result?.indicators?.quote?.[0]?.close || [];
    const bars = [];
    for (let i = 0; i < ts.length; i++) {
      if (closes[i] != null && isFinite(closes[i])) bars.push({ t: ts[i], c: closes[i] });
    }
    return { meta, bars };
  };

  const fetchChartMeta = async (code, includePrePost = false) => (await fetchChart(code, includePrePost)).meta;

  // 작은 그래프용 "최근 24시간" 종가(5분봉). range=5d 로 넉넉히 받아 마지막 체결 시점부터 24시간을 자른다
  // (주말처럼 거래가 쉬는 동안에는 마지막 거래 24시간이 그려진다). 가격·등락률 계산에는 쓰지 않는다.
  const fetchLast24hCloses = async (code) => {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}?interval=5m&range=5d`;
    const res = await fetch(url, fetchOptions);
    if (!res.ok) throw new Error(`24h chart fetch failed for ${code}`);
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const ts = result?.timestamp || [];
    const closes = result?.indicators?.quote?.[0]?.close || [];
    const pts = [];
    for (let i = 0; i < ts.length; i++) {
      if (closes[i] != null && isFinite(closes[i])) pts.push({ t: ts[i], c: closes[i] });
    }
    if (pts.length === 0) throw new Error(`No 24h data for ${code}`);
    const from = pts[pts.length - 1].t - 24 * 60 * 60;
    return pts.filter((p) => p.t >= from).map((p) => p.c);
  };

  // 미국 기준금리 — 1순위: 뉴욕연준 공식 데이터(FOMC 목표범위 + 실효금리 EFFR, app/lib/fedRate.js).
  // 2순위(뉴욕연준이 막히거나 실패할 때만): Yahoo Finance의 13주 국채금리(^IRX, 기준금리와
  // 가장 근접하게 움직이는 시장금리) — 실제 정책금리는 아니라 "(근사)"로 표시한다.
  // (FRED는 서버 환경에서 접속이 막혀 매 요청마다 8초 타임아웃을 기다리게 만들었기 때문에 쓰지 않는다.)
  const diffFromPreviousLevel = (series, threshold) => {
    const n = series.length;
    const latest = series[n - 1];
    let i = n - 1;
    while (i > 0 && Math.abs(series[i - 1] - latest) < threshold) {
      i--;
    }
    const prevLevel = i > 0 ? series[i - 1] : null;
    return prevLevel != null ? latest - prevLevel : 0;
  };

  const fetchFedFundsFromYahooProxy = async () => {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/%5EIRX?interval=1mo&range=2y`;
    const res = await fetch(url, fetchOptions);
    if (!res.ok) throw new Error('Yahoo ^IRX fetch failed');
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const closes = (result?.indicators?.quote?.[0]?.close || []).filter((v) => v != null);
    if (closes.length < 2) throw new Error('No ^IRX history available');

    const latest = closes[closes.length - 1];
    const changeDiff = diffFromPreviousLevel(closes, 0.1); // 시장금리는 잡음이 더 커서 임계값을 넉넉히 둔다

    return { latest, changeDiff };
  };

  // 캐시되는 원본 계산 로직: 실패 시 예외를 던져서(캐시하지 않고) 다음 요청에서 재시도되게 한다.
  const fetchFedFundsCached = unstable_cache(fetchFedFundsFromYahooProxy, ['fed-funds-rate-yahoo'], {
    revalidate: FED_RATE_CACHE_SECONDS
  });

  const fetchFedFundsRate = async () => {
    // 1순위: 뉴욕연준 공식 목표범위
    try {
      const { rows } = await getFedRateHistory();
      const s = summarizeFedRate(rows);
      // 메인 타일에는 목표범위 "상단"만 보여준다(하단·실효금리는 /chart 상세 화면에서). 그래프는 최근 3년치 상단 추이.
      const last = rows[rows.length - 1];
      const from3y = `${Number(last.d.slice(0, 4)) - 3}${last.d.slice(4)}`;
      const spark = downsample(rows.filter((r) => r.d >= from3y).map((r) => r.hi ?? r.effr), 72);
      return {
        code: 'FED_FUNDS_RATE',
        name: '미국 기준금리',
        value: (s.hi ?? s.lo).toFixed(2),
        change: (s.delta > 0 ? '+' : '') + s.delta.toFixed(2) + '%p',
        changeAmt: '',
        isUp: s.delta > 0 ? true : s.delta < 0 ? false : null,
        suffix: '%',
        primaryLabel: '발표대비',
        spark: spark.length >= 2 ? spark : undefined,
        asOf: s.date
      };
    } catch (e) {
      console.error('Fetch error for 미국 기준금리 (NY Fed failed, falling back to ^IRX proxy):', e);
    }
    // 2순위: ^IRX 근사치
    try {
      const { latest, changeDiff } = await fetchFedFundsCached();
      return {
        code: 'FED_FUNDS_RATE',
        name: '미국 기준금리(근사)',
        value: latest.toFixed(2),
        change: (changeDiff > 0 ? '+' : '') + changeDiff.toFixed(2) + '%p',
        changeAmt: '',
        isUp: changeDiff >= 0,
        suffix: '%',
        primaryLabel: '발표대비'
      };
    } catch (e) {
      console.error('Fetch error for 미국 기준금리 (Yahoo ^IRX proxy failed):', e);
      return { code: 'FED_FUNDS_RATE', name: '미국 기준금리', value: '-', change: '0.00%p', changeAmt: '', isUp: null, suffix: '%', primaryLabel: '발표대비' };
    }
  };

  // 52주 고점 대비 현재가 등락률(%): 최근 1년 일봉 고가의 최댓값 기준, 현재가는 현물 지수 정규장 가격
  const fetchDrawdownFrom52wHigh = async (code) => {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}?interval=1d&range=1y`;
    const res = await fetch(url, fetchOptions);
    if (!res.ok) throw new Error(`52w high fetch failed for ${code}`);
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const highs = (result?.indicators?.quote?.[0]?.high || []).filter((v) => v != null);
    const current = result?.meta?.regularMarketPrice;
    if (highs.length === 0 || !current) throw new Error(`No 52w data for ${code}`);
    const high = Math.max(...highs, current);
    return ((current - high) / high) * 100;
  };

  const fetchData = async (item) => {
    try {
      const { meta, bars } = await fetchChart(item.code, item.type === 'etf');

      // 안전한 기본값 확보
      let price = meta.regularMarketPrice ?? meta.chartPreviousClose ?? 0;
      let prev = meta.previousClose ?? meta.chartPreviousClose ?? price;

      let changePercent = 0;
      let changeAmt = 0;
      let session = null;
      let sparkBase = null;
      let regularChangeStr = null;
      let isRegularUp = null;
      let debugInfo = null;

      // 1. ETF (SPY/QQQ/DIA/IWM/TQQQ/SOXL/GLD): 시계열의 "마지막 체결가"를 사용 → 장전·정규장·장후(·제공되면 오버나이트) 가격이 자동 반영
      if (item.type === 'etf') {
        const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? prev;
        const last = bars.length ? bars[bars.length - 1] : null;
        session = last ? sessionOf(last.t, meta) : 'REGULAR';
        price = last ? last.c : (meta.regularMarketPrice ?? prevClose);

        // 가장 최근 정규장 종가 (장후/오버나이트 등락률의 기준)
        let regularClose = null;
        for (let i = bars.length - 1; i >= 0; i--) {
          if (sessionOf(bars[i].t, meta) === 'REGULAR') { regularClose = bars[i].c; break; }
        }
        if (regularClose == null) regularClose = meta.regularMarketPrice ?? prevClose;

        // 장전·정규장: 전일 종가 대비 / 장후·오버나이트: 당일 정규장 종가 대비
        const base = (session === 'POST' || session === 'OVERNIGHT') ? regularClose : prevClose;
        changePercent = base ? ((price - base) / base) * 100 : 0;
        changeAmt = price - base;
        sparkBase = prevClose;

        // 장후·오버나이트일 때는 "정규장 하루 등락률"을 보조로 함께 보여준다
        if ((session === 'POST' || session === 'OVERNIGHT') && prevClose) {
          const rc = ((regularClose - prevClose) / prevClose) * 100;
          if (!isNaN(rc)) {
            regularChangeStr = (rc > 0 ? '+' : '') + rc.toFixed(2) + '%';
            isRegularUp = rc >= 0;
          }
        }

        if (debugMode) {
          debugInfo = {
            code: item.code,
            bars: bars.length,
            firstEt: bars.length ? etDebugTime(bars[0].t) : null,
            lastEt: last ? etDebugTime(last.t) : null,
            lastSession: session,
            lastClose: last ? last.c : null,
            prevClose,
            regularClose,
            marketStateInMeta: meta.marketState ?? null,
            currentTradingPeriod: meta.currentTradingPeriod ?? null,
            metaKeys: Object.keys(meta)
          };
        }
      }
      // 2. 일반 지수 / 거시지표
      else {
        changePercent = prev ? ((price - prev) / prev) * 100 : 0;
        changeAmt = price - prev;
        sparkBase = prev;
      }

      // NaN 및 데이터 유실 원천 차단
      if (isNaN(changePercent) || changePercent === null) changePercent = 0;
      if (isNaN(changeAmt) || changeAmt === null) changeAmt = 0;
      if (isNaN(price) || price === null) price = 0;

      // 3. 현물(Spot) 데이터 처리 (TQQQ/SOXL은 단일 등락률을 위해 제외 상태 유지)
      let spotChangeStr = null;
      let isSpotUp = null;

      if (item.type !== 'etf' && item.spotCode && item.code !== item.spotCode) {
        try {
          const sMeta = await fetchChartMeta(item.spotCode, false);
          const sPrice = sMeta.regularMarketPrice ?? sMeta.chartPreviousClose ?? 0;
          const sPrev = sMeta.previousClose ?? sMeta.chartPreviousClose ?? sPrice;
          
          if (sPrev > 0) {
            const sChange = ((sPrice - sPrev) / sPrev) * 100;
            if (!isNaN(sChange)) {
              spotChangeStr = (sChange > 0 ? '+' : '') + sChange.toFixed(2) + '%';
              isSpotUp = sChange >= 0;
            }
          }
        } catch (e) {}
      }

      // 장후·오버나이트 ETF: 보조 줄("정규장" 배지)에 정규장 하루 등락률을 보여준다
      if (item.type === 'etf' && regularChangeStr !== null) {
        spotChangeStr = regularChangeStr;
        isSpotUp = isRegularUp;
      }

      // 4. 52주 고점 대비 (S&P 500, NASDAQ만)
      let drawdownStr = null;
      if (item.showDrawdown) {
        try {
          const dd = Math.round((await fetchDrawdownFrom52wHigh(item.spotCode || item.code)) * 10) / 10;
          drawdownStr = dd === 0 ? '0.0%' : `${dd > 0 ? '+' : ''}${dd.toFixed(1)}%`;
        } catch (e) {}
      }

      const displayValue = price > 0 ? (item.code === 'BTC-USD' ? price.toLocaleString('en-US', { maximumFractionDigits: 0 }) : price.toLocaleString('en-US', { maximumFractionDigits: 2 })) : '-';
      
      // 작은 그래프: 기본은 오늘(가장 최근 거래일) 1분봉, spark24h 항목은 최근 24시간 5분봉
      let sparkValues = bars.map((b) => b.c);
      if (item.spark24h) {
        try {
          const last24h = await fetchLast24hCloses(item.code);
          if (last24h.length >= 2) sparkValues = last24h;
        } catch { /* 실패하면 오늘 1분봉으로 그린다 */ }
      }
      const spark = downsample(sparkValues);
      const isEtf = item.type === 'etf';
      // 장후·오버나이트에는 보조 줄에 "정규장" 등락률을 보여주고, 아니면 기존처럼 현물 등락률을 보여준다
      const showRegular = isEtf && regularChangeStr !== null;

      return {
        code: item.code, // 타일을 누르면 /chart?symbol=<code> 로 이동
        name: item.name,
        ticker: isEtf && item.name !== item.code ? item.code : undefined,
        isEtf,
        session,
        primaryLabel: isEtf && session ? SESSION_LABEL[session] : undefined,
        secondaryLabel: showRegular ? '정규장' : undefined,
        spark: spark.length >= 2 ? spark : undefined,
        sparkBase: sparkBase != null ? Math.round(sparkBase * 10000) / 10000 : undefined,
        debug: debugInfo || undefined,
        value: displayValue,
        change: (changePercent > 0 ? '+' : '') + changePercent.toFixed(2) + '%',
        changeAmt: (changeAmt > 0 ? '+' : '') + changeAmt.toFixed(2),
        isUp: changePercent >= 0,
        spotChange: spotChangeStr,
        isSpotUp: isSpotUp,
        drawdown: drawdownStr,
        suffix: item.suffix || ''
      };
    } catch (e) {
      console.error(`Fetch error for ${item.code}:`, e);
      return { code: item.code, name: item.name, value: '-', change: '0.00%', changeAmt: '0', isUp: null, suffix: item.suffix || '' };
    }
  };

  const results = await Promise.all(
    symbols.map((item) => (item.type === 'rate' ? fetchFedFundsRate() : fetchData(item)))
  );
  if (debugMode) {
    // 진단용: yahoo-finance2 quote 응답에 오버나이트 가격 필드가 숨어 있는지 확인
    let quoteProbe = null;
    try {
      const { default: YahooFinance } = await import('yahoo-finance2');
      const yf = new YahooFinance();
      const q = await yf.quote('SPY', {}, { validateResult: false });
      quoteProbe = {
        keys: Object.keys(q),
        picked: Object.fromEntries(Object.entries(q).filter(([k]) => /overnight|marketstate|premarket|postmarket|regularMarketPrice|regularMarketTime/i.test(k))),
      };
    } catch (e) {
      quoteProbe = { error: String((e && e.message) || e) };
    }
    // 진단용 2: quoteSummary 의 price 모듈(오버나이트 필드가 추가된 곳)
    let summaryProbe = null;
    try {
      const { default: YahooFinance } = await import('yahoo-finance2');
      const yf = new YahooFinance();
      const s = await yf.quoteSummary('SPY', { modules: ['price'] }, { validateResult: false });
      const p = (s && s.price) || {};
      summaryProbe = {
        keys: Object.keys(p),
        picked: Object.fromEntries(Object.entries(p).filter(([k]) => /overnight|marketstate|postmarket|premarket|regularMarketPrice|regularMarketTime/i.test(k))),
      };
    } catch (e) {
      summaryProbe = { error: String((e && e.message) || e) };
    }
    return NextResponse.json({ debug: results.filter((r) => r.debug).map((r) => r.debug), quoteProbe, summaryProbe, serverTime: new Date().toISOString() });
  }
  return NextResponse.json(results);
}