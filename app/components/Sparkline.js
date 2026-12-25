"use client";
// 작은 등락 그래프(스파크라인): 오늘 흐름을 선으로, 전일 종가는 점선으로 표시. 상승=분홍, 하락=파랑.
export default function Sparkline({ data, base, up }) {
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
