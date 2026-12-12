// 작품 설명 (학생이 소개 글 단계에서 보는 글) — 화면·서버 함수·스크립트가 함께 씀 (Firestore를 쓰지 않는 순수 함수만)
//
// artworks.description = {
//   g34: { lead: "", qa: [ { q: "", a: "" } ] },   // 3~4학년용
//   g56: { lead: "", qa: [ { q: "", a: "" } ] },   // 5~6학년용
//   terms: [ { word: "초상화", meaning: "사람의 얼굴이나 모습을 그린 그림" } ],
//   sources: [ "참고한 위키백과 문서 주소" ],
//   origin: "default" | "teacher"                   // default = 기본 설명(교과서 명화 목록·서버가 만듦), teacher = 선생님이 고침
// }
// 글 안의 [[초상화]] = 낱말 풀이를 달 곳 → 화면에서 terms를 찾아 점선 밑줄 + 말풍선

// 질문은 이 6가지 중에서 (작품에 맞지 않는 것은 뺌, 3~6개)
export const QUESTIONS = [
  { key: 'why', q: '이 그림은 왜·어떻게 그려졌나요?' },
  { key: 'who', q: '그림 속 사람은 누구인가요?' },
  { key: 'title', q: '작품의 제목은 어떤 뜻인가요?' },
  { key: 'look', q: '작품의 어떤 부분을 자세히 볼까요?' },
  { key: 'owners', q: '어떤 사람들이 이 작품을 가지고 있었나요?' },
  { key: 'after', q: '이 작품은 그 뒤 어떻게 알려졌나요?' },
]
export const QUESTION_KEYS = QUESTIONS.map((x) => x.key)
const Q_BY_KEY = Object.fromEntries(QUESTIONS.map((x) => [x.key, x.q]))
const Q_ORDER = Object.fromEntries(QUESTIONS.map((x, i) => [x.q, i]))

export const MAX_QA = 6
export const MAX_TERMS = 8
const LIMIT = { lead: 600, a: 1200, word: 20, meaning: 120 } // 답은 4~6문장까지 (5~6학년)

const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/** 글에 나온 [[낱말]] 목록 */
export function markedWords(text) {
  return [...String(text ?? '').matchAll(/\[\[([^\[\]]{1,20})\]\]/g)].map((m) => m[1].trim())
}

/** [[낱말]] 표시를 지운 맨 글 */
export function plainText(text) {
  return String(text ?? '').replace(/\[\[([^\[\]]{1,20})\]\]/g, '$1')
}

/**
 * 설명 모양 정리: 빈 칸·길이·개수·질문 순서를 맞추고, 풀이 없는 [[ ]]는 그냥 글자로
 * @param raw description (또는 AI 답: qa 항목이 { key, a }여도 됨)
 */
export function normalizeDescription(raw, { origin } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const terms = []
  const seen = new Set()
  for (const t of Array.isArray(raw.terms) ? raw.terms : []) {
    const word = str(t?.word, LIMIT.word)
    const meaning = str(t?.meaning, LIMIT.meaning)
    if (word && meaning && !seen.has(word)) {
      seen.add(word)
      terms.push({ word, meaning })
    }
  }
  const grade = (g) => {
    const lead = str(g?.lead, LIMIT.lead)
    const qa = []
    for (const item of Array.isArray(g?.qa) ? g.qa : []) {
      const q = str(item?.q ?? Q_BY_KEY[item?.key], 80)
      const a = str(item?.a, LIMIT.a)
      if (q && a && !qa.some((x) => x.q === q)) qa.push({ q, a })
    }
    qa.sort((x, y) => (Q_ORDER[x.q] ?? 99) - (Q_ORDER[y.q] ?? 99))
    return { lead, qa: qa.slice(0, MAX_QA) }
  }
  const g34 = grade(raw.g34)
  const g56 = grade(raw.g56)
  // AI가 [[ ]]를 빠뜨려도: 풀이가 있는 낱말이 글에 그냥 나오면 학년마다 처음 나온 곳 한 군데에 표시
  for (const g of [g34, g56]) {
    for (const { word } of terms) {
      const texts = [g.lead, ...g.qa.map((x) => x.a)]
      if (texts.some((t) => markedWords(t).includes(word))) continue
      const markIn = (text) => {
        let from = 0
        for (;;) {
          const i = text.indexOf(word, from)
          if (i < 0) return null
          const before = text.slice(0, i)
          const inside = before.split('[[').length - before.split(']]').length > 0 // 이미 다른 [[ ]] 안이면 건너뜀
          if (!inside) return `${before}[[${word}]]${text.slice(i + word.length)}`
          from = i + word.length
        }
      }
      const led = markIn(g.lead)
      if (led) {
        g.lead = led
        continue
      }
      for (const x of g.qa) {
        const marked = markIn(x.a)
        if (marked) {
          x.a = marked
          break
        }
      }
    }
  }
  // 글에 실제로 [[ ]]로 나온 낱말만 풀이로 남김
  const used = new Set([g34, g56].flatMap((g) => [g.lead, ...g.qa.map((x) => x.a)]).flatMap(markedWords))
  const keptTerms = terms.filter((t) => used.has(t.word)).slice(0, MAX_TERMS)
  const known = new Set(keptTerms.map((t) => t.word))
  const unmark = (text) => String(text).replace(/\[\[([^\[\]]{1,20})\]\]/g, (m, w) => (known.has(w.trim()) ? `[[${w.trim()}]]` : w))
  for (const g of [g34, g56]) {
    g.lead = unmark(g.lead)
    g.qa = g.qa.map((x) => ({ q: x.q, a: unmark(x.a) }))
  }
  const sources = [...new Set((Array.isArray(raw.sources) ? raw.sources : []).map((s) => str(s, 300)).filter((s) => /^https?:\/\//.test(s)))].slice(0, 6)
  return { g34, g56, terms: keptTerms, sources, origin: origin ?? (raw.origin === 'teacher' ? 'teacher' : 'default') }
}

export function isEmptyDescription(d) {
  return !d || !(d.g34?.lead || d.g56?.lead || d.g34?.qa?.length || d.g56?.qa?.length)
}

/**
 * 학생 학년에 맞는 설명. 없으면 다른 학년 것, 그것도 없으면 예전 소개 글(intro.g34/g56)을 첫 덩어리로
 * @returns {{ lead, qa, terms } | null}
 */
export function descriptionFor(artwork, gradeLevel = 4) {
  const d = artwork?.description
  const key = gradeLevel >= 5 ? 'g56' : 'g34'
  const other = key === 'g56' ? 'g34' : 'g56'
  if (!isEmptyDescription(d)) {
    const g = d[key]?.lead || d[key]?.qa?.length ? d[key] : d[other]
    return { lead: g?.lead ?? '', qa: g?.qa ?? [], terms: d.terms ?? [] }
  }
  const legacy = String(artwork?.intro?.[key] || artwork?.intro?.[other] || '').trim()
  return legacy ? { lead: legacy, qa: [], terms: [] } : null
}

const escHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/**
 * 글 → HTML. [[낱말]]은 풀이가 있으면 점선 밑줄 단추(누르면 말풍선), 없으면 그냥 글자
 * @returns string (이미 이스케이프됨)
 */
export function richText(text, terms = []) {
  const meaning = new Map(terms.map((t) => [t.word, t.meaning]))
  return escHtml(text).replace(/\[\[([^\[\]]{1,60})\]\]/g, (m, w) => {
    const word = w.trim()
    const mean = meaning.get(word)
    if (!mean) return word
    return `<button type="button" class="term" data-term="${word}" aria-expanded="false" aria-label="${word}: 낱말 뜻 보기">${word}</button>`
  })
}
