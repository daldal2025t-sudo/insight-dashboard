// 해외주식 속보·중요 기사: GET /api/market-news → { items, topics, updatedAt }
// 네이버 검색 API(최신순)로 여러 검색어를 한꺼번에 받아 lib/newsScore.js 규칙으로 고르고 묶는다.
// 결과를 3분 캐시: 검색어 10개 × 하루 480회 = 최대 4,800회로 네이버 하루 한도(25,000회) 안.
import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { rankNews, TOPICS } from '../../lib/newsScore';

export const dynamic = 'force-dynamic';

const QUERIES = ['뉴욕증시', '미국 증시 속보', '연준 금리', '미국 물가 고용', '나스닥', '엔비디아', '빅테크', '미국 관세', '국제유가', '미국 반도체 AI'];

async function search(query) {
  const res = await fetch(`https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent(query)}&display=50&sort=date`, {
    headers: { 'X-Naver-Client-Id': process.env.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': process.env.NAVER_CLIENT_SECRET },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw new Error(`네이버 검색 HTTP ${res.status}`);
  const json = await res.json();
  return Array.isArray(json?.items) ? json.items : [];
}

const getMarketNews = unstable_cache(async () => {
  const settled = await Promise.allSettled(QUERIES.map(search));
  const ok = settled.filter((r) => r.status === 'fulfilled');
  if (!ok.length) throw new Error(settled[0]?.reason?.message || '기사 검색 실패'); // 실패는 캐시하지 않음
  return { items: rankNews(ok.flatMap((r) => r.value)), updatedAt: new Date().toISOString() };
}, ['market-news-v1'], { revalidate: 180 });

export async function GET() {
  if (!process.env.NAVER_CLIENT_ID || !process.env.NAVER_CLIENT_SECRET) {
    return NextResponse.json({ error: 'NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 환경변수가 설정되지 않았습니다.' }, { status: 500 });
  }
  try {
    const data = await getMarketNews();
    return NextResponse.json({ ...data, topics: TOPICS.map(({ key, label, why }) => ({ key, label, why })) });
  } catch (e) {
    console.error('market-news failed', e);
    return NextResponse.json({ error: '속보·중요 기사를 불러오지 못했습니다.' }, { status: 502 });
  }
}
