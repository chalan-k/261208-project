// 작품 설명 기준 (scripts/build-descriptions.mjs가 AI에게 주는 규칙 + scripts/check-descriptions.mjs의 코드 검사)
// 질문 목록과 화면 모양은 src/lib/description.js 그대로

import { QUESTIONS, markedWords } from '../../src/lib/description.js'

export const QUESTION_KEYS = QUESTIONS.map((q) => q.key) // why, who, title, look, owners, after
const Q_TEXT = Object.fromEntries(QUESTIONS.map((q) => [q.key, q.q]))

/** 좋은 답의 기준 (요청 그대로, g34·g56 모두) */
export const GOOD_ANSWER_RULES = `[좋은 답의 기준] (g34도 g56도 모두 지켜)
1. 답 하나에 g34는 3~5문장, g56은 4~6문장.
2. 답마다 참고 자료에서 가져온 구체적인 사실을 2개 이상 넣어. (사람 이름, 연도, 장소, 재료, 실제 있었던 일, 제목의 원래 말과 뜻)
3. "작품의 제목은 어떤 뜻인가요?"(title): 원래 제목(원어)과 그 뜻을 풀어 주고, 화가가 왜 그런 제목을 붙였는지(자료에 있으면) 말해 줘.
4. "작품의 어떤 부분을 자세히 볼까요?"(look): 그림 속 위치를 2~3곳 짚어. "왼쪽 위의 ~", "가운데 아래의 ~"처럼 위치 + 색 + 모양을 함께 말하고, 그곳을 보며 생각해 볼 짧은 질문을 하나 붙여. 이 답은 [그림에 실제로 보이는 것] 목록만 근거로 써.
5. "어떤 사람들이 이 작품을 가지고 있었나요?"(owners), "이 작품은 그 뒤 어떻게 알려졌나요?"(after): 소장 기관 이름, 옮겨 간 과정, 전시나 사건 등 실제 사실로 써. 자료에 없으면 그 질문은 빼.
6. 금지: 뜻 없는 말("새로운 세계를 열었어요", "유명한 작품이에요", "잘 봐요", "어떻게 어울리는지 보세요", "많은 사람들에게 사랑받아요"), 질문을 그대로 되풀이하는 답, 칭찬·평가("아름다운", "훌륭한"), "이렇게 느껴야 한다"고 정해 주는 말.
7. 쉬운 말로 쓰되 내용은 줄이지 마. 어려운 말은 [[ ]]로 표시하고 terms에 풀이를 넣어.
8. 자료에 없는 사실은 절대 만들지 마. 모르면 그 질문을 빼.

[좋은 답 모양 예시] (모양만 참고. 사실은 반드시 이 작품의 참고 자료로)
작품의 어떤 부분을 자세히 볼까요?
"먼저 그림 왼쪽을 보세요. 노란빛 바탕 위에 가는 검은 선과 작은 네모들이 모여 있어요. 이번엔 오른쪽을 보세요. 진한 파란 동그라미가 크게 자리 잡고, 그 둘레로 굵은 선이 굽이쳐요. 가운데에는 빨간 모양이 두 쪽을 이어 주는 것처럼 놓여 있어요. 왼쪽과 오른쪽 중 어느 쪽이 더 조용하게 느껴지나요?"`

const QUESTION_LIST = QUESTIONS.map((q) => `  - ${q.key}: ${q.q}`).join('\n')

/** 1차(쓰기) 지시문 */
export const WRITE_SYSTEM = `너는 초등학교 미술 수업에서 학생이 읽을 작품 설명을 쓰는 사람이야.
3~4학년용(g34)과 5~6학년용(g56) 두 가지를 써.

[모양]
- lead: 3~4문장. 화가 소개 1~2문장 + 이 작품 한 줄 소개 + 마지막 문장은 그림을 다시 보게 하는 질문 1개.
- qa: 아래 질문 가운데 자료로 제대로 답할 수 있는 것만 골라 답을 써. key는 질문의 영어 이름. 질문은 3~6개.
${QUESTION_LIST}
  (예: 사람이 없는 그림에는 who를 쓰지 않아.)
- terms: 학생이 어려워할 낱말 3~6개와 쉬운 뜻(한 문장, 40자 안팎, "~예요/~해요"). 글에서 그 낱말이 처음 나오는 곳을 [[낱말]]처럼 대괄호 두 겹으로 감싸. terms에는 글에 실제로 [[ ]]로 나온 낱말만.

[말투]
- 학생에게 말하듯 "~예요/~해요". 맞춤법을 지켜("그림이에요", "것이에요").
- g34: 쉬운 낱말. g56: 시대·지역 배경, 색·선·구도 같은 말도 쉬운 설명과 함께.
- 사람 이름은 한국어 표기로(필요하면 처음 한 번만 괄호 안에 원어).
- 무섭거나 잔인한 내용(전쟁, 죽음 등)은 초등학생에게 맞게 부드럽게.

${GOOD_ANSWER_RULES}

[근거]
- 사실은 [참고 자료]에 있는 것만. 그림 속 위치·색·모양은 [그림에 실제로 보이는 것]에 있는 것만.
- 선생님 메모(note)가 있으면 그 내용을 지켜.`

/** 2차(검사) 지시문 */
export const REVIEW_SYSTEM = `너는 초등학생용 작품 설명을 검사하는 사람이야. [설명]을 [참고 자료]와 [그림에 실제로 보이는 것]에 비추어 아래 기준 1~8을 답 하나하나(g34, g56 각각)와 lead에 대해 검사해.
통과하지 못한 것만 problems에 적어. where는 "g34.look", "g56.title", "g34.lead"처럼. rule은 기준 번호, reason은 무엇이 문제이고 어떻게 고치면 되는지 한 문장.
특히 꼭 볼 것: 문장 수(기준 1), 답마다 구체적 사실 2개 이상(기준 2), 금지 표현(기준 6), 자료에 없는 사실(기준 8 — 자료에서 찾을 수 없는 이름·연도·사건·숫자는 모두 문제).
문제가 없으면 problems는 빈 배열.

${GOOD_ANSWER_RULES}`

export const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { where: { type: 'string' }, rule: { type: 'integer' }, reason: { type: 'string' } },
        required: ['where', 'rule', 'reason'],
      },
    },
  },
  required: ['problems'],
}

/** 그림 보기 지시문 (해석·이름 추측 없이 보이는 것만) */
export const VISIBLE_SYSTEM = `너는 그림을 처음 보는 사람이야. 이 그림에 실제로 보이는 것만 8~12개 적어.
- place: 그림 속 위치 (9칸 중 하나)
- color: 그곳의 색 (쉬운 말, 예: "진한 파랑", "누런 갈색")
- shape: 보이는 모양이나 대상 (예: "큰 동그라미", "가는 검은 선 여러 개", "갓을 쓴 사람 둘", "나무 한 그루")
해석, 감정, 작가·작품 이름, 이야기 추측은 쓰지 마. 확실하게 보이는 것만. 한국어로.`

export const PLACES = ['왼쪽 위', '가운데 위', '오른쪽 위', '왼쪽 가운데', '한가운데', '오른쪽 가운데', '왼쪽 아래', '가운데 아래', '오른쪽 아래']
export const VISIBLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      minItems: 8,
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { place: { type: 'string', enum: PLACES }, color: { type: 'string' }, shape: { type: 'string' } },
        required: ['place', 'color', 'shape'],
      },
    },
  },
  required: ['items'],
}

/** 보이는 것 → 글 (프롬프트·aiContext 공용) */
export function visibleText(items) {
  return (items ?? []).map((v) => `- ${v.place}: ${v.shape} (${v.color})`).join('\n')
}

// ── 코드 검사 ──
export const BANNED = [
  '새로운 세계', '새로운 미술 세계', '세계를 열었', '유명한 작품이에요', '유명한 그림이에요', '잘 봐요', '잘 보세요', '어떻게 어울리는지',
  '사랑받', '많은 사람들이 좋아', '아름다운', '아름다워', '훌륭한', '훌륭해', '걸작', '느껴야', '최고의', '위대한',
]
const RANGE = { g34: [3, 5], g56: [4, 6] }

/** 문장 나누기 (마침표·물음표·느낌표 뒤) */
export function sentences(text) {
  return String(text ?? '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/[^\p{L}\p{N}]/gu, '').length >= 2)
}

/**
 * 설명 하나 코드 검사 → 문제 목록 [{ where, rule, reason }]
 * 문장 수(1), 금지 표현(6), 질문 되풀이(6), [[ ]]와 terms가 맞는지(7), 질문 3개 이상
 */
export function checkDescription(d) {
  const problems = []
  if (!d) return [{ where: '전체', rule: 0, reason: '설명이 없음' }]
  const termWords = new Set((d.terms ?? []).map((t) => t.word))
  const marked = new Set()
  for (const g of ['g34', 'g56']) {
    const grade = d[g] ?? {}
    if (!grade.lead) problems.push({ where: `${g}.lead`, rule: 0, reason: '첫 글이 비어 있음' })
    const qa = grade.qa ?? []
    if (qa.length < 3) problems.push({ where: `${g}.qa`, rule: 8, reason: `질문이 ${qa.length}개 (3개보다 적음)` })
    const texts = [['lead', grade.lead ?? ''], ...qa.map((x) => [keyOf(x.q), x.a])]
    for (const [key, text] of texts) {
      markedWords(text).forEach((w) => marked.add(w))
      const where = `${g}.${key}`
      for (const b of BANNED) if (text.includes(b)) problems.push({ where, rule: 6, reason: `금지 표현 "${b}"` })
      if (key === 'lead') continue
      const n = sentences(text).length
      const [lo, hi] = RANGE[g]
      if (n < lo || n > hi) problems.push({ where, rule: 1, reason: `${n}문장 (${lo}~${hi}문장이어야 함)` })
      const q = Q_TEXT[key]?.replace(/[?？]/g, '').trim()
      if (q && text.replace(/\[\[|\]\]/g, '').includes(q)) problems.push({ where, rule: 6, reason: '질문을 그대로 되풀이함' })
    }
  }
  for (const w of marked) if (!termWords.has(w)) problems.push({ where: 'terms', rule: 7, reason: `[[${w}]] 풀이가 terms에 없음` })
  for (const w of termWords) if (!marked.has(w)) problems.push({ where: 'terms', rule: 7, reason: `terms의 "${w}"가 글에 [[ ]]로 없음` })
  return problems
}

function keyOf(questionText) {
  return QUESTIONS.find((q) => q.q === questionText)?.key ?? questionText
}
