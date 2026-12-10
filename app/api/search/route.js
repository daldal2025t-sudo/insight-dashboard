// 메인 상단 종목 검색: GET /api/search?q=엔비디아  →  [{ symbol, name, exchange, type }]
// 두 곳을 동시에 찾아 합친다(한쪽이 실패해도 다른 쪽 결과는 나온다):
//   - 네이버 증권 자동완성(ac.stock.naver.com): 한글 종목명 검색. 국내 종목은 야후 심볼로 바꾼다
//     (코스피 005930 → 005930.KS, 코스닥 → .KQ), 미국 종목은 코드 그대로(BRK.B → BRK-B).
//   - 야후 파이낸스 검색(query2.finance.yahoo.com/v1/finance/search): 영문 이름·티커 검색.
// 결과 symbol 은 그대로 /api/chart?symbol= 에 쓸 수 있는 야후 심볼이다.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const HANGUL = /[가-힣ㄱ-ㆎ]/;
const YAHOO_TYPES = new Set(['EQUITY', 'ETF', 'INDEX', 'MUTUALFUND', 'CRYPTOCURRENCY', 'CURRENCY', 'FUTURE']);

async function searchNaver(q) {
  const url = `https://ac.stock.naver.com/ac?q=${encodeURIComponent(q)}&target=stock`;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://m.stock.naver.com/' },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`naver ac HTTP ${res.status}`);
  const json = await res.json();
  const items = Array.isArray(json?.items) ? json.items : [];
  const out = [];
  for (const it of items) {
    const code = String(it?.code || '').trim();
    const name = String(it?.name || '').trim();
    if (!code || !name) continue;
    const nation = String(it?.nationCode || '').toUpperCase();
    const typeCode = String(it?.typeCode || '');
    const exchange = it?.typeName || typeCode || '';
    if (nation === 'KOR' || /^(KOSPI|KOSDAQ)/i.test(typeCode)) {
      if (/KONEX/i.test(typeCode)) continue; // 야후에 없음
      out.push({ symbol: `${code}${/KOSDAQ/i.test(typeCode) ? '.KQ' : '.KS'}`, name, exchange, type: '국내' });
    } else if (nation === 'USA') {
      out.push({ symbol: code.replace(/\./g, '-'), name, exchange, type: '미국' });
    }
  }
  return out;
}

async function searchYahoo(q) {
  const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0&lang=en-US`;
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`yahoo search HTTP ${res.status}`);
  const json = await res.json();
  return (json?.quotes || [])
    .filter((x) => x?.symbol && YAHOO_TYPES.has(x.quoteType))
    .map((x) => ({
      symbol: x.symbol,
      name: x.shortname || x.longname || x.symbol,
      exchange: x.exchDisp || x.exchange || '',
      type: x.typeDisp || x.quoteType || ''
    }));
}

export async function GET(request) {
  const q = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 40);
  if (!q) return NextResponse.json({ results: [] });

  const [naver, yahoo] = await Promise.allSettled([searchNaver(q), searchYahoo(q)]);
  if (naver.status === 'rejected') console.error('search: naver failed', naver.reason);
  if (yahoo.status === 'rejected') console.error('search: yahoo failed', yahoo.reason);
  const n = naver.status === 'fulfilled' ? naver.value : [];
  const y = yahoo.status === 'fulfilled' ? yahoo.value : [];
  if (naver.status === 'rejected' && yahoo.status === 'rejected') {
    return NextResponse.json({ results: [], error: '검색 서비스에 연결하지 못했어요.' }, { status: 502 });
  }

  // 한글 검색어는 네이버 결과를, 영문·티커는 야후 결과를 앞에 둔다
  const ordered = HANGUL.test(q) ? [...n, ...y] : [...y, ...n];
  const seen = new Set();
  const results = [];
  for (const r of ordered) {
    const key = r.symbol.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(r);
    if (results.length >= 10) break;
  }
  return NextResponse.json({ results }, { headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400' } });
}
