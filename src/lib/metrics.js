// src/lib/metrics.js
// 감상문 지표 계산 (규칙 기반 근사치). 학생 성장 그래프, 교사 화면, CSV 내보내기에서 같은 코드 사용.
// 연구에서는 2인 채점과 함께 '보조 지표'로만 쓰세요.
// (docs/functions-reference/src/lib/metrics.js에서 옮김. 용어 목록은 artTerms.js로 분리 — 결정사항 10)

import { ART_TERMS, NOT_ART_TERMS } from './artTerms.js'

export { ART_TERMS }

// 그렇게 생각한 까닭을 잇는 표현
const REASON_MARKERS = ['보여서', '있어서', '때문에', '그래서', '보니', '봐서', '라서', '이라서', '해서', '니까', '으니', '어서', '아서']

// 문장 끝: 마침표·물음표·느낌표, 또는 마침표 없이 '~다 / ~요'로 끝나고 띄어 쓴 곳
// ('표정이 다 다르다'의 '다'처럼 앞 글자 없이 홀로 있는 '다'에서는 끊지 않음 — 참고 코드에서 고침)
export function splitSentences(text = '') {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?。])\s*|(?<=[가-힣][다요])\s/)
    .map(s => s.trim())
    .filter(s => s.length >= 2)
}

// 미술 용어가 아닌 낱말을 먼저 지운 뒤 찾기 (예: '선생님'의 '선', '점심'의 '점')
function withoutFalseTerms(text) {
  return NOT_ART_TERMS.reduce((t, word) => t.replaceAll(word, ' '), text)
}

export function findArtTerms(text = '') {
  const clean = withoutFalseTerms(text)
  return ART_TERMS.filter(t => clean.includes(t))
}

// 표시(sessions.marks)의 메모. 예전 기록의 핀(pins, memo)도 그대로 받음
const noteOf = m => String(m?.note ?? m?.memo ?? '').trim()

// 근거 문장: 이유 연결 표현이 있고, 그림 속을 가리키는 말(미술 용어·위치·표시 메모 낱말)이 함께 있는 문장
// marks: 표시 배열 (src/lib/marks.js의 sessionMarks(session) — 예전 세션은 pins를 표시로 바꾼 것)
export function countEvidenceSentences(text = '', marks = []) {
  const markWords = marks.flatMap(m => noteOf(m).split(/\s+/)).filter(w => w.length >= 2)
  return splitSentences(text).filter(s => {
    const hasReason = REASON_MARKERS.some(m => s.includes(m))
    const pointsAtPicture = findArtTerms(s).length > 0 || markWords.some(w => s.includes(w))
    return hasReason && pointsAtPicture
  }).length
}

// markCount = 메모를 적은 표시 수 (예전 이름 pinCount → 예전 기록은 metricMarkCount로 읽음)
export function computeMetrics(text, marks = []) {
  const artTerms = findArtTerms(text)
  return {
    markCount: marks.filter(m => noteOf(m)).length,
    evidenceSentences: countEvidenceSentences(text, marks),
    artTerms,
    artTermCount: artTerms.length,
  }
}

/** 저장된 지표의 표시 수 (예전 기록은 pinCount) */
export function metricMarkCount(m) {
  return m?.markCount ?? m?.pinCount ?? 0
}

// 완성 감상에서 첫 감상에 없던 문장
export function addedSentences(first = '', final = '') {
  const before = new Set(splitSentences(first))
  return splitSentences(final).filter(s => !before.has(s))
}
