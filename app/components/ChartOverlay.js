"use client";
// 지금 보던 화면(탭·스크롤·입력값)을 그대로 둔 채 상세 차트를 화면 전체에 덮어 띄운다.
// 매매일지(/journal)와 ETF투자(/archive)처럼 탭 상태가 컴포넌트 안에만 있는 페이지에서
// /chart 로 이동하면 돌아올 때 첫 탭으로 초기화되기 때문에, 이동 대신 이 덮개를 쓴다.
//
// 사용법:
//   const { openChart, chartOverlay } = useChartOverlay();
//   ... <ChartButton symbol="SPY" name="S&P 500" onOpen={openChart}>S&P 500</ChartButton>
//   ... {chartOverlay}   ← 페이지 JSX 어딘가에 한 번 렌더링
//
// 휴대폰 뒤로가기: 열 때 history.pushState 로 기록을 하나 쌓아 두고, 뒤로가기(popstate)가 오면 덮개만 닫는다.
// ‹ 버튼도 history.back() 으로 닫아서 두 경로가 항상 같은 상태가 되게 한다.
import { useCallback, useEffect, useRef, useState } from 'react';
import StockChart, { CHART_BG } from './StockChart';

export function useChartOverlay() {
  const [target, setTarget] = useState(null);
  const pushedRef = useRef(false);

  const openChart = useCallback((symbol, name) => {
    const s = (symbol || '').trim();
    if (!s) return;
    setTarget({ symbol: s, name: name || s });
    try {
      window.history.pushState({ ...(window.history.state || {}), chartOverlay: true }, '');
      pushedRef.current = true;
    } catch {
      pushedRef.current = false;
    }
  }, []);

  const closeChart = useCallback(() => {
    if (pushedRef.current) window.history.back(); // → popstate 에서 닫힘
    else setTarget(null);
  }, []);

  useEffect(() => {
    if (!target) return;
    const onPop = () => {
      pushedRef.current = false;
      setTarget(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') closeChart();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // 덮개 뒤의 페이지가 같이 스크롤되지 않게
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [target, closeChart]);

  const chartOverlay = target ? (
    <div className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain" style={{ background: CHART_BG }} role="dialog" aria-modal="true" aria-label={`${target.name} 차트`}>
      <StockChart key={target.symbol} symbol={target.symbol} name={target.name} onBack={closeChart} />
    </div>
  ) : null;

  return { openChart, closeChart, chartOverlay };
}

// 종목 이름 자리에 쓰는 버튼: 누르면 차트 덮개를 연다. 심볼이 없으면 그냥 글자로 보여준다.
// className 은 원래 글자에 쓰던 스타일을 그대로 넘기면 된다(버튼 기본 스타일은 모두 지움).
// truncate: 한 줄로 자르기(매매일지처럼 좁은 칸). 기본은 원래 글자처럼 줄바꿈 허용.
export function ChartButton({ symbol, name, onOpen, className = '', title, truncate = false, children }) {
  if (!symbol) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(symbol, name);
      }}
      title={title || `${name || symbol} 차트 보기`}
      className={`group appearance-none bg-transparent border-0 p-0 m-0 text-left cursor-pointer inline-flex items-center gap-1 max-w-full ${className}`}
    >
      <span className={`min-w-0 group-hover:underline underline-offset-2 ${truncate ? 'truncate' : ''}`}>{children}</span>
      <svg className="w-3 h-3 shrink-0 text-gray-300 group-hover:text-gray-500" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M2 13l4-5 3 3 5-7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
