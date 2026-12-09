"use client";
// 메인 시세 타일을 누르면 열리는 상세 차트 화면: /chart?symbol=SPY&name=S%26P%20500
// 실제 차트는 app/components/StockChart.js (매매일지·ETF투자 화면의 차트 덮개와 같은 컴포넌트).
import { useEffect, useState } from 'react';
import StockChart, { CHART_BG } from '../components/StockChart';

export default function ChartPage() {
  const [target, setTarget] = useState(null);

  // 주소창의 ?symbol=&name= 읽기 (journal 페이지와 같은 방식: Suspense 없이 window.location 사용)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const symbol = (sp.get('symbol') || 'SPY').trim();
    Promise.resolve().then(() => setTarget({ symbol, name: sp.get('name') || symbol }));
  }, []);

  if (!target) return <div className="min-h-screen" style={{ background: CHART_BG }} />;

  return (
    <StockChart
      key={target.symbol}
      symbol={target.symbol}
      name={target.name}
      showHome
      onBack={() => (window.history.length > 1 ? window.history.back() : (window.location.href = '/'))}
    />
  );
}
