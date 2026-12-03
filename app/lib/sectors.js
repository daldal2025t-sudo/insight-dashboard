// 미국 GICS 11개 섹터 대표 SPDR ETF — 이름과 순서의 "단일 기준".
// ETF투자 > 리밸런싱 탭(api/sector-performance)과 100배주 > 주간데이터의 "주요 섹터" 표(api/weekly-data)가
// 모두 이 목록을 그대로 써서 섹터 이름·순서가 항상 같게 유지됩니다.
// (이름/순서를 바꾸면 두 API의 캐시 키 버전도 함께 올려야 화면에 바로 반영됩니다.)
export const SECTOR_ETFS = [
  { symbol: 'XLK', label: '정보기술' },
  { symbol: 'XLC', label: '통신서비스' },
  { symbol: 'XLP', label: '필수소비재' },
  { symbol: 'XLY', label: '임의소비재' },
  { symbol: 'XLF', label: '금융' },
  { symbol: 'XLV', label: '헬스케어' },
  { symbol: 'XLU', label: '유틸리티' },
  { symbol: 'XLI', label: '산업재' },
  { symbol: 'XLB', label: '기초소재' },
  { symbol: 'XLE', label: '에너지' },
  { symbol: 'XLRE', label: '부동산' },
];
