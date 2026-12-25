"use client";
// 메인 "미국 경제지표" 줄(물가·고용·성장률). 자료: /api/econ (FRED). 타일을 누르면 /chart 에서 과거 이력을 본다.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Sparkline from './Sparkline';
import { ECON_EVENTS, todayKst } from '../lib/marketCalendar';

const nextDate = (type, today) => ECON_EVENTS.filter((e) => e.type === type && e.date >= today).map((e) => e.date).sort()[0] || null;
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

export default function EconIndicators() {
  const [state, setState] = useState({ items: [], error: null, loading: true });
  const [today] = useState(() => todayKst());

  useEffect(() => {
    let cancelled = false;
    fetch('/api/econ')
      .then((res) => res.json())
      .then((d) => { if (!cancelled) setState({ items: Array.isArray(d?.items) ? d.items : [], error: d?.error || null, loading: false }); })
      .catch(() => { if (!cancelled) setState({ items: [], error: '네트워크 오류', loading: false }); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="mb-12 -mt-8">
      <div className="bg-slate-700 text-white px-4 py-2 flex justify-between items-center gap-2 rounded-t-xl">
        <h2 className="text-sm md:text-base font-bold tracking-tight">미국 경제지표</h2>
        <span className="text-[10px] md:text-xs text-slate-300">물가는 전년 대비 · 출처 FRED</span>
      </div>
      {state.items.length === 0 ? (
        <p className="bg-gray-100 border-x border-b border-gray-200 rounded-b-xl px-4 py-5 text-xs text-gray-500">
          {state.loading ? '경제지표를 불러오는 중…' : `경제지표를 불러오지 못했어요. (${state.error || '알 수 없는 오류'})`}
        </p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border-x border-b border-gray-200 rounded-b-xl overflow-hidden">
          {state.items.map((it) => {
            const up = it.delta > 0 ? true : it.delta < 0 ? false : null;
            const color = up === true ? 'text-pink-600' : up === false ? 'text-blue-500' : 'text-gray-500';
            const next = nextDate(it.event, today);
            return (
              <Link
                key={it.code}
                href={`/chart?symbol=${it.code}&name=${encodeURIComponent(`미국 ${it.name}`)}`}
                title={it.desc}
                className="p-3 md:p-4 border-b md:border-b-0 md:border-r border-white flex flex-col justify-between bg-gray-100 hover:bg-gray-200 transition"
              >
                <span className="text-xs md:text-sm font-bold text-gray-800">{it.name}</span>
                <span className="text-[10px] text-gray-400 font-semibold mb-1.5">{it.value == null ? ' ' : `${it.period} 기준`}</span>
                <div className="flex flex-wrap justify-between items-end gap-x-1 gap-y-1">
                  <span className="text-base font-extrabold tracking-tighter text-gray-900 leading-none whitespace-nowrap">
                    {it.value == null ? '-' : it.value.toFixed(it.digits)}<span className="text-[10px] md:text-xs font-normal ml-0.5 text-gray-500">{it.suffix}</span>
                  </span>
                  {it.value != null && (
                    <span className={`ml-auto text-[10px] md:text-xs font-semibold ${color}`}>
                      {up === true ? '▲ ' : up === false ? '▼ ' : ''}{it.delta === 0 ? '변동 없음' : `${it.delta > 0 ? '+' : ''}${it.delta.toFixed(it.digits)}${it.deltaUnit}`}
                    </span>
                  )}
                </div>
                <Sparkline data={it.spark} up={up} />
                <span className="text-[10px] text-gray-500 mt-1.5">{next ? `다음 발표 ${md(next)}` : ' '}</span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
