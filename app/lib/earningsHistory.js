// 지난 실적 발표일 기억하기.
// /api/calendar 는 종목마다 야후의 "다음 실적 발표일" 하나만 준다. 그래서 발표가 끝나고 서버 캐시가 갱신되면
// 그 종목의 날짜가 다음 분기로 바뀌면서 지난 발표일이 달력에서 사라진다.
// → 달력 화면이 받은 실적일을 이 기기(localStorage)에 쌓아 두고, 지난 일정은 발표일로부터 KEEP_DAYS 동안 보여준다.
//   로그인 상태면 cloudSync(SYNC_KEYS)로 Firestore 에도 저장돼서 다른 기기에서도 보인다.
// 한계: 한 번도 받아 본 적 없는 발표일은 기억할 수 없다(발표일이 정해진 뒤 달력/메인을 한 번은 열어야 남는다).
import { saveData } from './cloudSync';

export const EARNINGS_HISTORY_KEY = 'kijay_earnings_history';
export const EARNINGS_KEEP_DAYS = 40; // 지난 실적 일정을 남겨 두는 기간(발표일 기준)

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const addDays = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const clean = (e) => ({
  symbol: String(e.symbol).toUpperCase(),
  date: e.date,
  session: e.session || null,
  estimated: Boolean(e.estimated),
  name: e.name || null
});

export function readEarningsHistory() {
  try {
    const v = JSON.parse(localStorage.getItem(EARNINGS_HISTORY_KEY) || '[]');
    return Array.isArray(v) ? v.filter((e) => e && e.symbol && DATE_RE.test(e.date)) : [];
  } catch {
    return [];
  }
}

// 저장된 기록(prev)에 새로 받은 실적일(fresh)을 합친다. today = 'YYYY-MM-DD'.
//  - 같은 종목·같은 날짜 → 새 정보로 덮어씀(추정 → 확정, 장전/장후 표시 등)
//  - 같은 종목의 "아직 오지 않은" 다른 날짜 → 일정이 바뀐 것이므로 지움(오늘·지난 날짜는 실제 발표로 보고 남김)
//  - 발표일이 KEEP_DAYS 보다 오래된 기록은 지움
export function mergeEarningsHistory(prev, fresh, today) {
  const byKey = new Map();
  for (const e of prev || []) {
    if (e && e.symbol && DATE_RE.test(e.date)) byKey.set(`${String(e.symbol).toUpperCase()}|${e.date}`, clean(e));
  }
  for (const f of fresh || []) {
    if (!f || !f.symbol || !DATE_RE.test(f.date)) continue;
    const sym = String(f.symbol).toUpperCase();
    for (const [k, e] of byKey) {
      if (e.symbol === sym && e.date > today && e.date !== f.date) byKey.delete(k);
    }
    byKey.set(`${sym}|${f.date}`, clean(f));
  }
  const cutoff = addDays(today, -EARNINGS_KEEP_DAYS);
  return [...byKey.values()]
    .filter((e) => e.date >= cutoff)
    .sort((a, b) => (a.date === b.date ? a.symbol.localeCompare(b.symbol) : a.date < b.date ? -1 : 1));
}

// 받은 실적일을 기록에 합쳐 저장하고, 달력에 쓸 전체 목록(지난 일정 포함)을 돌려준다.
export function rememberEarnings(fresh, today) {
  const merged = mergeEarningsHistory(readEarningsHistory(), fresh, today);
  saveData(EARNINGS_HISTORY_KEY, merged); // 내용이 같으면 saveData 가 아무것도 하지 않음
  return merged;
}
