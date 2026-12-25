// 해외주식 "속보·중요 기사" 고르기. 외부 AI 없이 규칙으로 점수를 매긴다(무료·즉시).
//   점수 = 속보 표시 + 주제 중요도(가장 높은 것 + 추가 주제 조금) + 여러 언론사가 함께 보도한 정도
//          + 주요 종목 언급 - 지난 시간 - 광고/칼럼 등 감점
// 기사 내용의 진위나 주가 방향은 판단하지 않는다. why 는 그 "주제"가 왜 중요한지에 대한 일반 설명이다.
import { EARNINGS_TICKERS } from './marketCalendar';

export const TOPICS = [
  { key: 'fed', label: '연준·금리', weight: 32, re: /연준|FOMC|기준금리|금리\s?(인상|인하|동결|결정)|파월|워시|점도표|매파|비둘기파|국채\s?금리|양적\s?(긴축|완화)/, why: '금리는 주식 가치 평가의 기준이에요. 특히 기술·성장주와 달러, 채권 가격에 바로 영향을 줘요.' },
  { key: 'macro', label: '물가·경기', weight: 28, re: /CPI|PCE|소비자물가|생산자물가|인플레|고용보고서|비농업|실업률|실업수당|GDP|경기\s?침체|소매판매|ISM|PMI/, why: '물가와 고용은 연준의 다음 금리 결정을 좌우해요. 예상치와 얼마나 다른지가 핵심이에요.' },
  { key: 'move', label: '시장 급변', weight: 26, re: /급락|폭락|급등|폭등|서킷브레이커|거래\s?정지|사상\s?최고|최고치|신고가|패닉|투매|약세장/, why: '가격이 이미 크게 움직였다는 뜻이에요. 일시적인 반응인지, 실적·금리 같은 근본 원인이 있는지 확인해 보세요.' },
  { key: 'earnings', label: '실적·전망', weight: 24, re: /실적|어닝|매출|영업이익|순이익|주당순이익|EPS|가이던스|전망치|컨센서스/, why: '실적 자체보다 시장 예상과의 차이, 그리고 회사가 내놓은 다음 분기 전망이 주가에 더 크게 작용하는 경우가 많아요.' },
  { key: 'policy', label: '관세·규제', weight: 24, re: /관세|수출\s?(통제|규제|제한)|반독점|규제|제재|과징금|행정명령|FTC|SEC|무역\s?(협상|전쟁|합의)|셧다운/, why: '정책은 특정 업종의 비용이나 매출을 한꺼번에 바꿀 수 있어요. 확정된 내용인지 검토 단계인지 구분해서 보세요.' },
  { key: 'geo', label: '지정학·유가', weight: 22, re: /전쟁|공습|휴전|미사일|중동|이란|이스라엘|호르무즈|우크라이나|대만해협|OPEC|국제\s?유가|유가\s?(급등|급락|상승|하락)|WTI|브렌트/, why: '유가와 위험회피 심리를 통해 시장 전체에 번질 수 있어요. 에너지·방산·항공 업종이 먼저 반응하는 편이에요.' },
  { key: 'deal', label: '인수·상장', weight: 18, re: /인수|합병|M&A|상장|IPO|분사|자사주|액면분할|유상증자|지분\s?(매각|인수|투자)/, why: '인수·자사주·증자는 주식 수와 회사 가치를 직접 바꿔요. 조건과 완료 시점을 확인하세요.' },
  { key: 'tech', label: 'AI·반도체', weight: 14, re: /반도체|HBM|GPU|AI\s?칩|데이터센터|인공지능|\bAI\b|파운드리/, why: '최근 미국 증시에서 비중이 큰 분야라 관련 종목과 나스닥 지수에 함께 영향을 줘요.' }
];

// 미국·해외 시장과 관련된 기사인지(국내 기사 걸러내기)
const OVERSEAS_RE = /뉴욕\s?증시|뉴욕증시|월가|나스닥|S&P|다우|미국|미\s(연준|증시|국채|정부|재무|상무|고용|물가)|美|연준|FOMC|파월|트럼프|백악관|달러|국제\s?유가|WTI|브렌트|OPEC|서학개미|빅테크|매그니피센트|필라델피아|유럽증시|중국|中|일본은행|ECB/;
const BREAKING_RE = /[\[(<【]\s?(속보|긴급|1보|2보|3보|상보|종합속보)\s?[\])>】]|^속보/;
const NOISE_RE = /추천주|급등주|무료\s?(체험|증정|방송)|리딩방|수익률\s?인증|이벤트|경품|웨비나|세미나\s?개최|부고|인사\]|\[포토|포토뉴스|\[표\]|오늘의\s?운세|사설|칼럼|기고|인터뷰|북리뷰|신간|비자\s?(발급|면제|신청|심사)|입국\s?심사|이민\s?단속/;
// 회사 이름과 다른 뜻으로도 자주 쓰여 이름만으로 판단하면 틀리기 쉬운 것(비자 발급, 우버 기사, 델타 등)
const AMBIGUOUS = { V: /비자(카드|\s?(실적|주가|\(V\)))/, DELL: /델\s?(테크|주가|실적)|델테크/, ARM: /\bARM\b|암홀딩스|Arm홀딩스/, META: /메타(?!버스|데이터|인지|분석|포)/, APP: /앱러빈/ };
const EXTRA_COMPANIES = [{ symbol: 'SPCX', name: '스페이스X' }, { symbol: 'ANT', name: '앤트로픽' }, { symbol: 'GOOGL', name: '구글' }, { symbol: 'MSFT', name: 'MS' }];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMPANIES = [...EARNINGS_TICKERS, ...EXTRA_COMPANIES].map((c) => ({
  ...c,
  re: AMBIGUOUS[c.symbol] || (/^[A-Za-z0-9]+$/.test(c.name) ? new RegExp(`(?<![A-Za-z0-9])${escapeRe(c.name)}(?![A-Za-z0-9])`) : new RegExp(escapeRe(c.name)))
}));

export function cleanText(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// 제목 비교용 두 글자 조각(띄어쓰기·말머리 차이를 무시)
const bigrams = (title) => {
  const t = title.replace(/[\[(【<][^\])】>]{1,12}[\])】>]/g, '').replace(/[^0-9A-Za-z가-힣]/g, '').toLowerCase();
  const set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
};
const similarity = (a, b) => {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const x of a) if (b.has(x)) hit++;
  return hit / Math.min(a.size, b.size);
};

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^(www|news|m|n|view|biz)\./, ''); } catch { return ''; } };

// raw: [{ title, link, originallink, description, pubDate }] → 점수순 목록
export function rankNews(raw, now = Date.now(), { maxAgeHours = 24, limit = 30 } = {}) {
  const seen = new Set();
  const list = [];
  for (const r of raw) {
    const title = cleanText(r?.title);
    const url = /^https?:\/\//.test(r?.link || '') ? r.link : r?.originallink;
    const time = Date.parse(r?.pubDate || '');
    if (!title || !/^https?:\/\//.test(url || '') || !Number.isFinite(time) || seen.has(url)) continue;
    seen.add(url);
    const ageH = Math.max(0, (now - time) / 3600000);
    if (ageH > maxAgeHours) continue;
    const summary = cleanText(r.description);
    const text = `${title} ${summary}`;
    if (NOISE_RE.test(title) || !OVERSEAS_RE.test(text)) continue;
    // 주제는 제목 기준. 제목에 없고 본문 앞부분에만 있으면 절반만 인정
    const inTitle = TOPICS.filter((t) => t.re.test(title));
    const topics = inTitle.length ? inTitle : TOPICS.filter((t) => t.re.test(summary)).slice(0, 1);
    const breaking = BREAKING_RE.test(title);
    if (!topics.length && !breaking) continue;
    const companies = [];
    for (const c of COMPANIES) if (c.re.test(title) && !companies.some((x) => x.symbol === c.symbol)) companies.push({ symbol: c.symbol, name: c.name });
    const sorted = [...topics].sort((a, b) => b.weight - a.weight);
    let base = sorted.length ? sorted[0].weight * (inTitle.length ? 1 : 0.5) + Math.min(12, (sorted.length - 1) * 6) : 0;
    if (breaking) base += 35;
    if (companies.length) base += 8;
    list.push({ title, summary, url, time, ageH, breaking, base, topics: sorted.map((t) => t.key), companies: companies.slice(0, 4), source: hostOf(r.originallink || url), grams: bigrams(title) });
  }

  // 같은 사건을 다룬 기사 묶기: 먼저 점수 높은 기사를 대표로 두고, 비슷한 제목은 그 아래로
  list.sort((a, b) => b.base - b.ageH - (a.base - a.ageH));
  const groups = [];
  for (const a of list) {
    const g = groups.find((x) => similarity(x.lead.grams, a.grams) >= 0.5);
    if (g) { g.sources.add(a.source); g.breaking = g.breaking || a.breaking; g.latest = Math.max(g.latest, a.time); }
    else groups.push({ lead: a, sources: new Set([a.source]), breaking: a.breaking, latest: a.time });
  }

  return groups
    .map((g) => {
      const extra = Math.min(24, (g.sources.size - 1) * 6);
      const score = Math.round(g.lead.base + (g.breaking && !g.lead.breaking ? 20 : 0) + extra - Math.min(24, g.lead.ageH * 1.5));
      return {
        title: g.lead.title, summary: g.lead.summary, url: g.lead.url, source: g.lead.source,
        time: new Date(g.lead.time).toISOString(), breaking: g.breaking, topics: g.lead.topics,
        companies: g.lead.companies, outlets: g.sources.size, score, level: score >= 45 ? 'high' : score >= 25 ? 'mid' : 'low'
      };
    })
    .sort((a, b) => b.score - a.score || (a.time < b.time ? 1 : -1))
    .slice(0, limit);
}
