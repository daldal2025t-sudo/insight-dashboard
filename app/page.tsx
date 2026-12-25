"use client";
import { useState, useEffect } from 'react';
import Link from 'next/link';
import AuthButton from './components/AuthButton';
import UpcomingEvents from './components/UpcomingEvents';
import StockSearch from './components/StockSearch';
import { getUsSession, getKrSession } from './lib/marketCalendar';

// 뉴스 카드: 자주 보는 것만 펼쳐 두고, 나머지는 "뉴스 더보기"를 눌러야 불러온다(열기 전에는 기사 요청도 안 함)
const MAIN_NEWS = ['해외증시', '부동산'];
const MORE_NEWS = ['경제', '금융', '기업', '사회', '국제'];

function NewsSection() {
  const [showMore, setShowMore] = useState(false);
  return (
    <section className="flex flex-col gap-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {MAIN_NEWS.map((c) => <NewsCard key={c} category={c} />)}
        {showMore && MORE_NEWS.map((c) => <NewsCard key={c} category={c} />)}
      </div>
      <button
        type="button"
        onClick={() => setShowMore((v) => !v)}
        aria-expanded={showMore}
        className="self-center bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold text-sm px-5 py-2.5 rounded-full shadow-sm transition"
      >
        {showMore ? '뉴스 접기 ▴' : `뉴스 더보기 (${MORE_NEWS.join('·')}) ▾`}
      </button>
    </section>
  );
}

function NewsCard({ category }) {
  const [news, setNews] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setIsLoading(true);
    setError(null);
    fetch(`/api/news?query=${category}&display=20`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setNews(data);
        } else {
          setNews([]);
          setError((data && data.error) || '알 수 없는 형식의 응답을 받았습니다.');
        }
        setIsLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setError(err?.message || '네트워크 오류가 발생했습니다.');
        setIsLoading(false);
      });
  }, [category]);

  const cleanTitle = (title) => title.replace(/<[^>]*>?/gm, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

  if (isLoading) {
    return (
      <article className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 flex justify-center items-center h-[520px]">
        <span className="text-gray-400 font-bold">{category} 뉴스를 수집 중입니다... ⏳</span>
      </article>
    );
  }

  if (error) {
    return (
      <article className="bg-white rounded-2xl p-6 shadow-sm border border-red-100 flex flex-col justify-center items-center h-[520px] gap-2 text-center px-8">
        <span className="text-2xl">⚠️</span>
        <p className="text-red-500 font-bold text-sm">{category} 뉴스를 불러오지 못했습니다</p>
        <p className="text-gray-400 text-xs break-keep">{error}</p>
      </article>
    );
  }

  return (
    <article className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 hover:shadow-md transition flex flex-col justify-between">
      <div>
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-2">
            <h3 className="text-xl font-bold text-gray-900">{category}</h3>
            {news.length > 10 && (
              <button
                onClick={() => setExpanded((prev) => !prev)}
                className="text-xs font-bold text-blue-600 hover:text-blue-700 transition"
              >
                {expanded ? '접기 ▴' : '더보기 ▾'}
              </button>
            )}
          </div>
          <span className="bg-gray-100 text-gray-500 text-xs px-2 py-1 rounded-md">{news.length} articles</span>
        </div>
        {news[0] && (
          <a href={news[0].link} target="_blank" rel="noreferrer" className="block mb-4 pb-4 border-b border-gray-100 group">
            <p className="text-red-500 text-sm font-bold mb-1">🔥 주요 기사</p>
            <p className="font-bold text-gray-800 line-clamp-2 group-hover:text-blue-600 transition">{cleanTitle(news[0].title)}</p>
          </a>
        )}
        <ul className="flex flex-col gap-3">
          {news.slice(1, expanded ? 20 : 10).map((article, index) => (
            <li key={index} className="flex gap-3 items-start group">
              <span className="text-blue-500 font-bold text-sm shrink-0">{index + 1 < 10 ? `0${index + 1}` : index + 1}</span>
              <a href={article.link} target="_blank" rel="noreferrer" className="text-gray-600 text-sm line-clamp-2 group-hover:text-gray-900 transition">{cleanTitle(article.title)}</a>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

// 화면 상단 검정색 "바로가기" 바. 해외주식 기사 사이트 5개는 모두 "더보기"로 접어둔다.
function QuickLinksSection() {
  const [showMore, setShowMore] = useState(false);

  return (
    <section className="bg-black text-white rounded-2xl p-6 shadow-lg mb-12">
      <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
        <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
          <span className="text-red-400 font-bold text-xs bg-red-950/50 px-2 py-0.5 rounded border border-red-900 min-w-[56px] text-center">Global</span>
          <a href="https://www.hankyung.com/globalmarket/1123" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">한경 글로벌마켓</a>
        </li>
        <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
          <span className="text-pink-400 font-bold text-xs bg-pink-950/50 px-2 py-0.5 rounded border border-pink-900 min-w-[56px] text-center">Index</span>
          <a href="https://www.indexergo.com/index?group=usa" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">Indexergo Map</a>
        </li>
        <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
          <span className="text-purple-400 font-bold text-xs bg-purple-950/50 px-2 py-0.5 rounded border border-purple-900 min-w-[56px] text-center">StockA</span>
          <a href="https://stockanalysis.com/" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">StockAnalysis</a>
        </li>
        <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
          <span className="text-amber-400 font-bold text-xs bg-amber-950/50 px-2 py-0.5 rounded border border-amber-900 min-w-[56px] text-center">Cycle</span>
          <a href="https://institutional.fidelity.com/app/item/RD_13569_40890.html" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">경기사이클</a>
          <span className="shrink-0 text-[11px] text-gray-500 font-medium">1·4·7·10월 발표</span>
        </li>
        <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
          <span className="text-emerald-400 font-bold text-xs bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-900 min-w-[56px] text-center">FED</span>
          <a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">FED 점도표</a>
          <span className="shrink-0 text-[11px] text-gray-500 font-medium">3·6·9·12월 발표</span>
        </li>

        {/* 🆕 해외주식 기사 사이트 5개: 모두 "더보기"를 눌러야 보임 */}
        {showMore && (
          <>
            <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
              <span className="text-cyan-400 font-bold text-xs bg-cyan-950/50 px-2 py-0.5 rounded border border-cyan-900 min-w-[56px] text-center">FN</span>
              <a href="https://www.fnnews.com/section/001002000" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">파이낸셜뉴스 국제경제</a>
            </li>
            <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
              <span className="text-rose-400 font-bold text-xs bg-rose-950/50 px-2 py-0.5 rounded border border-rose-900 min-w-[56px] text-center">MT</span>
              <a href="https://www.mt.co.kr/world" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">머니투데이 월드</a>
            </li>
            <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
              <span className="text-orange-400 font-bold text-xs bg-orange-950/50 px-2 py-0.5 rounded border border-orange-900 min-w-[56px] text-center">Chosun</span>
              <a href="https://biz.chosun.com/international" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">조선비즈 인터내셔널</a>
            </li>
            <li className="flex gap-4 items-center border-b border-gray-900 pb-3">
              <span className="text-teal-400 font-bold text-xs bg-teal-950/50 px-2 py-0.5 rounded border border-teal-900 min-w-[56px] text-center">Sedaily</span>
              <a href="https://www.sedaily.com/world" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">서울경제 월드</a>
            </li>
            <li className="flex gap-4 items-center">
              <span className="text-lime-400 font-bold text-xs bg-lime-950/50 px-2 py-0.5 rounded border border-lime-900 min-w-[56px] text-center">GEnews</span>
              <a href="https://www.g-enews.com/list.php?ct=g080200" target="_blank" rel="noreferrer" className="text-gray-200 hover:text-white hover:underline transition text-base md:text-lg font-bold truncate">글로벌이코노믹</a>
            </li>
          </>
        )}
      </ul>

      <button
        onClick={() => setShowMore((prev) => !prev)}
        className="mt-4 text-xs font-bold text-gray-400 hover:text-white transition"
      >
        {showMore ? '해외주식 기사 사이트 접기 ▴' : '해외주식 기사 사이트 더보기 (+5) ▾'}
      </button>
    </section>
  );
}

// 작은 등락 그래프(스파크라인): 오늘 흐름을 선으로, 전일 종가는 점선으로 표시. 상승=분홍, 하락=파랑.
function Sparkline({ data, base, up }) {
  if (!Array.isArray(data) || data.length < 2) return null;
  const w = 100;
  const h = 30;
  const pad = 3;
  const hasBase = typeof base === 'number' && isFinite(base);
  const min = Math.min(...data, ...(hasBase ? [base] : []));
  const max = Math.max(...data, ...(hasBase ? [base] : []));
  const span = max - min || 1;
  const x = (i) => (i / (data.length - 1)) * w;
  const y = (v) => h - pad - ((v - min) / span) * (h - pad * 2);
  const line = data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const color = up === true ? '#db2777' : up === false ? '#3b82f6' : '#9ca3af';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full h-7 mt-2" aria-hidden="true">
      {hasBase && <line x1="0" x2={w} y1={y(base)} y2={y(base)} stroke="#d1d5db" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      <polygon points={`0,${h} ${line} ${w},${h}`} fill={color} fillOpacity="0.10" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// 지금 미국장이 정규장/프리마켓/애프터/오버나이트 중 어디인지, 한국장은 열려 있는지 표시 (30초마다 갱신)
function MarketSessionBar({ dataSessions }) {
  const [now, setNow] = useState(null);

  useEffect(() => {
    Promise.resolve().then(() => setNow(new Date()));
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  if (!now) return null;
  const us = getUsSession(now);
  const kr = getKrSession(now);
  const dot = (key) =>
    key === 'regular' ? 'bg-green-500' : key === 'overnight' ? 'bg-indigo-500' : key === 'pre' || key === 'post' ? 'bg-amber-500' : 'bg-gray-400';
  const NAMES = { PRE: '장전', REGULAR: '정규장', POST: '장후', OVERNIGHT: '오버나이트' };

  // 지금은 오버나이트인데 ETF 시세 데이터가 오버나이트까지 안 와 있으면 알려준다(데이터 제공처 한계)
  const lagging = us.key === 'overnight' && dataSessions.length > 0 && !dataSessions.includes('OVERNIGHT');
  const dataName = lagging ? NAMES[dataSessions[0]] || '' : '';

  return (
    <div className="bg-gray-100 border-x border-gray-200 px-4 py-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] md:text-xs font-bold text-gray-600">
      <span className="flex items-center gap-1.5">
        <span className={`inline-block w-2 h-2 rounded-full ${dot(us.key)}`} />
        미국 {us.label}{us.endKst ? <span className="font-medium text-gray-400"> ~{us.endKst}</span> : null}
      </span>
      <span className="flex items-center gap-1.5">
        <span className={`inline-block w-2 h-2 rounded-full ${dot(kr.key)}`} />
        한국 {kr.label}{kr.endKst ? <span className="font-medium text-gray-400"> ~{kr.endKst}</span> : null}
      </span>
      {lagging && dataName && (
        <span className="font-medium text-amber-600">※ ETF 시세는 &apos;{dataName}&apos; 시점까지만 제공되고 있어요</span>
      )}
    </div>
  );
}

function StockTicker() {
  const [liveData, setLiveData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // silent=true: 자동 갱신용. 로딩/오류 표시를 건드리지 않고, 실패해도 기존 시세를 그대로 둔다.
  const fetchStocks = (silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    fetch('/api/stocks')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setLiveData(data);
          setError(null);
        } else if (!silent) {
          setLiveData([]);
          setError((data && data.error) || '알 수 없는 형식의 응답을 받았습니다.');
        }
        setIsLoading(false);
      })
      .catch(err => {
        console.error(err);
        if (!silent) setError(err?.message || '네트워크 오류가 발생했습니다.');
        setIsLoading(false);
      });
  };

  useEffect(() => { fetchStocks(); }, []);

  // 화면이 보이는 동안 30초마다 시세 자동 갱신 (탭을 다시 열었을 때도 바로 갱신)
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') fetchStocks(true); };
    const id = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const defaultStocks = Array(8).fill({ name: '-', value: '-', change: '-', changeAmt: '0', isUp: null });
  const defaultMacros = Array(6).fill({ name: '-', value: '-', change: '-', changeAmt: '0', isUp: null });

  const line1Stocks = liveData && liveData.length >= 8 ? liveData.slice(0, 8) : defaultStocks;
  const line2Macros = liveData && liveData.length >= 14 ? liveData.slice(8, 14) : defaultMacros;

  // 🔥 사용자님의 100% 오리지널 코드! (화살표, 하단 컬러 바, 우측 정렬 모두 원상 복구)
  // 타일을 누르면 /chart 로 이동해 캔들·이동평균·거래량 차트를 크게 본다(code 가 있을 때만).
  // 가격 줄은 flex-wrap: 폭이 좁은 모바일(2열)에서는 등락률이 다음 줄(오른쪽 정렬)로 내려가서 가격이 잘리지 않는다.
  const renderItem = (item, index) => {
    const content = (
      <>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mb-2 min-w-0">
        <span className="text-xs md:text-sm font-bold text-gray-800 truncate">{item.name}</span>
        {item.ticker && <span className="shrink-0 text-[10px] md:text-xs font-bold text-gray-400">{item.ticker}</span>}
        {item.isEtf && <span className="shrink-0 text-[9px] font-bold px-1 py-px rounded bg-gray-200 text-gray-500">ETF</span>}
        {item.drawdown && (
          <span title="최근 52주 고점 대비 현재가 (현물 지수 기준)" className={`shrink-0 text-[9px] md:text-[10px] font-bold px-1.5 py-0.5 rounded border tracking-tighter ${item.drawdown.startsWith('-') ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-pink-50 text-pink-600 border-pink-100'}`}>
            52주 고점대비 {item.drawdown}
          </span>
        )}
      </div>
      <div className="flex flex-wrap justify-between items-end gap-x-1 gap-y-1.5">
        <span className="text-base font-extrabold tracking-tighter text-gray-900 leading-none whitespace-nowrap pr-1">
          {item.value}<span className="text-[10px] md:text-xs font-normal ml-0.5 text-gray-500">{item.suffix || ''}</span>
        </span>
        <div className="flex flex-col items-end gap-1 shrink-0 ml-auto">
          <div className="flex items-center gap-0.5 md:gap-1 leading-none">
            {item.primaryLabel && (
              <span className="text-[9px] bg-gray-300 text-gray-600 px-1 rounded font-bold tracking-tighter">{item.primaryLabel}</span>
            )}
            {item.isUp === true && <svg className="w-3 h-3 md:w-3.5 md:h-3.5 text-pink-600" fill="currentColor" viewBox="0 0 20 20"><path d="M10 3l7 9h-4v5H7v-5H3l7-9z" /></svg>}
            {item.isUp === false && <svg className="w-3 h-3 md:w-3.5 md:h-3.5 text-blue-500" fill="currentColor" viewBox="0 0 20 20"><path d="M10 17l-7-9h4V3h6v5h4l-7 9z" /></svg>}
            <span className={`text-[10px] md:text-xs font-semibold ${item.isUp === true ? 'text-pink-600' : item.isUp === false ? 'text-blue-500' : 'text-gray-500'}`}>
              {item.changeAmt && `${item.changeAmt} `}({item.change})
            </span>
          </div>
          {item.spotChange && (
            <div className="flex items-center gap-0.5 md:gap-1 leading-none mt-1">
              <span className="text-[9px] bg-gray-300 text-gray-600 px-1 rounded font-bold tracking-tighter">{item.secondaryLabel || '현'}</span>
              {item.isSpotUp === true && <svg className="w-2.5 h-2.5 md:w-3 md:h-3 text-pink-600" fill="currentColor" viewBox="0 0 20 20"><path d="M10 3l7 9h-4v5H7v-5H3l7-9z" /></svg>}
              {item.isSpotUp === false && <svg className="w-2.5 h-2.5 md:w-3 md:h-3 text-blue-500" fill="currentColor" viewBox="0 0 20 20"><path d="M10 17l-7-9h4V3h6v5h4l-7 9z" /></svg>}
              <span className={`text-[10px] md:text-[11px] font-semibold ${item.isSpotUp === true ? 'text-pink-600' : item.isSpotUp === false ? 'text-blue-500' : 'text-gray-500'}`}>
                {item.spotChange}
              </span>
            </div>
          )}
        </div>
      </div>
      {/* 작은 그래프가 있으면 그래프만, 없을 때(데이터 실패 등)만 예전의 빨강/파랑 바를 보여준다 */}
      {item.spark ? (
        <Sparkline data={item.spark} base={item.sparkBase} up={item.isUp} />
      ) : (
        <div className={`h-1 w-full mt-2 md:mt-3 ${item.isUp === true ? 'bg-pink-600' : item.isUp === false ? 'bg-blue-500' : 'bg-gray-300'}`}></div>
      )}
      </>
    );
    const tileClass = 'p-3 md:p-4 border-b md:border-b-0 md:border-r border-white flex flex-col justify-between bg-gray-100 hover:bg-gray-200 transition';
    if (!item.code) {
      return <div key={index} className={`${tileClass} cursor-default`}>{content}</div>;
    }
    const href = `/chart?symbol=${encodeURIComponent(item.code)}&name=${encodeURIComponent(item.name || item.code)}`;
    return (
      <Link key={index} href={href} title={`${item.name} 차트 보기`} className={`${tileClass} cursor-pointer active:bg-gray-200`}>
        {content}
      </Link>
    );
  };

  return (
    <section className="mb-12 flex flex-col gap-4">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs md:text-sm font-bold px-4 py-3 rounded-xl flex items-center justify-between gap-3">
          <span>⚠️ 시세를 불러오지 못했습니다: {error}</span>
          <button onClick={() => fetchStocks()} className="shrink-0 text-xs bg-red-600 text-white px-3 py-1.5 rounded-md hover:bg-red-700 transition">다시 시도</button>
        </div>
      )}
      <div>
        <div className="bg-gray-500 text-white px-4 py-2 flex justify-between items-center rounded-t-xl">
          <h2 className="text-sm md:text-base font-bold tracking-tight">글로벌 핵심 증시 (선물/현물 듀얼)</h2>
          <Link href="/journal?tab=weekly" className="text-xs bg-gray-600 hover:bg-gray-700 px-3 py-1.5 rounded-md transition flex items-center gap-1">📊 주간데이터 →</Link>
        </div>
        <MarketSessionBar dataSessions={Array.from(new Set((liveData || []).filter((i) => i.isEtf && i.session).map((i) => i.session)))} />
        <div className="grid grid-cols-2 md:grid-cols-4 border-x border-b border-gray-200 rounded-b-xl overflow-hidden">
          {line1Stocks.map((stock, index) => renderItem(stock, index))}
        </div>
      </div>
      <div>
        <div className="bg-slate-700 text-white px-4 py-2 flex justify-between items-center rounded-t-xl">
          <h2 className="text-sm md:text-base font-bold tracking-tight">외환 및 주요 거시경제 지표</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border-x border-b border-gray-200 rounded-b-xl overflow-hidden">
          {line2Macros.map((macro, index) => renderItem(macro, index))}
        </div>
      </div>
    </section>
  );
}

// 다른 화면으로 가는 버튼: 넓은 화면(lg 이상)은 상단 오른쪽 둥근 버튼, 휴대폰·태블릿은 화면 아래 고정 탭 바
const NAV_ITEMS = [
  { href: '/infinite', icon: '📈', label: '무매&VR', cls: 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-90' },
  { href: '/archive', icon: '📚', label: 'ETF투자', cls: 'bg-black hover:bg-gray-800' },
  { href: '/journal', icon: '📝', label: '100배주', cls: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-90' },
  { href: '/calendar', icon: '📅', label: '일정', cls: 'bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-90' }
];

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 pb-24 lg:pb-8 font-sans">
      <header className="max-w-7xl mx-auto mb-6 md:mb-8 border-b border-gray-200 pb-4 md:pb-6">
        {/* 휴대폰: [제목 ··· 계정] / [검색창 전체 폭]   넓은 화면: [제목][검색창][버튼들][계정] */}
        <div className="flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-3 md:gap-4 xl:gap-6">
          <h1 className="order-1 text-2xl md:text-3xl xl:text-4xl font-extrabold text-gray-900 shrink-0">KIJAY Insight</h1>
          <StockSearch className="order-3 md:order-2 w-full md:w-auto md:flex-1 md:min-w-[160px] md:max-w-md" />
          <nav className="hidden lg:flex order-3 gap-2 ml-auto shrink-0">
            {NAV_ITEMS.map((n) => (
              <Link key={n.href} href={n.href} className={`${n.cls} text-white px-3.5 xl:px-5 py-2.5 rounded-full font-bold text-sm whitespace-nowrap transition shadow-md flex items-center gap-1`}>
                {n.icon} {n.label}<span className="hidden xl:inline"> →</span>
              </Link>
            ))}
          </nav>
          <div className="order-2 md:order-4 ml-auto lg:ml-0 shrink-0">
            <AuthButton />
          </div>
        </div>
      </header>

      {/* 휴대폰·태블릿 하단 탭 바 */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-gray-200 pb-[env(safe-area-inset-bottom)]" aria-label="메뉴">
        <div className="grid grid-cols-4 max-w-xl mx-auto">
          {NAV_ITEMS.map((n) => (
            <Link key={n.href} href={n.href} className="flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-bold text-gray-600 hover:text-gray-900 active:bg-gray-100">
              <span className="text-xl leading-none" aria-hidden="true">{n.icon}</span>
              {n.label}
            </Link>
          ))}
        </div>
      </nav>

      <main className="max-w-7xl mx-auto">
        <StockTicker />
        <UpcomingEvents />
        <QuickLinksSection />

        <NewsSection />
      </main>
    </div>
  );
}