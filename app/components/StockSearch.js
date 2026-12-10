"use client";
// 메인 상단 종목 검색창. 입력하면 /api/search 로 찾고(0.25초 쉬었다가), 결과를 누르면 상세 차트 덮개를 띄운다.
// - 앱에 이미 있는 미국 대형주 한글 이름표(EARNINGS_TICKERS: 애플, 엔비디아 …)는 서버 응답 전에 바로 보여준다.
// - Enter: 강조된 결과(기본은 첫 번째)를 연다. 결과가 없고 입력이 티커처럼 생겼으면(예: TSLA, 005930.KS) 그대로 연다.
// - ↑/↓ 로 결과 이동, Esc·바깥 클릭으로 목록 닫기.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChartOverlay } from './ChartOverlay';
import { EARNINGS_TICKERS } from '../lib/marketCalendar';

const TICKER_LIKE = /^[A-Za-z0-9.\-^=]{1,15}$/;

export default function StockSearch({ className = '' }) {
  const { openChart, chartOverlay } = useChartOverlay();
  const [q, setQ] = useState('');
  const [remote, setRemote] = useState({ query: '', results: [], error: null, loading: false });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const query = q.trim();

  // 서버 검색 (입력이 멈추고 0.25초 뒤)
  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setRemote((r) => ({ ...r, loading: true }));
      fetch(`/api/search?q=${encodeURIComponent(query)}`)
        .then((res) => res.json())
        .then((data) => {
          if (cancelled) return;
          setRemote({ query, results: Array.isArray(data?.results) ? data.results : [], error: data?.error || null, loading: false });
        })
        .catch(() => {
          if (!cancelled) setRemote({ query, results: [], error: '검색 중 오류가 발생했어요.', loading: false });
        });
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  // 화면에 보여줄 목록 = 앱 내장 한글 이름표 매칭 + 서버 결과 (심볼 기준 중복 제거)
  const items = useMemo(() => {
    if (!query) return [];
    const lower = query.toLowerCase();
    const local = EARNINGS_TICKERS
      .filter((t) => t.name.includes(query) || t.symbol.toLowerCase().startsWith(lower))
      .slice(0, 5)
      .map((t) => ({ symbol: t.symbol, name: t.name, exchange: '미국', type: '' }));
    const server = remote.query === query ? remote.results : [];
    const seen = new Set();
    const out = [];
    for (const r of [...local, ...server]) {
      const key = r.symbol.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
    return out.slice(0, 10);
  }, [query, remote]);

  // 바깥을 누르면 목록 닫기
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); };
  }, [open]);

  const pick = (item) => {
    setOpen(false);
    inputRef.current?.blur();
    openChart(item.symbol, item.name);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Escape') { setOpen(false); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[active]) pick(items[active]);
      else if (TICKER_LIKE.test(query)) pick({ symbol: query.toUpperCase(), name: query.toUpperCase() });
    }
  };

  const loading = query && remote.loading && remote.query !== query;
  const showEmpty = query && !loading && remote.query === query && items.length === 0;

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      {chartOverlay}
      <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-full px-4 py-2.5 shadow-sm focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 transition">
        <svg className="w-4 h-4 shrink-0 text-gray-400" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="9" cy="9" r="6" />
          <path d="M14 14l4 4" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="종목 검색 (엔비디아, TSLA, 삼성전자)"
          aria-label="종목 검색"
          autoComplete="off"
          enterKeyHint="search"
          className="flex-1 min-w-0 bg-transparent outline-none text-sm text-gray-900 placeholder:text-gray-400"
        />
        {q && (
          <button type="button" onClick={() => { setQ(''); setActive(0); inputRef.current?.focus(); }} aria-label="지우기" className="shrink-0 text-gray-300 hover:text-gray-500 text-lg leading-none">
            ×
          </button>
        )}
      </div>

      {open && query && (
        <div className="absolute left-0 right-0 mt-2 bg-white border border-gray-200 rounded-2xl shadow-xl z-50 overflow-hidden">
          {items.length > 0 && (
            <ul className="max-h-80 overflow-y-auto py-1" role="listbox">
              {items.map((it, i) => (
                <li key={it.symbol} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(it)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left ${i === active ? 'bg-blue-50' : 'hover:bg-gray-50'}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-gray-900 truncate">{it.name}</span>
                      <span className="block text-[11px] font-semibold text-gray-400 truncate">
                        {it.symbol}{it.exchange ? ` · ${it.exchange}` : ''}
                      </span>
                    </span>
                    <svg className="w-4 h-4 shrink-0 text-gray-300" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="M2 13l4-5 3 3 5-7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {loading && <p className="px-4 py-3 text-xs text-gray-400">검색 중…</p>}
          {showEmpty && (
            <p className="px-4 py-3 text-xs text-gray-500">
              {remote.error || '검색 결과가 없어요.'}
              {TICKER_LIKE.test(query) && ' Enter를 누르면 티커로 바로 열어요.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
