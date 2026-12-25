"use client";
// 메인 "해외주식 속보·중요 기사". 자료: /api/market-news (규칙 기반 선별, lib/newsScore.js).
// 종목 칩을 누르면 상세 차트 덮개. 매매일지·스크리너에 있는 내 종목이 나온 기사는 ★ 표시하고 위로 올린다.
import { useEffect, useMemo, useState } from 'react';
import { useChartOverlay } from './ChartOverlay';
import { readMyTickers } from '../lib/marketCalendar';

const FIRST = 6;
const MY_BONUS = 15;

function ago(iso, now) {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.floor(m / 60)}시간 전`;
}

export default function MarketNews() {
  const { openChart, chartOverlay } = useChartOverlay();
  const [state, setState] = useState({ items: [], topics: [], now: 0, error: null, loading: true });
  const [mine, setMine] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'breaking' | 'mine' | 주제 key
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      setMine(readMyTickers());
      fetch('/api/market-news')
        .then((res) => res.json())
        .then((d) => {
          if (cancelled) return;
          if (Array.isArray(d?.items)) setState({ items: d.items, topics: d.topics || [], now: Date.now(), error: null, loading: false });
          else setState((s) => ({ ...s, error: d?.error || '기사를 불러오지 못했어요.', loading: false }));
        })
        .catch(() => { if (!cancelled) setState((s) => ({ ...s, error: '네트워크 오류가 발생했어요.', loading: false })); });
    };
    Promise.resolve().then(load);
    // 화면이 보이는 동안 3분마다 새 기사 확인
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 180000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  const topicBy = useMemo(() => Object.fromEntries(state.topics.map((t) => [t.key, t])), [state.topics]);
  const items = useMemo(() => {
    const set = new Set(mine);
    return state.items
      .map((it) => ({ ...it, isMine: it.companies.some((c) => set.has(c.symbol)) }))
      .sort((a, b) => b.score + (b.isMine ? MY_BONUS : 0) - (a.score + (a.isMine ? MY_BONUS : 0)));
  }, [state.items, mine]);

  // 지금 어떤 주제가 많은지(기사 묶음 수) → 필터 버튼 겸 흐름 요약
  const counts = useMemo(() => {
    const c = {};
    items.forEach((it) => it.topics.forEach((k) => { c[k] = (c[k] || 0) + 1; }));
    return Object.entries(c).filter(([k]) => topicBy[k]).sort((a, b) => b[1] - a[1]);
  }, [items, topicBy]);
  const nBreaking = items.filter((i) => i.breaking).length;
  const nMine = items.filter((i) => i.isMine).length;

  const filtered = items.filter((it) => filter === 'all' || (filter === 'breaking' ? it.breaking : filter === 'mine' ? it.isMine : it.topics.includes(filter)));
  const shown = showAll ? filtered : filtered.slice(0, FIRST);

  const chip = (key, label) => (
    <button
      key={key}
      type="button"
      onClick={() => { setFilter(key); setShowAll(false); }}
      aria-pressed={filter === key}
      className={`shrink-0 text-xs font-bold px-3 py-1.5 rounded-full border transition ${filter === key ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
    >
      {label}
    </button>
  );

  return (
    <section className="mb-12 bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100">
      {chartOverlay}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-3">
        <h2 className="text-lg md:text-xl font-bold text-gray-900">🚨 해외주식 속보·중요 기사</h2>
        <span className="text-[11px] text-gray-400">최근 24시간 · 3분마다 갱신</span>
      </div>

      {items.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-1">
          {chip('all', `전체 ${items.length}`)}
          {nBreaking > 0 && chip('breaking', `속보 ${nBreaking}`)}
          {nMine > 0 && chip('mine', `★ 내 종목 ${nMine}`)}
          {counts.map(([k, n]) => chip(k, `${topicBy[k].label} ${n}`))}
        </div>
      )}

      {state.loading && <p className="text-sm text-gray-400 py-8 text-center">기사를 모으는 중…</p>}
      {state.error && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 my-2">{state.error}</p>}
      {!state.loading && !state.error && filtered.length === 0 && <p className="text-sm text-gray-400 py-8 text-center">지금은 해당하는 기사가 없어요.</p>}

      <ul className="divide-y divide-gray-100">
        {shown.map((it) => {
          const main = topicBy[it.topics[0]];
          return (
            <li key={it.url} className="py-3.5">
              <div className="flex flex-wrap items-center gap-1.5 mb-1.5 text-[10px] md:text-[11px] font-bold">
                {it.breaking && <span className="bg-red-600 text-white px-1.5 py-0.5 rounded">속보</span>}
                {it.level === 'high' && <span className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">중요</span>}
                {it.isMine && <span className="bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded">★ 내 종목</span>}
                {it.topics.slice(0, 2).map((k) => topicBy[k] && <span key={k} className="bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">{topicBy[k].label}</span>)}
                <span className="font-medium text-gray-400">{ago(it.time, state.now)} · {it.source}{it.outlets > 1 ? ` 외 ${it.outlets - 1}곳 보도` : ''}</span>
              </div>
              <a href={it.url} target="_blank" rel="noreferrer" className="block text-sm md:text-base font-bold text-gray-900 hover:text-blue-600 leading-snug break-keep">{it.title}</a>
              {it.summary && <p className="text-xs md:text-sm text-gray-500 mt-1 line-clamp-2">{it.summary}</p>}
              {main && <p className="text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2 mt-2 break-keep"><b>체크 포인트</b> {main.why}</p>}
              {it.companies.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {it.companies.map((c) => (
                    <button key={c.symbol} type="button" onClick={() => openChart(c.symbol, c.name)} title={`${c.name} 차트 보기`} className="text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded-full">
                      📈 {c.name} {c.symbol !== c.name && <span className="text-blue-400">{c.symbol}</span>}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {filtered.length > FIRST && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full mt-2 text-sm font-bold text-gray-600 bg-gray-50 hover:bg-gray-100 rounded-lg py-2.5">
          {showAll ? '접기 ▴' : `${filtered.length - FIRST}건 더보기 ▾`}
        </button>
      )}
      <p className="text-[11px] text-gray-400 mt-3 break-keep">속보 표시, 주제, 보도한 언론사 수, 시간으로 자동 선별해요. 체크 포인트는 주제별 일반 설명이고 매수·매도 의견이 아니에요.</p>
    </section>
  );
}
