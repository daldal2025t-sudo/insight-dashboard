"use client";
// 상세 차트 컴포넌트. 두 곳에서 쓴다:
//   - /chart 페이지(app/chart/page.js): 메인 시세 타일을 누르면 이동 (/chart?symbol=SPY&name=S%26P%20500)
//   - 화면 위 전체 덮개(app/components/ChartOverlay.js): 매매일지·주간데이터·스크리너·ETF투자 표에서 종목을 누르면 열림
// - 일반 종목/지수/환율/원자재/코인: 캔들 + MA20/MA60 + 거래량(아래 칸), 십자선을 대면 그 봉의 시·고·저·종가/등락률 표시
// - 미국 기준금리(FED_FUNDS_RATE): 뉴욕연준 FOMC 목표범위(상단·하단 계단선) + 실효금리(EFFR) 2000년~ 이력
// 차트 엔진은 TradingView Lightweight Charts(v5, Apache-2.0). 두 손가락 확대·축소, 끌어서 이동, 휠 확대가 기본 동작.
// 봉 단위 버튼(분·시간/일/주/월)은 데이터를 새로 받고, 기간 버튼(오늘/1주/…/5년)은 받은 데이터 안에서 "보이는 구간"만 바꾼다.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

export const CHART_BG = '#1c1d22';

const UP = '#db2777'; // 상승: 메인 타일과 같은 분홍
const DOWN = '#3b82f6'; // 하락: 메인 타일과 같은 파랑
const BG = CHART_BG;
const GRID = '#26282e';
const BORDER = '#2f3138';
const KST_OFFSET = 9 * 3600; // 분봉의 시각은 한국시간으로 보여준다

const RATE_SYMBOL = 'FED_FUNDS_RATE';
const isEconSymbol = (s) => String(s || '').startsWith('ECON_'); // 미국 경제지표(lib/econ.js): 선 그래프 하나

const INTRADAY = [
  { key: '1m', label: '1분' },
  { key: '5m', label: '5분' },
  { key: '15m', label: '15분' },
  { key: '60m', label: '1시간' }
];
const BAR_UNITS = [
  { key: '1d', label: '일' },
  { key: '1wk', label: '주' },
  { key: '1mo', label: '월' }
];
// 기간 버튼: 누르면 그 기간에 어울리는 봉 단위로 바꾸고, 그 기간만큼 화면에 맞춘다
const PERIODS = [
  { key: 'today', label: '오늘', interval: '1m' },
  { key: '1w', label: '1주', interval: '15m', days: 7 },
  { key: '1m', label: '1개월', interval: '60m', days: 31 },
  { key: '6m', label: '6개월', interval: '1d', days: 183 },
  { key: '1y', label: '1년', interval: '1d', days: 366 },
  { key: '5y', label: '5년', interval: '1wk', days: 1827 }
];
const RATE_PERIODS = [
  { key: '1y', label: '1년', days: 366 },
  { key: '5y', label: '5년', days: 1827 },
  { key: '10y', label: '10년', days: 3653 },
  { key: 'all', label: '전체' }
];

const isIntraday = (iv) => /^\d+m$/.test(iv);
const pad2 = (n) => String(n).padStart(2, '0');

const fmtNum = (v, maxFrac = 2) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? '-'
    : v.toLocaleString('en-US', { minimumFractionDigits: Math.abs(v) >= 10000 ? 0 : Math.min(2, maxFrac), maximumFractionDigits: Math.abs(v) >= 10000 ? 0 : maxFrac });

const fmtVol = (v) => {
  if (!Number.isFinite(v)) return '-';
  if (v <= 0) return '0';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return String(Math.round(v));
};

// 차트 시간축/십자선 라벨: 분봉은 (한국시간으로 옮겨 둔) unix 초, 일·주·월봉과 금리는 'YYYY-MM-DD'
const fmtTime = (time) => {
  if (typeof time === 'number') {
    const dt = new Date(time * 1000);
    return `${dt.getUTCFullYear()}.${pad2(dt.getUTCMonth() + 1)}.${pad2(dt.getUTCDate())} ${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}`;
  }
  if (typeof time === 'string') return time.replace(/-/g, '.');
  if (time && typeof time === 'object' && 'year' in time) return `${time.year}.${pad2(time.month)}.${pad2(time.day)}`;
  return '';
};

const movingAverage = (bars, n) => {
  const out = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= n) sum -= bars[i - n].close;
    if (i >= n - 1) out.push({ time: bars[i].time, value: Math.round((sum / n) * 10000) / 10000 });
  }
  return out;
};

// 기간 버튼 → 보이기 시작할 봉의 인덱스
const periodStartIndex = (points, period, { intraday, gmtoffset }) => {
  const n = points.length;
  if (n === 0) return 0;
  const minBars = 15;
  let from = 0;
  if (period.key === 'today' && intraday) {
    // 마지막 봉과 같은 "거래소 현지 날짜"의 첫 봉부터
    const dayOf = (t) => Math.floor((t + gmtoffset) / 86400);
    const lastDay = dayOf(points[n - 1].t);
    from = n - 1;
    while (from > 0 && dayOf(points[from - 1].t) === lastDay) from--;
  } else if (period.days) {
    const cutoff = points[n - 1].t - period.days * 86400;
    from = points.findIndex((p) => p.t >= cutoff);
    if (from < 0) from = 0;
  }
  return Math.max(0, Math.min(from, n - minBars));
};

// props: symbol(야후 심볼 또는 'FED_FUNDS_RATE'), name(화면 제목), onBack(‹ 버튼), showHome(우측 '홈' 링크 표시 여부)
// 종목이 바뀌면 상태를 처음부터 다시 잡도록 부모에서 key={symbol} 로 렌더링할 것.
export default function StockChart({ symbol, name, onBack, showHome = false }) {
  const [interval, setInterval_] = useState('1d');
  const [periodKey, setPeriodKey] = useState(symbol === RATE_SYMBOL ? '5y' : isEconSymbol(symbol) ? '10y' : '1y');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hover, setHover] = useState(null);
  const [showIntradayMenu, setShowIntradayMenu] = useState(false);
  const [reloadKey, setReloadKey] = useState(0); // "다시 시도" 버튼용

  const containerRef = useRef(null);
  const areaRef = useRef(null); // 차트 영역(확대·축소 제스처를 브라우저 대신 차트가 받게 할 범위)
  const chartRef = useRef(null);
  const pointsRef = useRef([]); // 기간 계산용 [{ t }]
  const cacheRef = useRef({}); // `${symbol}|${interval}` → 응답 (봉 단위를 왔다 갔다 해도 다시 받지 않게)

  const isEcon = isEconSymbol(symbol);
  const isRate = symbol === RATE_SYMBOL || isEcon; // 봉 단위가 없는 이력형 차트(기준금리·경제지표)
  const periods = isRate ? RATE_PERIODS : PERIODS;
  const period = periods.find((p) => p.key === periodKey) || periods[periods.length - 1];

  // 차트 위에서 두 손가락으로 벌리거나 오므리면 "차트만" 확대·축소되게 한다.
  // 기본 동작이면 휴대폰 브라우저가 화면 전체를 확대해 버려서, 차트 영역에서만 브라우저 확대를 막는다.
  //  - CSS touch-action: none (아래 JSX) — 안드로이드 크롬 등
  //  - 두 손가락 touchstart/touchmove 의 preventDefault — touch-action 을 무시하는 경우 대비
  //  - gesturestart/change/end 의 preventDefault — iOS 사파리의 핀치 확대
  //  - Ctrl+휠(노트북 트랙패드 핀치)도 화면 확대 대신 차트가 처리
  // preventDefault 는 이벤트 전달을 막지 않으므로 차트(lightweight-charts)는 그대로 제스처를 받는다.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const opts = { passive: false };
    const stopMultiTouch = (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); };
    const stopGesture = (e) => e.preventDefault();
    const stopCtrlWheel = (e) => { if (e.ctrlKey) e.preventDefault(); };
    el.addEventListener('touchstart', stopMultiTouch, opts);
    el.addEventListener('touchmove', stopMultiTouch, opts);
    el.addEventListener('gesturestart', stopGesture, opts);
    el.addEventListener('gesturechange', stopGesture, opts);
    el.addEventListener('gestureend', stopGesture, opts);
    el.addEventListener('wheel', stopCtrlWheel, opts);
    return () => {
      el.removeEventListener('touchstart', stopMultiTouch, opts);
      el.removeEventListener('touchmove', stopMultiTouch, opts);
      el.removeEventListener('gesturestart', stopGesture, opts);
      el.removeEventListener('gesturechange', stopGesture, opts);
      el.removeEventListener('gestureend', stopGesture, opts);
      el.removeEventListener('wheel', stopCtrlWheel, opts);
    };
  }, []);

  // 데이터 받기
  useEffect(() => {
    if (!symbol) return;
    const key = isRate ? symbol : `${symbol}|${interval}`;
    if (cacheRef.current[key]) {
      Promise.resolve().then(() => { setData(cacheRef.current[key]); setError(null); setLoading(false); });
      return;
    }
    let cancelled = false;
    Promise.resolve().then(() => { setLoading(true); setError(null); });
    const url = isRate
      ? `/api/chart?symbol=${encodeURIComponent(symbol)}`
      : `/api/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}`;
    fetch(url)
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        if (json && (json.kind === 'ohlc' || json.kind === 'rate' || json.kind === 'econ')) {
          cacheRef.current[key] = json;
          setData(json);
        } else {
          setError((json && json.error) || '차트 데이터를 불러오지 못했습니다.');
        }
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e?.message || '네트워크 오류가 발생했습니다.');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [symbol, interval, isRate, reloadKey]);

  // 기간 버튼 → 보이는 구간 조정
  const applyPeriod = () => {
    const chart = chartRef.current;
    const points = pointsRef.current;
    if (!chart || !points.length || !data) return;
    const n = points.length;
    if (isRate && period.key === 'all') {
      chart.timeScale().fitContent();
      return;
    }
    const from = periodStartIndex(points, period, { intraday: data.kind === 'ohlc' && isIntraday(data.interval), gmtoffset: data.gmtoffset || 0 });
    chart.timeScale().setVisibleLogicalRange({ from: from - 0.5, to: n - 1 + 3 });
  };
  // 차트 그리기 (데이터가 바뀔 때마다 새로 만든다)
  useEffect(() => {
    if (!data || !containerRef.current) return;
    let disposed = false;
    let chart = null;

    (async () => {
      const lw = await import('lightweight-charts');
      if (disposed || !containerRef.current) return;
      const intraday = data.kind === 'ohlc' && isIntraday(data.interval);

      chart = lw.createChart(containerRef.current, {
        autoSize: true,
        layout: {
          background: { type: lw.ColorType.Solid, color: BG },
          textColor: '#9ca3af',
          fontSize: 11,
          panes: { separatorColor: BORDER }
        },
        grid: { vertLines: { color: GRID }, horzLines: { color: GRID } },
        rightPriceScale: { borderColor: BORDER },
        // minBarSpacing 을 기본(0.5px)보다 작게: 일봉 10년·금리 26년치처럼 점이 많아도 "5년/전체" 버튼으로 한 화면에 들어오게
        timeScale: { borderColor: BORDER, timeVisible: intraday, secondsVisible: false, rightOffset: 3, minBarSpacing: 0.05 },
        crosshair: { mode: lw.CrosshairMode.Normal },
        localization: {
          locale: 'ko-KR',
          timeFormatter: fmtTime
          // 가격 표시 형식은 시리즈마다 따로 준다(거래량은 80M 처럼 줄여서) — 여기서 전역 priceFormatter 를 주면 거래량까지 덮어쓴다
        }
      });
      chartRef.current = chart;

      if (data.kind === 'ohlc') {
        const toTime = (c) => (intraday ? c.t + KST_OFFSET : c.d);
        const bars = data.candles.map((c) => ({ time: toTime(c), open: c.o, high: c.h, low: c.l, close: c.c }));
        pointsRef.current = data.candles.map((c) => ({ t: c.t }));

        const priceFormat = { type: 'custom', formatter: (p) => fmtNum(p), minMove: 0.0001 };
        const candle = chart.addSeries(lw.CandlestickSeries, {
          upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, priceFormat
        });
        candle.setData(bars);
        const lineOpts = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat };
        const ma20Data = movingAverage(bars, 20);
        const ma60Data = movingAverage(bars, 60);
        const ma20 = chart.addSeries(lw.LineSeries, { ...lineOpts, color: '#f97316' });
        ma20.setData(ma20Data);
        const ma60 = chart.addSeries(lw.LineSeries, { ...lineOpts, color: '#60a5fa' });
        ma60.setData(ma60Data);
        const ma20ByTime = new Map(ma20Data.map((p) => [String(p.time), p.value]));
        const ma60ByTime = new Map(ma60Data.map((p) => [String(p.time), p.value]));

        // 거래량: 지수·환율처럼 거래량이 없는 종목은 아래 칸을 만들지 않는다
        let vol = null;
        if (data.candles.some((c) => c.v > 0)) {
          vol = chart.addSeries(lw.HistogramSeries, { priceFormat: { type: 'custom', formatter: fmtVol, minMove: 1 }, priceLineVisible: false }, 1);
          vol.setData(data.candles.map((c) => ({ time: toTime(c), value: c.v, color: c.c >= c.o ? `${UP}99` : `${DOWN}99` })));
          const panes = chart.panes();
          if (panes[0]) panes[0].setStretchFactor(3);
          if (panes[1]) panes[1].setStretchFactor(1);
        }

        // 십자선 → 상단 시·고·저·종 표시 (직전 봉 종가 대비 등락)
        const indexByTime = new Map(bars.map((b, i) => [String(b.time), i]));
        const describe = (i) => {
          const c = data.candles[i];
          const prev = i > 0 ? data.candles[i - 1].c : null;
          const key = String(bars[i].time);
          return {
            time: bars[i].time, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v,
            chg: prev != null ? c.c - prev : null,
            pct: prev ? ((c.c - prev) / prev) * 100 : null,
            ma20: ma20ByTime.get(key) ?? null,
            ma60: ma60ByTime.get(key) ?? null
          };
        };
        const last = describe(bars.length - 1);
        setHover({ kind: 'ohlc', ...last, isLast: true });
        chart.subscribeCrosshairMove((param) => {
          const i = param?.time !== undefined ? indexByTime.get(String(param.time)) : undefined;
          setHover(i === undefined ? { kind: 'ohlc', ...last, isLast: true } : { kind: 'ohlc', ...describe(i) });
        });
      } else if (data.kind === 'econ') {
        const rows = data.rows;
        pointsRef.current = rows.map((r) => ({ t: Date.parse(`${r.d}T00:00:00Z`) / 1000 }));
        const line = chart.addSeries(lw.LineSeries, {
          color: '#60a5fa', lineWidth: 2, priceLineVisible: false,
          priceFormat: { type: 'custom', formatter: (p) => `${p.toFixed(data.digits)}${data.suffix}`, minMove: 0.01 }
        });
        line.setData(rows.map((r) => ({ time: r.d, value: r.v })));
        line.createPriceLine({ price: 0, color: '#4b5563', lineWidth: 1, lineStyle: lw.LineStyle.Dotted, axisLabelVisible: false });
        const byDate = new Map(rows.map((r) => [r.d, r]));
        const lastRow = rows[rows.length - 1];
        setHover({ kind: 'econ', ...lastRow });
        chart.subscribeCrosshairMove((param) => {
          const t = param?.time;
          const key = typeof t === 'string' ? t : t && typeof t === 'object' ? `${t.year}-${pad2(t.month)}-${pad2(t.day)}` : null;
          setHover({ kind: 'econ', ...((key && byDate.get(key)) || lastRow) });
        });
      } else {
        // 기준금리: 목표범위 상단/하단(계단선) + EFFR
        const rows = data.rows;
        pointsRef.current = rows.map((r) => ({ t: Date.parse(`${r.d}T00:00:00Z`) / 1000 }));
        const pct = { type: 'custom', formatter: (p) => `${p.toFixed(2)}%`, minMove: 0.01 };
        const step = { lineType: lw.LineType.WithSteps, lineStyle: lw.LineStyle.Dashed, lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false, priceFormat: pct };
        const hi = chart.addSeries(lw.LineSeries, { ...step, color: '#f87171', title: '상단' });
        hi.setData(rows.filter((r) => r.hi !== null).map((r) => ({ time: r.d, value: r.hi })));
        const lo = chart.addSeries(lw.LineSeries, { ...step, color: '#fb923c', title: '하단' });
        lo.setData(rows.filter((r) => r.lo !== null).map((r) => ({ time: r.d, value: r.lo })));
        const effr = chart.addSeries(lw.LineSeries, { color: '#60a5fa', lineWidth: 2, priceLineVisible: false, title: 'EFFR', priceFormat: pct });
        effr.setData(rows.map((r) => ({ time: r.d, value: r.effr })));

        const indexByDate = new Map(rows.map((r, i) => [r.d, i]));
        const lastRow = rows[rows.length - 1];
        setHover({ kind: 'rate', ...lastRow, isLast: true });
        chart.subscribeCrosshairMove((param) => {
          const t = param?.time;
          const key = typeof t === 'string' ? t : t && typeof t === 'object' ? `${t.year}-${pad2(t.month)}-${pad2(t.day)}` : null;
          const i = key ? indexByDate.get(key) : undefined;
          setHover(i === undefined ? { kind: 'rate', ...lastRow, isLast: true } : { kind: 'rate', ...rows[i] });
        });
      }

      // autoSize 가 실제 폭을 잰 다음 프레임에 기간을 맞춘다(폭 0일 때 맞추면 구간이 틀어진다)
      requestAnimationFrame(() => { if (!disposed) applyPeriod(); });
    })();

    return () => {
      disposed = true;
      if (chart) chart.remove();
      if (chartRef.current === chart) chartRef.current = null;
    };
    // applyPeriod 는 periodKey 효과에서 따로 호출한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => { applyPeriod(); }, [periodKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const choosePeriod = (p) => {
    setPeriodKey(p.key);
    if (!isRate && p.interval && p.interval !== interval) setInterval_(p.interval);
  };
  const chooseInterval = (iv) => {
    setShowIntradayMenu(false);
    if (iv !== interval) setInterval_(iv);
  };

  // ===== 상단 요약 =====
  const quote = data?.kind === 'ohlc' ? data.quote : null;
  const qChg = quote && quote.price != null && quote.prevClose ? quote.price - quote.prevClose : null;
  const qPct = qChg != null ? (qChg / quote.prevClose) * 100 : null;
  const upDownClass = (v) => (v > 0 ? 'text-pink-400' : v < 0 ? 'text-blue-400' : 'text-gray-400');
  const sign = (v) => (v > 0 ? '+' : '');
  const intradayLabel = INTRADAY.find((x) => x.key === interval)?.label;
  const rateSummary = data?.kind === 'rate' ? data.summary : null;
  const econSummary = data?.kind === 'econ' ? data.summary : null;
  const rangeText = (lo, hi) => (lo == null || hi == null || lo === hi ? `${(hi ?? lo)?.toFixed(2)}%` : `${lo.toFixed(2)}~${hi.toFixed(2)}%`);

  return (
    <div className="min-h-screen text-gray-100 font-sans" style={{ background: BG, touchAction: 'manipulation' /* 버튼 두 번 탭 시 화면 확대 방지 */ }}>
      <div className="max-w-5xl mx-auto flex flex-col min-h-screen">
        {/* 헤더 */}
        <header className="flex items-center gap-3 px-4 pt-4 pb-3">
          <button
            onClick={onBack}
            aria-label="뒤로"
            className="shrink-0 w-9 h-9 -ml-2 flex items-center justify-center rounded-full hover:bg-white/10 text-2xl leading-none"
          >
            ‹
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h1 className="text-base md:text-lg font-extrabold truncate">{name || symbol || ''}</h1>
              {symbol && !isRate && symbol !== name && <span className="text-xs font-bold text-gray-500">{symbol}</span>}
            </div>
            {quote && quote.price != null && (
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-bold">{fmtNum(quote.price)}{data.currency === 'KRW' ? '원' : ''}</span>
                {qChg != null && (
                  <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${qChg > 0 ? 'bg-pink-500/15 text-pink-400' : qChg < 0 ? 'bg-blue-500/15 text-blue-400' : 'bg-white/10 text-gray-400'}`}>
                    {sign(qChg)}{fmtNum(qChg)} ({sign(qPct)}{qPct.toFixed(2)}%)
                  </span>
                )}
              </div>
            )}
            {rateSummary && (
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-bold">{rangeText(rateSummary.lo, rateSummary.hi)}</span>
                <span className={`text-xs font-bold ${upDownClass(rateSummary.delta)}`}>
                  직전 발표 대비 {sign(rateSummary.delta)}{rateSummary.delta.toFixed(2)}%p
                </span>
              </div>
            )}
            {econSummary && (
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-bold">{econSummary.value.toFixed(data.digits)}{data.suffix}</span>
                <span className="text-xs text-gray-400">{econSummary.period} 기준</span>
                <span className={`text-xs font-bold ${upDownClass(econSummary.delta)}`}>
                  직전({econSummary.prev.toFixed(data.digits)}{data.suffix}) 대비 {sign(econSummary.delta)}{econSummary.delta.toFixed(data.digits)}{data.deltaUnit}
                </span>
              </div>
            )}
          </div>
          {showHome && (
            <Link href="/" className="shrink-0 text-xs font-bold text-gray-400 hover:text-white border border-white/10 rounded-lg px-2.5 py-1.5">홈</Link>
          )}
        </header>

        {/* 봉 단위 (금리는 일별 고정) */}
        {!isRate && (
          <div className="flex items-center gap-1.5 px-4 pb-3 relative">
            <div className="relative">
              <button
                onClick={() => setShowIntradayMenu((v) => !v)}
                className={`text-sm font-bold px-3 py-1.5 rounded-lg border ${intradayLabel ? 'bg-white text-gray-900 border-white' : 'border-white/15 text-gray-300 hover:bg-white/5'}`}
              >
                {intradayLabel || '분·시간'} ▾
              </button>
              {showIntradayMenu && (
                <div className="absolute z-20 mt-1 left-0 rounded-lg border border-white/10 overflow-hidden shadow-xl" style={{ background: '#2a2c33' }}>
                  {INTRADAY.map((x) => (
                    <button
                      key={x.key}
                      onClick={() => chooseInterval(x.key)}
                      className={`block w-full text-left text-sm px-4 py-2 hover:bg-white/10 ${interval === x.key ? 'text-white font-bold' : 'text-gray-300'}`}
                    >
                      {x.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {BAR_UNITS.map((u) => (
              <button
                key={u.key}
                onClick={() => chooseInterval(u.key)}
                className={`text-sm font-bold px-3 py-1.5 rounded-lg ${interval === u.key ? 'bg-white text-gray-900' : 'text-gray-300 hover:bg-white/5'}`}
              >
                {u.label}
              </button>
            ))}
          </div>
        )}

        {/* 십자선 정보 줄 */}
        <div className="px-4 pb-2 min-h-[38px] text-[11px] md:text-xs leading-relaxed">
          {hover && hover.kind === 'ohlc' && (
            <>
              <div className="flex flex-wrap gap-x-2">
                <span className="text-gray-400">{hover.isLast ? '최근' : fmtTime(hover.time)}</span>
                <span>시 <b className={upDownClass(hover.c - hover.o)}>{fmtNum(hover.o)}</b></span>
                <span>고 <b className="text-pink-400">{fmtNum(hover.h)}</b></span>
                <span>저 <b className="text-blue-400">{fmtNum(hover.l)}</b></span>
                <span>종 <b className={upDownClass(hover.chg)}>{fmtNum(hover.c)}</b></span>
                {hover.chg != null && (
                  <span className={upDownClass(hover.chg)}>{sign(hover.chg)}{fmtNum(hover.chg)} ({sign(hover.pct)}{hover.pct.toFixed(2)}%)</span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 text-gray-400">
                {hover.v > 0 && <span>거래량 {fmtVol(hover.v)}</span>}
                <span>MA20 <b style={{ color: '#f97316' }}>{fmtNum(hover.ma20)}</b></span>
                <span>MA60 <b style={{ color: '#60a5fa' }}>{fmtNum(hover.ma60)}</b></span>
              </div>
            </>
          )}
          {hover && hover.kind === 'econ' && data?.kind === 'econ' && (
            <div className="flex flex-wrap gap-x-3">
              <span className="text-gray-400">{hover.d.slice(0, 4)}년 {data.quarterly ? `${Math.floor((Number(hover.d.slice(5, 7)) - 1) / 3) + 1}분기` : `${Number(hover.d.slice(5, 7))}월`}</span>
              <span><b className="text-blue-300">{hover.v.toFixed(data.digits)}{data.suffix}</b></span>
              <span className="text-gray-500">{data.desc}</span>
            </div>
          )}
          {hover && hover.kind === 'rate' && (
            <div className="flex flex-wrap gap-x-3">
              <span className="text-gray-400">{fmtTime(hover.d)}</span>
              <span>목표범위 <b className="text-red-300">{rangeText(hover.lo, hover.hi)}</b></span>
              <span>실효금리(EFFR) <b className="text-blue-300">{hover.effr.toFixed(2)}%</b></span>
            </div>
          )}
        </div>

        {/* 차트 */}
        <div ref={areaRef} className="relative flex-1 min-h-[380px] h-[62vh] border-y select-none" style={{ borderColor: BORDER, touchAction: 'none' }}>
          <div ref={containerRef} className="absolute inset-0" />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400" style={{ background: `${BG}cc` }}>
              불러오는 중…
            </div>
          )}
          {error && !loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-gray-300 px-6 text-center">
              <span>⚠️ {error}</span>
              <button
                onClick={() => setReloadKey((k) => k + 1)}
                className="text-xs font-bold bg-white/10 hover:bg-white/20 px-3 py-1.5 rounded-lg"
              >
                다시 시도
              </button>
            </div>
          )}
        </div>

        {/* 기간 */}
        <div className="flex items-center gap-1 px-3 py-3 overflow-x-auto">
          {periods.map((p) => (
            <button
              key={p.key}
              onClick={() => choosePeriod(p)}
              className={`shrink-0 text-sm font-bold px-3 py-1.5 rounded-lg ${periodKey === p.key ? 'bg-white text-gray-900' : 'text-gray-300 hover:bg-white/5'}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <p className="px-4 pb-6 text-[11px] text-gray-500 leading-relaxed">
          {isEcon
            ? '출처: 세인트루이스 연은 FRED. 이미 발표된 값도 나중에 수정될 수 있어요. 두 손가락으로 확대·축소, 좌우로 끌어서 지난 구간을 볼 수 있어요.'
            : isRate
            ? '출처: 뉴욕연준(NY Fed) — FOMC 목표범위와 실효연방기금금리(EFFR), 2000년 7월부터. EFFR은 미국 영업일마다 전일 값이 발표돼요. 2008년 12월 이전은 목표가 단일 금리라 상단·하단이 같아요.'
            : `출처: Yahoo Finance${data?.kind === 'ohlc' && isIntraday(data.interval) ? ' · 분봉 시각은 한국시간, 장전·장후 포함' : ''}. 두 손가락으로 확대·축소, 좌우로 끌어서 지난 구간을 볼 수 있어요. 분봉은 1분봉 약 5일, 5·15분봉 약 1개월, 1시간봉 약 1년까지만 제공돼요.`}
        </p>
      </div>
    </div>
  );
}
