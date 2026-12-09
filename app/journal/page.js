"use client";
import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import CloudSyncInit from '../components/CloudSyncInit';
import { saveData } from '../lib/cloudSync';
import { useChartOverlay, ChartButton } from '../components/ChartOverlay';

const STORAGE_KEY = 'kijay_trade_journal';
const SCREENER_KEY = 'kijay_screener_results';

// ===== AI에게 최근 2년 뉴스 흐름 물어보기 프롬프트 =====
function buildNewsPrompt(company) {
  const name = company && company.trim() ? company.trim() : '[            ]';
  return [
    `${name}의 최근 2년간 주요 뉴스 흐름을 분석해 줘.`,
    '① 먼저 기업의 사업 구조와 실적에 영향을 미치는 핵심 요인을 파악해 줘.',
    '② 이를 바탕으로 최근 2년간 매월 가장 의미 있는 기사 1개씩 선정해 줘. 날짜, 제목, 핵심 내용, 원문 링크를 포함해 줘.',
    '③ 시간순으로 정리하고, 기업에 대한 시장의 평가가 어떻게 변화했는지 설명해 줘.',
    '④ 마지막으로 현재 시장이 우려하는 요인과 그 우려가 합리적인지 판단할 근거를 정리해 줘.',
    '⑤ 무료로 원문을 확인할 수 있는 기사와 기업의 공식 발표를 우선할 것. 유료 기사만 확인된다면 별도로 표시해 주고, 실제 확인 가능한 자료를 바탕으로 긍정·부정 뉴스를 균형 있게 선정할 것.',
  ].join('\n');
}

// 한글/영문/숫자 끝 글자에 맞춰 '을' 또는 '를' 선택 (영문 티커는 알파벳 읽는 소리 기준)
function josaEulReul(name) {
  const t = (name || '').trim();
  if (!t) return '을(를)';
  const ch = t.charAt(t.length - 1);
  const code = ch.charCodeAt(0);
  let hasBatchim;
  if (code >= 0xac00 && code <= 0xd7a3) hasBatchim = (code - 0xac00) % 28 !== 0;
  else if (/[LMNRlmnr]/.test(ch)) hasBatchim = true;            // 엘, 엠, 엔, 알
  else if (/[1678]/.test(ch) || ch === '3' || ch === '0') hasBatchim = true; // 일, 육, 칠, 팔, 삼, 영
  else hasBatchim = false;
  return hasBatchim ? '을' : '를';
}

// AI 사업구조 파악하기 프롬프트 (본문 줄들: 첫 줄은 기업명 + 조사 뒤의 문장)
const BUSINESS_PROMPT_REST = [
  '① 주력 제품: 무엇을 판매하는 기업인가?',
  '② 매출 구조: 어떤 제품에서 매출이 발생하는가?',
  '③ 성장 동력: 앞으로 매출이 증가할 수 있는 이유는?',
  '④ 핵심 리스크: 기업의 성장을 방해할 수 있는 요인은?',
];
function buildBusinessPrompt(company) {
  const name = company && company.trim() ? company.trim() : '[            ]';
  return [`${name}${josaEulReul(company)} 3분 안에 이해할 수 있도록 사업 구조를 중심으로 쉽고 간결하게 요약해 줘.`, ...BUSINESS_PROMPT_REST].join('\n');
}

// 복사 아이콘 버튼 (프롬프트 박스 우측 상단용, 주황색)
function CopyIconButton({ onClick, copied, label }) {
  return (
    <button type="button" onClick={onClick} title={copied ? '복사됐어요!' : label} aria-label={label} className="absolute top-2.5 right-2.5 w-9 h-9 rounded-lg flex items-center justify-center text-orange-500 hover:bg-orange-500/10 active:bg-orange-500/20 transition">
      {copied ? (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></svg>
      )}
    </button>
  );
}

// ===== 스크리너 필터 기준 (stockanalysis.com Stock Screener) =====
const SCREENER_PRESETS = {
  blue: {
    label: '🏛️ 대형우량주',
    title: '대형우량주란?',
    desc: '충분한 기업 규모를 확보하고, 높은 자본 효율성을 장기간 유지하면서 매출과 이익을 꾸준히 성장시켜 온 기업',
    filters: [
      { group: '거래소', name: 'Exchange', value: 'NASDAQ + NYSE', note: 'NASDAQ과 NYSE 두 곳을 모두 체크해요' },
      { group: '시가총액', name: 'Market Cap Group', value: 'Large Cap + Mega Cap', note: 'Large Cap과 Mega Cap 두 개를 모두 체크해요' },
      { group: '수익성', name: 'Return on Equity', value: '> 15%' },
      { group: '수익성', name: 'Return on Equity (5Y)', value: '> 15%' },
      { group: '자본 효율성', name: 'Return on Invested Capital', value: '> 15%' },
      { group: '자본 효율성', name: 'Return on Capital (5Y)', value: '> 15%' },
      { group: '매출 성장', name: 'Revenue Growth 3Y', value: '> 0%' },
      { group: '매출 성장', name: 'Revenue Growth 5Y', value: '> 0%' },
      { group: '이익 성장', name: 'EPS Growth 3Y', value: '> 0%' },
      { group: '이익 성장', name: 'EPS Growth 5Y', value: '> 0%' },
    ],
  },
  growth: {
    label: '🚀 고성장주',
    title: '고성장주란?',
    desc: '연 20~25% 수준의 높은 성장률을 보이는 작고 공격적인 신생 기업',
    extra: '사업 모델이 단순하고 명확하며, 어떻게 돈을 버는지 이해할 수 있어야 함',
    filters: [
      { group: '거래소', name: 'Exchange', value: 'NASDAQ + NYSE', note: 'NASDAQ과 NYSE 두 곳을 모두 체크해요' },
      { group: '시가총액', name: 'Market Cap Group', value: 'Small Cap + Mid Cap', note: 'Small Cap과 Mid Cap 두 개를 모두 체크해요' },
      { group: '매출 성장', name: 'Revenue Growth 5Y', value: '> 10%', note: '매출은 장기 성장성을 보려고 5년' },
      { group: '이익 성장', name: 'EPS Growth 3Y', value: '> 20%', note: 'EPS는 최근 이익 성장세를 보려고 3년' },
      { group: '수익성', name: 'Return on Equity', value: '> 15%' },
      { group: '자본 효율성', name: 'Return on Invested Capital', value: '> 15%' },
    ],
  },
};

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function emptyForm() {
  return { stockName: '', symbol: '', buyDate: todayStr(), buyPrice: '', quantity: '', idea: '' };
}

// 옛 스키마(종목명/티커 통합 입력)로 저장된 기록을 새 스키마로 변환.
// "엔비디아(NVDA)" 같은 문자열에서 괄호 안 티커를 최대한 추출하고, 실패하면 symbol은 비워둔다(그 항목만 현재가가 '-'로 표시됨).
function migrateEntry(entry) {
  if (entry.symbol !== undefined) return entry; // 이미 새 스키마
  const legacy = entry.ticker || '';
  const match = legacy.match(/\(([A-Za-z0-9.\-^]+)\)\s*$/);
  const extractedSymbol = match ? match[1].toUpperCase() : '';
  const stockName = match ? legacy.slice(0, match.index).trim() : legacy;
  return { ...entry, stockName, symbol: extractedSymbol };
}

// 클립보드 복사 (HTTPS/localhost가 아니면 navigator.clipboard가 막히므로 execCommand로 폴백)
// AI 프롬프트 복사 버튼(handleCopyPrompt)에서 사용
function copyTextToClipboard(text, onSuccess, onFail) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(onSuccess).catch(onFail);
    return;
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    ok ? onSuccess() : onFail();
  } catch (e) {
    onFail();
  }
}

// 매매일지를 다른 기기로 옮기기 위한 인코딩/디코딩 (서버 저장 없이 텍스트 코드로 주고받음)
function encodeEntriesToCode(entries) {
  const json = JSON.stringify(entries);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function decodeCodeToEntries(code) {
  const binary = atob(code.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('코드 형식이 올바르지 않습니다.');
  return parsed;
}

const CHECKLIST_DATA = [
  { id: 'q1', title: "1. 매출 안정성 및 성장률 점검 (Revenue growth)", desc: "Financials - Revenue growth 확인 (💡대형우량주: 우상향 안정성 / 💡고성장주: 연 20~25% 이상 / 💡경기순환주: 사이클상 저점 확인)" },
  { id: 'q2', title: "2. PER 수준 (Price to Earnings Ratio)", desc: "Financials - Ratios 현재 PER이 과거 PER 대비 저렴한가요?" },
  { id: 'q3', title: "3. Forward PE 확인", desc: "Forward PE 가 현재 PER 보다 낮은지 확인하셨나요? (낮을수록 성장하는 기업)" },
  { id: 'q4', title: "4. PEG 및 배당수익률 확인 (PEG & Dividend)", desc: "💡성장주: PEG가 1.0 이하인가요? / 💡배당주: 현재 배당수익률이 역사적으로 매력적인가요?" },
  { id: 'q5', title: "5. ROE (자기자본이익률) 지속성 점검", desc: "최근 10년 ROE 평균 15% 이상 유지 & ROE 편차가 크지 않음, 경영진이 주주 자본을 효과적으로 불려왔는지 확인하셨나요?" },
  { id: 'q6', title: "6. ROIC (투하자본이익률) 적정성 점검", desc: "ROIC 15% 이상 경제적해자를 지닌 우량기업, 10% 이상 경쟁력 있는 기업 → 경제적해자 여부 확인 (네트워크, 비용우위, 무형자산, 전환비용)" },
  { id: 'q7', title: "7. 애널리스트 의견 비율 (Recommendation Trends)", desc: "Forecasts 다수의 애널리스트 'Buy(매수)' 의견이 지배적인지 확인하셨나요?" },
  { id: 'q8', title: "8. 예상 매출 성장률 (Forecast Revenue Growth)", desc: "Revenue Growth Low 의견 확인하셨나요?" },
  { id: 'q9', title: "9. 예상 주당순이익 성장률 (Forecast EPS)", desc: "EPS Growth Low 의견 확인하셨나요?" }
];

export default function JournalPage() {
  const [activeTab, setActiveTab] = useState('journal');
  // 종목 이름을 누르면 지금 탭을 그대로 둔 채 상세 차트를 화면 전체에 띄운다
  const { openChart, chartOverlay } = useChartOverlay();

  // ===== 매매일지 상태 =====
  const [entries, setEntries] = useState([]);
  const [form, setForm] = useState(emptyForm());
  const [editingId, setEditingId] = useState(null);
  const formRef = useRef(null); // 기록 추가/수정 폼 (수정 버튼을 누르면 여기로 스크롤)
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);
  const [priceMap, setPriceMap] = useState({}); // { 'NVDA': { price, currency } }
  const [priceLoading, setPriceLoading] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [showExportBox, setShowExportBox] = useState(false);
  const [exportCode, setExportCode] = useState('');
  const [exportCopyStatus, setExportCopyStatus] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [importStatus, setImportStatus] = useState('');

  // ===== 종목 진단(체크리스트 + 그레이엄 계산기) 상태 =====
  const [checks, setChecks] = useState({ q1: false, q2: false, q3: false, q4: false, q5: false, q6: false, q7: false, q8: false, q9: false, q10: false });
  const [showDividendGuide, setShowDividendGuide] = useState(false);
  const [grahamGrowth, setGrahamGrowth] = useState('');
  const [grahamCurrentPer, setGrahamCurrentPer] = useState('');
  const [grahamCurrentPrice, setGrahamCurrentPrice] = useState('');

  // ===== 주간데이터 탭: 주요 지수/섹터/S&P500 상위 기업 (매주 토요일 서버에서 갱신) =====
  const [weeklyData, setWeeklyData] = useState(null);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklyError, setWeeklyError] = useState(null);
  const [weeklyRefreshing, setWeeklyRefreshing] = useState(false);
  const [weeklyRefreshMsg, setWeeklyRefreshMsg] = useState('');

  // ===== AI 뉴스 흐름 프롬프트 카드 상태 =====
  const [promptCompany, setPromptCompany] = useState('');
  const [copiedKey, setCopiedKey] = useState(null); // 'news' | 'biz' | null

  // ===== 스크리너 탭 상태 =====
  const [screenerType, setScreenerType] = useState('blue');
  const [screenerInput, setScreenerInput] = useState('');
  const [screenerResults, setScreenerResults] = useState({ blue: [], growth: [] });

  // 이 기기(localStorage)에 저장된 값을 화면 상태로 불러오기 (옛 스키마는 자동 변환).
  // 구글 로그인 동기화가 끝나면 다시 호출된다.
  const loadLocalState = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setEntries(JSON.parse(saved).map(migrateEntry));
    } catch (e) {}
    try {
      const savedScreener = localStorage.getItem(SCREENER_KEY);
      if (savedScreener) {
        const parsed = JSON.parse(savedScreener);
        setScreenerResults({ blue: Array.isArray(parsed.blue) ? parsed.blue : [], growth: Array.isArray(parsed.growth) ? parsed.growth : [] });
      }
    } catch (e) {}
  };

  useEffect(() => {
    loadLocalState();
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    window.addEventListener('cloud-sync-complete', loadLocalState);
    return () => window.removeEventListener('cloud-sync-complete', loadLocalState);
  }, []);

  // 변경될 때마다 localStorage에 저장 (최초 로드 이전에는 덮어쓰지 않도록 방지)
  useEffect(() => {
    if (!isLoaded) return;
    saveData(STORAGE_KEY, entries);
  }, [entries, isLoaded]);

  // 기록된 티커들의 현재가를 실시간으로 조회 (캐싱 없음 - 항상 최신)
  const uniqueSymbols = useMemo(() => {
    const set = new Set(entries.map(en => (en.symbol || '').trim().toUpperCase()).filter(Boolean));
    return [...set];
  }, [entries]);
  const uniqueSymbolsKey = uniqueSymbols.join(',');

  const fetchPrices = () => {
    if (uniqueSymbols.length === 0) { setPriceMap({}); return; }
    setPriceLoading(true);
    fetch(`/api/journal-quotes?symbols=${encodeURIComponent(uniqueSymbolsKey)}`)
      .then(res => res.json())
      .then(data => {
        setPriceMap((data && data.quotes) || {});
        setPriceLoading(false);
      })
      .catch(err => {
        console.error(err);
        setPriceLoading(false);
      });
  };

  useEffect(() => {
    if (!isLoaded) return;
    fetchPrices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, uniqueSymbolsKey]);

  // 주간데이터 탭을 처음 열 때만 조회 (서버에서 매주 토요일마다 갱신됨)
  useEffect(() => {
    if (activeTab !== 'weekly' || weeklyData !== null || weeklyLoading) return;
    setWeeklyLoading(true);
    setWeeklyError(null);
    fetch('/api/weekly-data')
      .then(res => res.json())
      .then(data => {
        if (data && data.error) {
          setWeeklyError(data.error);
        } else {
          setWeeklyData(data);
        }
        setWeeklyLoading(false);
      })
      .catch(err => {
        setWeeklyError(err?.message || '네트워크 오류가 발생했습니다.');
        setWeeklyLoading(false);
      });
  }, [activeTab, weeklyData, weeklyLoading]);

  // 원하는 시점에 최신 가격으로 다시 계산해서 받아오기 (매주 토요일 자동 갱신과는 별개)
  const handleWeeklyRefresh = () => {
    if (weeklyRefreshing) return;
    setWeeklyRefreshing(true);
    setWeeklyRefreshMsg('');
    fetch('/api/weekly-data?refresh=1')
      .then(res => res.json())
      .then(data => {
        if (data && data.error) {
          setWeeklyRefreshMsg(data.error);
        } else {
          setWeeklyData(data);
          setWeeklyError(null);
          if (data.throttled) setWeeklyRefreshMsg('방금 갱신했어요. 1분 뒤에 다시 눌러 주세요.');
        }
      })
      .catch(err => setWeeklyRefreshMsg(err?.message || '네트워크 오류가 발생했습니다.'))
      .finally(() => setWeeklyRefreshing(false));
  };

  // ===== 다른 기기로 옮기기 (내보내기 코드 / 가져오기) =====
  const handleExport = () => {
    if (entries.length === 0) {
      alert('내보낼 기록이 없어요.');
      return;
    }
    setExportCode(encodeEntriesToCode(entries));
    setExportCopyStatus('');
    setShowExportBox(true);
    setShowImportBox(false);
  };

  const handleCopyExportCode = () => {
    if (!exportCode) return;
    const done = (ok) => {
      setExportCopyStatus(ok ? '✅ 복사 완료! 다른 기기의 "가져오기"에 붙여넣으세요.' : '❌ 복사에 실패했어요. 위 코드 상자를 눌러 직접 선택 후 복사해주세요.');
      setTimeout(() => setExportCopyStatus(''), 4000);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(exportCode).then(() => done(true)).catch(() => done(false));
    } else {
      done(false);
    }
  };

  const handleToggleImportBox = () => {
    setShowImportBox(prev => !prev);
    setShowExportBox(false);
    setImportStatus('');
  };

  const handleImport = () => {
    if (!importCode.trim()) {
      setImportStatus('❌ 코드를 붙여넣어 주세요.');
      return;
    }
    try {
      const imported = decodeCodeToEntries(importCode).map(migrateEntry);
      const existingIds = new Set(entries.map(en => en.id));
      const newOnes = imported
        .filter(en => !en.id || !existingIds.has(en.id))
        .map(en => en.id ? en : { ...en, id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}` });

      if (newOnes.length === 0) {
        setImportStatus('ℹ️ 새로 추가할 기록이 없어요 (이미 모두 있는 기록이에요).');
        return;
      }
      setEntries(prev => [...newOnes, ...prev]);
      const skipped = imported.length - newOnes.length;
      setImportStatus(`✅ ${newOnes.length}건을 새로 추가했어요!${skipped > 0 ? ` (중복 ${skipped}건은 건너뜀)` : ''}`);
      setImportCode('');
    } catch (e) {
      console.error(e);
      setImportStatus('❌ 코드를 읽을 수 없어요. 정확히 전체를 복사했는지 확인해주세요.');
    }
  };

  // 메인 화면에서 /journal?tab=weekly 로 들어오면 해당 탭을 바로 열어줌
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (['journal', 'checklist', 'weekly', 'screener'].includes(tab)) {
      Promise.resolve().then(() => setActiveTab(tab));
    }
  }, []);

  const handleChange = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  const resetForm = () => {
    setForm(emptyForm());
    setEditingId(null);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.symbol.trim() || !form.buyDate || !form.buyPrice) {
      alert('티커, 매수일자, 매수가는 필수로 입력해 주세요. (종목명은 선택 입력이에요)');
      return;
    }

    const normalizedForm = { ...form, symbol: form.symbol.trim().toUpperCase(), stockName: form.stockName.trim() };

    if (editingId) {
      setEntries(prev => prev.map(en => en.id === editingId ? { ...en, ...normalizedForm } : en));
    } else {
      const newEntry = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        ...normalizedForm,
      };
      setEntries(prev => [newEntry, ...prev]);
    }
    resetForm();
  };

  const handleEdit = (entry) => {
    setEditingId(entry.id);
    setForm({
      stockName: entry.stockName || '',
      symbol: entry.symbol || '',
      buyDate: entry.buyDate,
      buyPrice: entry.buyPrice,
      quantity: entry.quantity,
      idea: entry.idea,
    });
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDelete = (id) => {
    if (!window.confirm('이 기록을 삭제하시겠어요?')) return;
    setEntries(prev => prev.filter(en => en.id !== id));
    if (editingId === id) resetForm();
  };

  const sortedEntries = useMemo(() => {
    const q = searchQuery.toLowerCase();
    const filtered = entries.filter(en =>
      (en.stockName || '').toLowerCase().includes(q) ||
      (en.symbol || '').toLowerCase().includes(q) ||
      (en.idea || '').toLowerCase().includes(q)
    );
    return [...filtered].sort((a, b) => {
      if (a.buyDate !== b.buyDate) return b.buyDate.localeCompare(a.buyDate);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }, [entries, searchQuery]);

  // 구글 스프레드시트에 표로 붙여넣을 수 있도록 탭(TSV) 형식으로 클립보드에 복사
  const handleCopyForSheets = () => {
    if (sortedEntries.length === 0) {
      setCopyStatus('복사할 기록이 없어요.');
      setTimeout(() => setCopyStatus(''), 2000);
      return;
    }

    const header = ['날짜', '종목명', '티커', '매수가', '수량', '현재가', '등락률(%)', '투자 아이디어'];
    const rows = sortedEntries.map((entry) => {
      const price = parseFloat(entry.buyPrice) || 0;
      const hasQty = entry.quantity !== '' && entry.quantity !== undefined && entry.quantity !== null;
      const qty = hasQty ? parseFloat(entry.quantity) || 0 : '';
      const symbolKey = (entry.symbol || '').trim().toUpperCase();
      const currentPrice = priceMap[symbolKey]?.price ?? '';
      const changePct = currentPrice !== '' && price > 0 ? (((currentPrice - price) / price) * 100).toFixed(1) : '';
      // 탭/줄바꿈이 셀 구조를 깨뜨리지 않도록 아이디어 텍스트는 한 줄로 정리
      const idea = (entry.idea || '').replace(/\r?\n/g, ' ').replace(/\t/g, ' ').trim();

      return [entry.buyDate, entry.stockName || '', entry.symbol || '', price, qty, currentPrice, changePct, idea].join('\t');
    });
    const tsv = [header.join('\t'), ...rows].join('\n');

    const showResult = (ok) => {
      setCopyStatus(ok ? `✅ ${sortedEntries.length}건 복사 완료! 구글 스프레드시트에서 Ctrl+V(붙여넣기) 하세요.` : '❌ 복사에 실패했어요. 브라우저 클립보드 권한을 확인해주세요.');
      setTimeout(() => setCopyStatus(''), 3500);
    };

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(tsv).then(() => showResult(true)).catch(() => showResult(false));
    } else {
      // 클립보드 API를 쓸 수 없는 환경을 위한 폴백
      try {
        const textarea = document.createElement('textarea');
        textarea.value = tsv;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        showResult(ok);
      } catch (e) {
        showResult(false);
      }
    }
  };

  const totalInvested = useMemo(() => {
    return entries.reduce((sum, en) => {
      const price = parseFloat(en.buyPrice) || 0;
      const qty = parseFloat(en.quantity) || 0;
      return sum + price * qty;
    }, 0);
  }, [entries]);

  // 🏛️ 그레이엄 밸류에이션 실시간 계산 및 10번 자동 체크 로직
  const growthVal = parseFloat(grahamGrowth) || 0;
  const currentPerVal = parseFloat(grahamCurrentPer) || 0;
  const currentPriceVal = parseFloat(grahamCurrentPrice) || 0;

  // 공식 1: 적정 PER = 8.5 + (2 * 기대성장률)
  const fairPE = 8.5 + (2 * growthVal);
  // 공식 2: 적정 주가 = (적정 PER / 현재 PER) * 현재 주가
  const fairPrice = currentPerVal > 0 ? (fairPE / currentPerVal) * currentPriceVal : 0;

  // 괴리율(상승 여력)
  const upsidePercent = currentPriceVal > 0 && fairPrice > 0 ? ((fairPrice - currentPriceVal) / currentPriceVal) * 100 : 0;

  // 저평가 판단 (적정 주가가 현재 주가 이상일 때)
  const isUndervalued = currentPerVal > 0 && growthVal > 0 && currentPriceVal > 0 && fairPrice >= currentPriceVal;

  useEffect(() => {
    if (currentPerVal > 0 && growthVal > 0 && currentPriceVal > 0) {
      setChecks(prev => ({ ...prev, q10: isUndervalued }));
    } else {
      setChecks(prev => ({ ...prev, q10: false }));
    }
  }, [fairPrice, isUndervalued, currentPerVal, growthVal, currentPriceVal]);

  // 스크리너 탭에 기록한 종목들(대형우량주 + 고성장주, 중복 제거) — 뉴스/사업구조 프롬프트 입력칸 위에 칩으로 보여줌
  const screenerTickerChips = [...new Set([...(screenerResults.blue || []), ...(screenerResults.growth || [])])];

  // ===== AI 프롬프트 복사 =====
  const handleCopyPrompt = (kind) => {
    copyTextToClipboard(
      kind === 'biz' ? buildBusinessPrompt(promptCompany) : buildNewsPrompt(promptCompany),
      () => { setCopiedKey(kind); setTimeout(() => setCopiedKey(null), 2000); },
      () => alert('복사에 실패했어요. 프롬프트를 길게 눌러 직접 복사해 주세요.')
    );
  };

  // ===== 스크리너 결과 기록 =====
  const handleAddScreenerTickers = () => {
    const raw = screenerInput.split(/[,\n]/).map(t => t.trim()).filter(Boolean).map(t => (/^[A-Za-z0-9.\-^]+$/.test(t) ? t.toUpperCase() : t)).filter(t => t.length <= 30);
    if (raw.length === 0) return;
    const current = screenerResults[screenerType] || [];
    const merged = [...new Set([...current, ...raw])];
    const next = { ...screenerResults, [screenerType]: merged };
    setScreenerResults(next);
    saveData(SCREENER_KEY, next);
    setScreenerInput('');
  };

  const handleRemoveScreenerTicker = (ticker) => {
    const next = { ...screenerResults, [screenerType]: (screenerResults[screenerType] || []).filter(t => t !== ticker) };
    setScreenerResults(next);
    saveData(SCREENER_KEY, next);
  };

  const checkedCount = Object.values(checks).filter(Boolean).length;
  const score = Math.round((checkedCount / 10) * 100);

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 font-sans pb-24">
      {chartOverlay}
      <header className="max-w-4xl mx-auto mb-8 flex justify-between items-center border-b border-gray-200 pb-6 gap-3">
        <div>
          <p className="text-blue-600 font-bold text-xs md:text-sm tracking-wider">100X STOCKS</p>
          <h1 className="text-xl md:text-3xl font-extrabold text-gray-900 mt-1">📝 100배주</h1>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <Link href="/" className="bg-gray-200 text-gray-700 px-3 py-1.5 md:px-4 md:py-2 rounded-lg font-bold text-xs md:text-sm hover:bg-gray-300 transition">← 메인으로</Link>
          <CloudSyncInit />
        </div>
      </header>

      <main className="max-w-4xl mx-auto flex flex-col gap-6">
        <div className="flex gap-2 bg-gray-200 p-1 rounded-xl w-full overflow-x-auto whitespace-nowrap hide-scrollbar">
          <button onClick={() => setActiveTab('journal')} className={`px-3 py-2 md:px-4 rounded-lg font-bold text-xs md:text-sm transition-all shrink-0 ${activeTab === 'journal' ? 'bg-white text-emerald-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>📝 매매일지</button>
          <button onClick={() => setActiveTab('checklist')} className={`px-3 py-2 md:px-4 rounded-lg font-bold text-xs md:text-sm transition-all shrink-0 ${activeTab === 'checklist' ? 'bg-gradient-to-r from-blue-700 to-indigo-800 text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>✅ 종목 진단</button>
          <button onClick={() => setActiveTab('weekly')} className={`px-3 py-2 md:px-4 rounded-lg font-bold text-xs md:text-sm transition-all shrink-0 ${activeTab === 'weekly' ? 'bg-gradient-to-r from-emerald-700 to-teal-800 text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>📊 주간데이터</button>
          <button onClick={() => setActiveTab('screener')} className={`px-3 py-2 md:px-4 rounded-lg font-bold text-xs md:text-sm transition-all shrink-0 ${activeTab === 'screener' ? 'bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>🔍 스크리너</button>
        </div>

        {activeTab === 'journal' && (
          <>
            {/* AI에게 최근 2년 뉴스 흐름 물어보기 */}
            <div className="bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 flex flex-col gap-4">
              {/* 스크리너 탭에서 기록한 종목: 누르면 아래 입력칸에 채워져요 */}
              {screenerTickerChips.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-[11px] font-bold text-gray-400">🔍 스크리너에서 고른 종목 (누르면 입력돼요)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {screenerTickerChips.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setPromptCompany(t)}
                        className={`px-3 py-1 rounded-full border text-xs font-black transition ${promptCompany.trim().toUpperCase() === t.toUpperCase() ? 'bg-orange-500 border-orange-500 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-orange-400 hover:text-orange-600'}`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <input
                type="text"
                value={promptCompany}
                onChange={(e) => setPromptCompany(e.target.value)}
                placeholder="기업명 또는 티커 (선택, 예: HON)"
                className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition"
              />
              <div>
                <h3 className="font-extrabold text-gray-900 text-base md:text-lg">🤖 AI에게 최근 2년 뉴스 흐름 물어보기</h3>
                <p className="text-xs md:text-sm text-gray-500 mt-1 break-keep">기업명(티커)을 적으면 두 프롬프트에 자동으로 들어가요. 각 박스 오른쪽 위 아이콘을 누르면 복사돼요.</p>
              </div>
              {/* 최근 2년 뉴스 흐름 프롬프트 (어두운 박스, 우측 상단 복사 아이콘) */}
              <div className="relative bg-[#1f2128] text-white rounded-xl p-4 md:p-5 pr-12 md:pr-14 text-xs md:text-sm leading-relaxed font-semibold flex flex-col gap-1.5 break-keep">
                <CopyIconButton onClick={() => handleCopyPrompt('news')} copied={copiedKey === 'news'} label="뉴스 흐름 프롬프트 복사" />
                <p><span className="inline-block min-w-[3.5rem] bg-amber-400 text-black font-black px-1.5 rounded text-center">{promptCompany.trim() || '\u00A0'}</span>의 최근 2년간 주요 뉴스 흐름을 분석해 줘.</p>
                {buildNewsPrompt('x').split('\n').slice(1).map((line, i) => <p key={i}>{line}</p>)}
              </div>

              {/* AI 사업구조 파악하기 프롬프트 (밝은 박스, 우측 상단 복사 아이콘) */}
              <div className="flex flex-col gap-2">
                <h4 className="font-extrabold text-gray-900 text-sm md:text-base">🧩 AI 사업구조 파악하기</h4>
                <div className="relative bg-[#1f2128] text-white rounded-xl p-4 md:p-5 pr-12 md:pr-14 text-xs md:text-sm leading-relaxed font-semibold flex flex-col gap-1.5 break-keep">
                  <CopyIconButton onClick={() => handleCopyPrompt('biz')} copied={copiedKey === 'biz'} label="사업구조 프롬프트 복사" />
                  <p><span className="inline-block min-w-[3.5rem] bg-amber-400 text-black font-black px-1.5 rounded text-center">{promptCompany.trim() || '\u00A0'}</span>{josaEulReul(promptCompany)} 3분 안에 이해할 수 있도록 사업 구조를 중심으로 쉽고 간결하게 요약해 줘.</p>
                  {BUSINESS_PROMPT_REST.map((line, i) => <p key={i}>{line}</p>)}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <a href="https://chatgpt.com/" target="_blank" rel="noreferrer" className="text-center bg-orange-500 hover:bg-orange-600 text-white rounded-xl py-2.5 text-xs md:text-sm font-black shadow-sm transition">ChatGPT 열기</a>
                <a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="text-center bg-orange-500 hover:bg-orange-600 text-white rounded-xl py-2.5 text-xs md:text-sm font-black shadow-sm transition">Claude 열기</a>
                <a href="https://gemini.google.com/app" target="_blank" rel="noreferrer" className="text-center bg-orange-500 hover:bg-orange-600 text-white rounded-xl py-2.5 text-xs md:text-sm font-black shadow-sm transition">Gemini 열기</a>
              </div>
            </div>


            {/* 다른 기기로 옮기기 */}
            <div className="bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 flex flex-col gap-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="font-extrabold text-gray-900 text-sm md:text-base">🔄 다른 기기로 옮기기</h3>
                  <p className="text-xs text-gray-400 mt-0.5">서버에 저장하지 않아요. 코드를 복사해서 다른 기기에 붙여넣으면 그대로 옮겨져요.</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button onClick={handleExport} className="text-xs font-bold text-white bg-black px-4 py-2 rounded-lg hover:bg-gray-800 transition">📤 내보내기</button>
                  <button onClick={handleToggleImportBox} className="text-xs font-bold text-gray-700 bg-gray-100 px-4 py-2 rounded-lg hover:bg-gray-200 transition">📥 가져오기</button>
                </div>
              </div>

              {showExportBox && (
                <div className="flex flex-col gap-2 bg-slate-50 border border-gray-100 rounded-xl p-3">
                  <p className="text-xs font-bold text-gray-500">아래 코드 전체를 복사해서, 다른 기기의 "가져오기"에 붙여넣으세요.</p>
                  <textarea
                    readOnly
                    value={exportCode}
                    onFocus={(e) => e.target.select()}
                    rows={4}
                    className="w-full border border-gray-200 rounded-lg p-2.5 text-[11px] font-mono text-gray-600 bg-white outline-none resize-none"
                  />
                  <div className="flex justify-end">
                    <button onClick={handleCopyExportCode} className="text-xs font-bold text-white bg-emerald-600 px-4 py-1.5 rounded-lg hover:bg-emerald-700 transition">📋 코드 복사</button>
                  </div>
                  {exportCopyStatus && <p className="text-xs font-bold text-emerald-700">{exportCopyStatus}</p>}
                </div>
              )}

              {showImportBox && (
                <div className="flex flex-col gap-2 bg-slate-50 border border-gray-100 rounded-xl p-3">
                  <p className="text-xs font-bold text-gray-500">다른 기기에서 받은 코드를 붙여넣고 "가져오기 적용"을 누르세요. 기존 기록은 지워지지 않고, 새 기록만 추가돼요.</p>
                  <textarea
                    value={importCode}
                    onChange={(e) => setImportCode(e.target.value)}
                    placeholder="여기에 코드를 붙여넣으세요 (Ctrl+V)"
                    rows={4}
                    className="w-full border border-gray-200 rounded-lg p-2.5 text-[11px] font-mono text-gray-600 bg-white outline-none resize-none"
                  />
                  <div className="flex justify-end">
                    <button onClick={handleImport} className="text-xs font-bold text-white bg-blue-600 px-4 py-1.5 rounded-lg hover:bg-blue-700 transition">가져오기 적용</button>
                  </div>
                  {importStatus && <p className="text-xs font-bold text-blue-700">{importStatus}</p>}
                </div>
              )}
            </div>

            {/* 입력 폼 */}
            <form ref={formRef} onSubmit={handleSubmit} className="scroll-mt-4 bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 flex flex-col gap-4">
              <h3 className="font-extrabold text-gray-900 text-sm md:text-base border-b border-gray-50 pb-3">
                {editingId ? '✏️ 기록 수정' : '➕ 새 매매 기록 추가'}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">종목명 (선택)</label>
                  <input
                    type="text"
                    value={form.stockName}
                    onChange={(e) => handleChange('stockName', e.target.value)}
                    placeholder="예: 엔비디아"
                    className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">티커 *</label>
                  <input
                    type="text"
                    value={form.symbol}
                    onChange={(e) => handleChange('symbol', e.target.value)}
                    placeholder="예: NVDA, 005930.KS"
                    className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition uppercase placeholder:normal-case"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">매수일자 *</label>
                  <input
                    type="date"
                    value={form.buyDate}
                    onChange={(e) => handleChange('buyDate', e.target.value)}
                    className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">매수가 *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.buyPrice}
                    onChange={(e) => handleChange('buyPrice', e.target.value)}
                    placeholder="예: 135.50"
                    className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">수량 (선택)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={form.quantity}
                    onChange={(e) => handleChange('quantity', e.target.value)}
                    placeholder="예: 10"
                    className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">매수 아이디어 / 메모</label>
                <textarea
                  value={form.idea}
                  onChange={(e) => handleChange('idea', e.target.value)}
                  placeholder="왜 샀는지, 어떤 기대로 샀는지 적어두세요."
                  rows={3}
                  className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-medium transition resize-none"
                />
              </div>

              <div className="flex gap-2 justify-end">
                {editingId && (
                  <button type="button" onClick={resetForm} className="bg-gray-100 text-gray-600 px-4 py-2 rounded-lg font-bold text-xs md:text-sm hover:bg-gray-200 transition">
                    취소
                  </button>
                )}
                <button type="submit" className="bg-black text-white px-5 py-2 rounded-lg font-bold text-xs md:text-sm hover:bg-gray-800 transition shadow-sm">
                  {editingId ? '수정 완료' : '기록 추가'}
                </button>
              </div>
            </form>

            {/* 요약 카드 */}
            <div className="bg-black text-white p-6 rounded-2xl shadow-md flex flex-col sm:flex-row justify-between gap-4">
              <div>
                <p className="text-gray-400 text-xs font-bold tracking-wider">총 기록 건수</p>
                <p className="text-2xl md:text-3xl font-black text-white tracking-tight mt-1">{entries.length}<span className="text-sm font-normal text-gray-400 ml-1">건</span></p>
              </div>
              <div>
                <p className="text-gray-400 text-xs font-bold tracking-wider">수량 입력된 총 매수 금액</p>
                <p className="text-2xl md:text-3xl font-black text-white tracking-tight mt-1">{totalInvested.toLocaleString('ko-KR')}</p>
              </div>
            </div>

            {/* 검색 + 시세 새로고침 + 표로 복사 */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="🔍 종목명, 티커 또는 메모 검색..."
                  className="w-full sm:flex-1 border border-gray-300 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition bg-white shadow-sm"
                />
                <div className="grid grid-cols-2 sm:flex gap-2">
                  <button
                    onClick={fetchPrices}
                    disabled={priceLoading}
                    className="w-full sm:w-auto text-xs font-bold text-gray-600 bg-white border border-gray-300 px-4 py-2.5 sm:py-0 rounded-xl hover:bg-gray-50 transition shadow-sm disabled:opacity-50"
                  >
                    {priceLoading ? '⏳' : '↻'} 시세 새로고침
                  </button>
                  <button
                    onClick={handleCopyForSheets}
                    className="w-full sm:w-auto text-xs font-bold text-white bg-emerald-600 px-4 py-2.5 sm:py-0 rounded-xl hover:bg-emerald-700 transition shadow-sm"
                  >
                    📋 표로 복사
                  </button>
                </div>
              </div>
              {copyStatus && (
                <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">{copyStatus}</p>
              )}
            </div>

            {/* 목록: 표 스타일 (한 줄에 최대한 담고, 자리 부족하면 아이디어만 다음 줄로) */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              {sortedEntries.length === 0 ? (
                <div className="p-10 text-center text-gray-400 font-bold text-sm">
                  {entries.length === 0 ? '아직 기록이 없어요. 위에서 첫 매매 기록을 추가해 보세요!' : '검색 결과가 없어요.'}
                </div>
              ) : (
                <>
                  {/* 표 헤더: 좁은 화면에서는 생략 */}
                  <div className="hidden sm:flex items-center gap-x-3 px-4 md:px-5 py-2.5 border-b border-gray-100 bg-slate-50 text-[10px] md:text-[11px] font-black text-gray-400 tracking-wider">
                    <span className="shrink-0 w-[76px]">날짜</span>
                    <span className="shrink-0 w-[130px]">종목명 / 티커</span>
                    <span className="shrink-0 w-[90px] text-right">매수가</span>
                    <span className="shrink-0 w-[50px] text-right">수량</span>
                    <span className="shrink-0 w-[90px] text-right">현재가</span>
                    <span className="shrink-0 w-[70px] text-right">등락률</span>
                    <span className="shrink-0 w-[56px]"></span>
                    <span className="flex-1 min-w-[120px]">투자 아이디어</span>
                  </div>

                  <div className="flex flex-col">
                    {sortedEntries.map((entry) => {
                      const price = parseFloat(entry.buyPrice) || 0;
                      const qty = parseFloat(entry.quantity) || 0;
                      const symbolKey = (entry.symbol || '').trim().toUpperCase();
                      const quote = priceMap[symbolKey];
                      const currentPrice = quote?.price ?? null;
                      const changePct = currentPrice != null && price > 0 ? ((currentPrice - price) / price) * 100 : null;
                      const displayName = entry.stockName || entry.symbol || '(종목명 없음)';
                      return (
                        <div key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 md:px-5 py-3 border-b border-gray-50 last:border-0 hover:bg-slate-50/60 transition">
                          <span className="shrink-0 w-[76px] text-xs font-bold text-gray-400">{entry.buyDate}</span>
                          <span className="shrink-0 max-w-[160px] sm:w-[130px] min-w-0 flex flex-col justify-center">
                            <ChartButton symbol={symbolKey} name={displayName} onOpen={openChart} truncate className="font-black text-gray-900 text-sm">{displayName}</ChartButton>
                            {entry.stockName && entry.symbol && (
                              <span className="text-[9px] text-gray-400 font-semibold truncate">{entry.symbol}</span>
                            )}
                          </span>
                          <span className="shrink-0 sm:w-[90px] text-right text-sm font-bold text-gray-900">{price.toLocaleString('ko-KR')}</span>
                          <span className="shrink-0 sm:w-[50px] text-right text-xs font-semibold text-gray-500">{entry.quantity !== '' && entry.quantity !== undefined ? qty.toLocaleString('ko-KR') : '-'}</span>
                          <span className="shrink-0 sm:w-[90px] text-right text-sm font-bold text-gray-900">
                            {currentPrice != null ? currentPrice.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : <span className="text-gray-300 font-normal">-</span>}
                          </span>
                          <span className={`shrink-0 sm:w-[70px] text-right text-xs font-black ${changePct == null ? 'text-gray-300 font-normal' : changePct >= 0 ? 'text-pink-600' : 'text-blue-500'}`}>
                            {changePct != null ? `${changePct > 0 ? '+' : ''}${changePct.toFixed(1)}%` : '-'}
                          </span>
                          <span className="shrink-0 sm:w-[56px] flex gap-1">
                            <button onClick={() => handleEdit(entry)} title="수정" className="text-xs w-6 h-6 flex items-center justify-center rounded-md text-blue-600 bg-blue-50 hover:bg-blue-100 transition">✏️</button>
                            <button onClick={() => handleDelete(entry.id)} title="삭제" className="text-xs w-6 h-6 flex items-center justify-center rounded-md text-red-500 bg-red-50 hover:bg-red-100 transition">🗑️</button>
                          </span>
                          <span className="flex-1 min-w-[140px] basis-full sm:basis-auto text-xs md:text-sm text-gray-600 leading-snug whitespace-pre-wrap break-keep">
                            {entry.idea || <span className="text-gray-300">-</span>}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {activeTab === 'checklist' && (
          <div className="flex flex-col gap-6 animate-fade-in">
            <div className="bg-gradient-to-r from-indigo-900 to-blue-900 text-white p-5 md:p-6 rounded-2xl shadow-sm flex flex-col gap-2">
              <span className="text-[10px] tracking-widest font-black text-blue-300 uppercase">Fundamental Master Analysis</span>
              <h2 className="text-xl md:text-2xl font-black">🚩 10대 매수 체크리스트 & 자동 밸류에이션</h2>
              <p className="text-xs md:text-sm text-blue-100 opacity-80 mt-1">개별 주식 매수 전, 필수 펀더멘털 지표 점검과 내재 가치 평가를 동시에 진행하세요.</p>
            </div>

            <div className="bg-white p-4 md:p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-3">
              {/* 1~9번 일반 체크리스트 항목 */}
              {CHECKLIST_DATA.map((item) => (
                <div key={item.id} className="flex flex-col gap-2">
                <label className={`flex items-start gap-3 md:gap-4 p-3 md:p-4 rounded-xl border cursor-pointer transition ${checks[item.id] ? 'bg-indigo-50 border-indigo-200' : 'bg-gray-50 border-transparent hover:bg-gray-100'}`}>
                  <input type="checkbox" checked={checks[item.id]} onChange={(e) => setChecks({...checks, [item.id]: e.target.checked})} className="mt-1 w-5 h-5 accent-indigo-600 shrink-0 cursor-pointer" />
                  <div className="flex flex-col">
                    <span className={`text-sm md:text-base font-bold transition ${checks[item.id] ? 'text-indigo-900' : 'text-gray-800'}`}>{item.title}</span>
                    <span className="text-[11px] md:text-xs text-gray-500 mt-1 leading-relaxed break-keep">{item.desc}</span>
                  </div>
                </label>
                {item.id === 'q4' && (
                  <div className="px-3 md:px-4">
                    <button type="button" onClick={() => setShowDividendGuide(!showDividendGuide)} className="text-[11px] md:text-xs font-bold text-indigo-600 hover:text-indigo-800 transition">
                      {showDividendGuide ? '배당수익률 확인법 접기 ▴' : '배당수익률 확인법 자세히보기 ▾'}
                    </button>
                    {showDividendGuide && (
                      <img src="/images/dividend-yield-guide.png" alt="배당수익률 확인법: 키움증권 MTS 배당탭, stockanalysis.com Financials → Ratios의 Dividend Yield" className="mt-2 w-full max-w-md rounded-xl border border-gray-200" />
                    )}
                  </div>
                )}
                </div>
              ))}

              {/* 10번 자동 계산 체크리스트 */}
              <div className={`flex flex-col gap-4 p-4 md:p-5 rounded-xl border transition-all duration-300 ${checks.q10 ? 'bg-emerald-50 border-emerald-300 shadow-sm' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-start gap-3 md:gap-4">
                  <input type="checkbox" readOnly checked={checks.q10} className="mt-1 w-5 h-5 accent-emerald-600 shrink-0 opacity-80 cursor-default" />
                  <div className="flex flex-col w-full">
                    <div className="flex flex-col md:flex-row md:justify-between md:items-start mb-1 gap-2">
                      <span className={`text-sm md:text-base font-black ${checks.q10 ? 'text-emerald-900' : 'text-gray-800'}`}>10. 벤저민 그레이엄 적정 주가</span>

                      <div className="flex flex-col text-[10px] md:text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-100 w-full md:w-max leading-relaxed shadow-sm">
                        <span>① 적정 PER = 8.5 + (2 × 기대성장률)</span>
                        <span>② 적정 주가 = (적정 PER ÷ 현재 PER) × 현재 주가</span>
                      </div>
                    </div>

                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center mt-2 gap-3">
                      <span className="text-[11px] md:text-xs text-gray-500 leading-relaxed break-keep flex-1">
                        아래 지표를 입력해 주세요. (키움증권 - 적정주가 크로스체크)
                      </span>

                      <a href="https://finviz.com" target="_blank" rel="noreferrer" className="shrink-0 w-full md:w-auto text-center flex justify-center items-center gap-1.5 text-xs font-bold text-white bg-blue-600 px-4 py-2 rounded-lg hover:bg-blue-700 transition shadow-sm">
                        📊 Finviz.com ↗
                      </a>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-sm focus-within:ring-2 ring-indigo-500 transition">
                        <label className="text-[10px] font-bold text-gray-500 mb-1.5 block">1️⃣ 기대성장률 (%)</label>
                        <input type="number" step="0.1" placeholder="예: 15.5" value={grahamGrowth} onChange={(e) => setGrahamGrowth(e.target.value)} className="w-full font-bold text-sm text-gray-900 outline-none" />
                      </div>
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-sm focus-within:ring-2 ring-indigo-500 transition">
                        <label className="text-[10px] font-bold text-gray-500 mb-1.5 block">2️⃣ 현재 PER</label>
                        <input type="number" step="0.1" placeholder="예: 25.4" value={grahamCurrentPer} onChange={(e) => setGrahamCurrentPer(e.target.value)} className="w-full font-bold text-sm text-gray-900 outline-none" />
                      </div>
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-sm focus-within:ring-2 ring-indigo-500 transition">
                        <label className="text-[10px] font-bold text-gray-500 mb-1.5 block">3️⃣ 현재 주가 ($)</label>
                        <input type="number" step="0.01" placeholder="예: 150.00" value={grahamCurrentPrice} onChange={(e) => setGrahamCurrentPrice(e.target.value)} className="w-full font-bold text-sm text-gray-900 outline-none" />
                      </div>
                    </div>

                    {currentPerVal > 0 && growthVal > 0 && currentPriceVal > 0 ? (
                      <div className="mt-4 flex flex-col md:flex-row justify-between items-center bg-white border border-gray-200 p-3 rounded-lg shadow-sm gap-2">
                        <div className="flex gap-4 w-full md:w-auto text-center md:text-left justify-center">
                          <div>
                            <p className="text-[10px] font-bold text-gray-400">계산된 적정 PER</p>
                            <p className="text-sm font-black text-gray-800">{fairPE.toFixed(2)}배</p>
                          </div>
                          <div className="w-px bg-gray-200 h-8 hidden md:block"></div>
                          <div>
                            <p className="text-[10px] font-bold text-gray-400">산출된 적정 주가</p>
                            <p className="text-sm font-black text-emerald-600">${fairPrice.toFixed(2)}</p>
                          </div>
                          <div className="w-px bg-gray-200 h-8 hidden md:block"></div>
                          <div>
                            <p className="text-[10px] font-bold text-gray-400">상승 여력(괴리율)</p>
                            <p className={`text-sm font-black ${upsidePercent >= 0 ? 'text-red-500' : 'text-blue-500'}`}>
                              {upsidePercent >= 0 ? '+' : ''}{upsidePercent.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        <div className="w-full md:w-auto flex justify-center mt-2 md:mt-0 shrink-0">
                          {isUndervalued ? (
                            <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-black px-4 py-2 rounded-full w-full text-center md:w-max shadow-sm">
                              ✅ 저평가 통과 (점수 +10)
                            </span>
                          ) : (
                            <span className="bg-red-50 text-red-600 border border-red-100 text-xs font-black px-4 py-2 rounded-full w-full text-center md:w-max shadow-sm">
                              ❌ 고평가 (미달)
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-gray-100/50 border border-dashed border-gray-300 text-gray-400 text-xs font-bold text-center py-5 rounded-xl mt-4">
                        위 항목에 3가지 수치를 모두 입력하시면<br/>적정 주가 결과가 자동으로 계산됩니다.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 진단 결과 패널 */}
            <div className="bg-slate-800 p-6 md:p-8 rounded-2xl shadow-md text-white flex flex-col items-center justify-center text-center gap-3">
              <span className="text-xs md:text-sm font-bold text-gray-400">펀더멘털 진단 종합 점수 (10개 항목)</span>
              <div className="text-4xl md:text-5xl font-black mb-2 flex items-center gap-2">
                {score === 100 && <span className="text-emerald-400">🟢 100점 (적극 매수)</span>}
                {score >= 80 && score < 100 && <span className="text-blue-400">🔵 {score}점 (긍정 검토)</span>}
                {score >= 50 && score < 80 && <span className="text-amber-400">🟡 {score}점 (추가 조사)</span>}
                {score < 50 && <span className="text-red-400">🔴 {score}점 (매수 위험)</span>}
              </div>
              <div className="w-full max-w-md bg-slate-600 h-3 md:h-4 rounded-full overflow-hidden shadow-inner">
                <div className={`h-full transition-all duration-500 ${score === 100 ? 'bg-emerald-400' : score >= 80 ? 'bg-blue-400' : score >= 50 ? 'bg-amber-400' : 'bg-red-400'}`} style={{ width: `${score}%` }}></div>
              </div>
              <p className="text-xs md:text-sm text-slate-300 mt-3 font-semibold break-keep">
                {score === 100 && "🔥 밸류에이션을 포함한 모든 기준을 완벽하게 통과했습니다! 100배주 후보입니다."}
                {score >= 80 && score < 100 && "상당히 우수한 기업입니다. 부족한 1~2개 항목의 리스크를 최종 점검하세요."}
                {score >= 50 && score < 80 && "기준의 절반 정도만 통과했습니다. 현재 밸류에이션 등 핵심 지표가 매력적이지 않습니다."}
                {score < 50 && "치명적인 리스크가 너무 많습니다. 소중한 자산을 보호하기 위해 매수를 보류하세요."}
              </p>
            </div>
          </div>
        )}

        {activeTab === 'screener' && (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(SCREENER_PRESETS).map(([key, preset]) => (
                <button key={key} onClick={() => setScreenerType(key)} className={`rounded-xl border p-3 text-center transition ${screenerType === key ? 'bg-orange-50 border-orange-300' : 'bg-white border-gray-200 hover:bg-gray-50'}`}>
                  <span className={`block text-sm md:text-base font-black ${screenerType === key ? 'text-orange-600' : 'text-gray-700'}`}>{preset.label}</span>
                  <span className="block text-[11px] text-gray-400 font-bold mt-0.5">필터 {preset.filters.length}개</span>
                </button>
              ))}
            </div>

            <div className="bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 border-l-4 border-l-orange-400">
              <h3 className="font-black text-gray-900 text-base md:text-lg">{SCREENER_PRESETS[screenerType].label} — {SCREENER_PRESETS[screenerType].title}</h3>
              <p className="text-xs md:text-sm text-gray-600 mt-1.5 break-keep">{SCREENER_PRESETS[screenerType].desc}</p>
              {SCREENER_PRESETS[screenerType].extra && <p className="text-xs md:text-sm text-gray-600 mt-1.5 break-keep">{SCREENER_PRESETS[screenerType].extra}</p>}
            </div>

            <div className="bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 border-l-4 border-l-orange-400 flex flex-col gap-3">
              <h3 className="font-black text-gray-900 text-base md:text-lg">① 스크리너 열기</h3>
              <a href="https://stockanalysis.com/stocks/screener/" target="_blank" rel="noreferrer" className="flex justify-between items-center border border-gray-200 rounded-xl p-3 hover:bg-gray-50 transition">
                <div>
                  <p className="font-black text-sm text-gray-900">Stockanalysis.com Stock Screener</p>
                  <p className="text-[11px] text-gray-400 font-semibold mt-0.5">stockanalysis.com → 상단 Screener → Stock Screener</p>
                </div>
                <span className="text-xs font-black text-orange-500 shrink-0 ml-2">열기 ↗</span>
              </a>
              <ol className="text-xs md:text-sm text-gray-700 font-semibold flex flex-col gap-2 break-keep">
                <li><span className="inline-block w-5 h-5 rounded-full bg-black text-white text-[11px] text-center leading-5 mr-2">1</span>스크리너 화면에서 <code className="bg-gray-100 border border-gray-200 rounded px-1.5">Add Filters</code> (필터 추가) 버튼을 눌러요</li>
                <li><span className="inline-block w-5 h-5 rounded-full bg-black text-white text-[11px] text-center leading-5 mr-2">2</span>검색창에 아래 표의 필터 이름(영문)을 그대로 입력해 찾아요</li>
                <li><span className="inline-block w-5 h-5 rounded-full bg-black text-white text-[11px] text-center leading-5 mr-2">3</span>체크한 필터에 조건(예: <code className="bg-gray-100 border border-gray-200 rounded px-1.5">Over 15%</code>)을 넣어요</li>
              </ol>
              <p className="text-[11px] text-gray-400 font-medium break-keep">필터는 투자 종목을 확정하는 게 아니라, 부적합한 후보를 걸러내는 과정이에요. 조건을 지나치게 엄격하게 잡을 필요는 없어요.</p>
            </div>

            <div className="bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 border-l-4 border-l-orange-400 flex flex-col gap-3">
              <h3 className="font-black text-gray-900 text-base md:text-lg">② {SCREENER_PRESETS[screenerType].label} 기준 {SCREENER_PRESETS[screenerType].filters.length}개</h3>
              <div className="flex flex-col gap-2">
                {SCREENER_PRESETS[screenerType].filters.map((f, idx) => (
                  <div key={f.name} className="border border-gray-200 rounded-xl p-3 flex gap-3 items-start">
                    <span className="w-6 h-6 shrink-0 rounded-full bg-gray-100 text-gray-500 text-[11px] font-black flex items-center justify-center">{idx + 1}</span>
                    <div>
                      <p className="text-[10px] text-gray-400 font-bold">{f.group}</p>
                      <p className="font-black text-sm md:text-base text-gray-900">{f.name}</p>
                      <span className="inline-block mt-1 text-[11px] md:text-xs font-black text-orange-600 bg-orange-50 rounded-md px-2 py-0.5">{f.value}</span>
                      {f.note && <p className="text-[11px] text-gray-400 font-medium mt-1">{f.note}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 md:p-6 shadow-sm border border-gray-100 border-l-4 border-l-orange-400 flex flex-col gap-3">
              <h3 className="font-black text-gray-900 text-base md:text-lg">③ 스크리닝 결과 기록하기 <span className="text-xs text-gray-400 font-bold">({SCREENER_PRESETS[screenerType].label})</span></h3>
              <p className="text-xs font-bold text-gray-500">결과 목록에서 눈에 띄는 종목 적기</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={screenerInput}
                  onChange={(e) => setScreenerInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddScreenerTickers(); } }}
                  placeholder="티커 또는 기업명 (예: MSFT)"
                  className="flex-1 min-w-0 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-black font-semibold transition"
                />
                <button onClick={handleAddScreenerTickers} className="bg-black text-white font-black px-4 rounded-xl text-sm hover:bg-gray-800 transition shrink-0">추가</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(screenerResults[screenerType] || []).map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5 bg-white border border-gray-300 rounded-full pl-3 pr-2 py-1 text-xs md:text-sm font-black text-gray-800">
                    {/^[A-Z0-9.\-^=]+$/.test(t) ? <ChartButton symbol={t} name={t} onOpen={openChart}>{t}</ChartButton> : t}
                    <button onClick={() => handleRemoveScreenerTicker(t)} className="text-gray-400 hover:text-red-500 transition leading-none" aria-label={`${t} 삭제`}>✕</button>
                  </span>
                ))}
              </div>
              <p className="text-xs font-bold text-emerald-600">{(screenerResults[screenerType] || []).length > 0 ? `✓ ${(screenerResults[screenerType] || []).length}개 기록했어요` : '아직 기록한 종목이 없어요'}</p>
              <p className="text-[11px] text-gray-400 font-medium">쉼표로 여러 개를 한 번에 넣어도 돼요. (예: MSFT, GOOGL, META) 로그인하지 않으면 이 기기에만 저장돼요.</p>
            </div>
          </div>
        )}

        {activeTab === 'weekly' && (
          <div className="flex flex-col gap-6 animate-fade-in">
            <div className="bg-gradient-to-r from-emerald-800 to-teal-900 text-white p-5 md:p-6 rounded-2xl shadow-sm flex flex-col gap-2">
              <span className="text-[10px] tracking-widest font-black text-emerald-300 uppercase">Weekly Market Snapshot</span>
              <h2 className="text-xl md:text-2xl font-black">📊 주간데이터</h2>
              <p className="text-xs md:text-sm text-emerald-100 opacity-80 mt-1">
                주요 지수 · 섹터 · S&amp;P500 상위 기업의 흐름을 한눈에 봐요. 매주 토요일 자동으로 갱신되고, 아래 버튼으로 원할 때 바로 새로 받아올 수 있어요.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-1">
                {weeklyData?.updatedAt && (
                  <p className="text-[10px] text-emerald-200 opacity-70">
                    마지막 갱신: {new Date(weeklyData.updatedAt).toLocaleString('ko-KR')}
                  </p>
                )}
                <button
                  onClick={handleWeeklyRefresh}
                  disabled={weeklyRefreshing || weeklyLoading}
                  className="rounded-full bg-white/15 hover:bg-white/25 border border-white/30 px-3 py-1 text-[11px] font-bold text-white transition disabled:opacity-60"
                >
                  {weeklyRefreshing ? '불러오는 중… (10~30초)' : '🔄 지금 새로고침'}
                </button>
                {weeklyRefreshMsg && <span className="text-[11px] text-amber-200">{weeklyRefreshMsg}</span>}
              </div>
            </div>

            {weeklyLoading && (
              <div className="text-center py-10 text-gray-400 font-bold text-sm bg-white rounded-2xl shadow-sm border border-gray-100">주간 데이터를 불러오는 중... ⏳</div>
            )}

            {weeklyError && (
              <div className="text-center py-10 text-red-500 font-bold text-sm bg-white rounded-2xl shadow-sm border border-gray-100">⚠️ {weeklyError}</div>
            )}

            {weeklyData && (
              <>
                <WeeklyDataTable title="주요 지수" rows={weeklyData.indices} showCagr onOpenChart={openChart} />
                <WeeklyDataTable title="주요 섹터" rows={weeklyData.sectors} showCagr onOpenChart={openChart} />
                <WeeklyDataTable title="S&P500 상위 기업" rows={weeklyData.topCompanies} onOpenChart={openChart} />
                <WeeklyDataTable title="월300 투자 공식" rows={weeklyData.monthlyFormula} priceDecimals={0} showCagr onOpenChart={openChart} />
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

// 퍼센트 값을 색깔 있는 텍스트로 렌더링 (양수: 핑크, 음수: 파랑 - 앱 전체 색상 규칙과 동일)
// note가 있으면 (예: 상장 10년 미만 종목의 실제 데이터 기간) 옆에 작게 덧붙여 보여줍니다.
function PctCell({ value, note }) {
  if (value == null) return <td className="py-2 pr-2 text-right font-black text-gray-300">-</td>;
  const cls = value >= 0 ? 'text-pink-600' : 'text-blue-500';
  return (
    <td className={`py-2 pr-2 text-right font-black ${cls}`}>
      {value > 0 ? '+' : ''}{value}%
      {note && <span className="text-[9px] text-gray-400 font-medium ml-1">{note}</span>}
    </td>
  );
}

function WeeklyDataTable({ title, rows, priceDecimals = 2, showCagr = false, onOpenChart }) {
  if (!rows || rows.length === 0) return null;
  return (
    <div className="bg-white p-4 md:p-6 rounded-2xl shadow-sm border border-gray-100">
      <h3 className="font-black text-gray-900 text-sm md:text-base mb-4">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs md:text-sm whitespace-nowrap">
          <thead>
            <tr className="border-b border-gray-100 text-gray-400 font-bold text-left">
              <th className="py-2 pr-2">종목</th>
              <th className="py-2 pr-2 text-right">기준가</th>
              <th className="py-2 pr-2 text-right">52주 고점 대비</th>
              <th className="py-2 pr-2 text-right">주중(%)</th>
              <th className="py-2 pr-2 text-right">월중(%)</th>
              <th className="py-2 pr-2 text-right">1M(%)</th>
              <th className="py-2 pr-2 text-right">3M(%)</th>
              <th className="py-2 pr-2 text-right">6M(%)</th>
              <th className={`py-2 text-right ${showCagr ? 'pr-2' : ''}`}>12M(%)</th>
              {showCagr && <th className="py-2 text-right">10년 연평균</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.symbol} className="border-b border-gray-50 last:border-0">
                <td className="py-2 pr-2 font-bold text-gray-800">
                  {onOpenChart ? (
                    <ChartButton symbol={r.symbol} name={r.label} onOpen={onOpenChart} className="font-bold text-gray-800">
                      {r.label}
                      <span className="text-gray-400 font-semibold ml-1.5">{r.symbol}</span>
                    </ChartButton>
                  ) : (
                    <>
                      {r.label}
                      <span className="text-gray-400 font-semibold ml-1.5">{r.symbol}</span>
                    </>
                  )}
                </td>
                <td className="py-2 pr-2 text-right font-semibold text-gray-700">
                  {r.price == null ? '-' : r.price.toLocaleString('ko-KR', { minimumFractionDigits: priceDecimals, maximumFractionDigits: priceDecimals })}
                </td>
                <PctCell value={r.drawdownFromHigh} />
                <PctCell value={r.weekChange} />
                <PctCell value={r.monthChange} />
                <PctCell value={r.m1} />
                <PctCell value={r.m3} />
                <PctCell value={r.m6} />
                <PctCell value={r.m12} />
                {showCagr && (
                  <PctCell
                    value={r.cagr10y}
                    note={r.cagrYears != null && r.cagrYears < 9.5 ? `(${r.cagrYears}년)` : null}
                  />
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showCagr && (
        <p className="text-[10px] text-gray-400 font-medium mt-3 break-keep">
          * 10년 연평균은 상장한 지 10년이 안 된 종목의 경우 실제 상장 이후 기간을 기준으로 계산했어요.
        </p>
      )}
    </div>
  );
}
