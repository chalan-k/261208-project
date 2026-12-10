// src/lib/metrics.js
// 감상문 지표 계산 (규칙 기반 근사치). 학생 성장 그래프, 교사 화면, CSV 내보내기에서 같은 코드 사용.
// 연구에서는 2인 채점과 함께 '보조 지표'로만 쓰세요.

export const ART_TERMS = [
  // 3~4학년도 쓰는 말
  '색', '색깔', '밝', '어둡', '선', '모양', '무늬', '크기', '가운데', '가장자리', '배경', '앞쪽', '뒤쪽',
  '가까이', '멀리', '위쪽', '아래쪽', '왼쪽', '오른쪽', '점', '붓', '따뜻한 색', '차가운 색', '진한', '연한',
  // 5~6학년 조형 요소·원리
  '명암', '형태', '질감', '구도', '원근', '대비', '강조', '반복', '균형', '리듬', '움직임', '비례', '보색', '채도', '명도', '공간',
];

// 그렇게 생각한 까닭을 잇는 표현
const REASON_MARKERS = ['보여서', '있어서', '때문에', '그래서', '보니', '봐서', '라서', '이라서', '해서', '니까', '으니', '어서', '아서'];

export function splitSentences(text = '') {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?。]|다\s|요\s)/)
    .map(s => s.trim())
    .filter(s => s.length >= 2);
}

export function findArtTerms(text = '') {
  return ART_TERMS.filter(t => text.includes(t));
}

// 근거 문장: 이유 연결 표현이 있고, 그림 속을 가리키는 말(미술 용어·위치·핀 메모 낱말)이 함께 있는 문장
export function countEvidenceSentences(text = '', pins = []) {
  const pinWords = pins.flatMap(p => (p.memo || '').split(/\s+/)).filter(w => w.length >= 2);
  return splitSentences(text).filter(s => {
    const hasReason = REASON_MARKERS.some(m => s.includes(m));
    const pointsAtPicture = findArtTerms(s).length > 0 || pinWords.some(w => s.includes(w));
    return hasReason && pointsAtPicture;
  }).length;
}

export function computeMetrics(text, pins = []) {
  const artTerms = findArtTerms(text);
  return {
    pinCount: pins.filter(p => p.memo).length,
    evidenceSentences: countEvidenceSentences(text, pins),
    artTerms,
    artTermCount: artTerms.length,
  };
}

// 완성 감상에서 첫 감상에 없던 문장
export function addedSentences(first = '', final = '') {
  const before = new Set(splitSentences(first));
  return splitSentences(final).filter(s => !before.has(s));
}
