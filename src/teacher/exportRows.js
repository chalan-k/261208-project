// 내보내기 CSV의 열과 한 줄 만들기 (기능명세 5-7). 화면과 떼어 두어 시험하기 쉽게
// - 한 줄 = 세션 1개, 이름 없음 (번호, 선택하면 별명)
// - 대화 전체는 한 칸에 JSON
// - 단계별 소요 시간은 초 단위로 각 열
// - 마지막에 평가(상/중/하) 빈 열
import { computeMetrics } from '../lib/metrics.js'
import { sessionMarks, noteMarks } from '../lib/marks.js'

const ms = (ts) => ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : null)
const seconds = (from, to) => {
  const a = ms(from)
  const b = ms(to)
  return a != null && b != null && b >= a ? Math.round((b - a) / 1000) : ''
}
function dateText(ts) {
  const v = ms(ts)
  if (v == null) return ''
  const d = new Date(v)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const STEP_COLUMNS = [
  ['소요_고르기(초)', 'startedAt', 'lookingAt'],
  ['소요_자세히보기(초)', 'lookingAt', 'chattingAt'],
  ['소요_루미대화(초)', 'chattingAt', 'writingFirstAt'],
  ['소요_첫감상(초)', 'writingFirstAt', 'readingAt'],
  ['소요_소개글(초)', 'readingAt', 'writingFinalAt'],
  ['소요_감상완성(초)', 'writingFinalAt', 'doneAt'],
]

export function exportHeader({ withNickname }) {
  return [
    '세션ID', '반코드', '학년수준', '번호', ...(withNickname ? ['별명'] : []), '날짜', '작품ID', '작품제목', '선택방식',
    '표시수', '표시메모', '확대횟수', '대화턴수', '대화전체(JSON)', '학생반응유형들',
    '첫감상', '완성감상', '추가된문장', '불러온대화문장수', '불러온표시메모수', '첫감상불러옴',
    '첫감상_근거문장수', '완성_근거문장수', '첫감상_미술용어', '완성_미술용어',
    '고쳐쓰기횟수', '최종고친글',
    ...STEP_COLUMNS.map((c) => c[0]), '소요_소개글읽기(초)', '소요_전체(초)',
    '⚠여부', '평가(상/중/하)',
  ]
}

/** @param s 세션 문서, @param opts { artworkTitle, nickname, withNickname } */
export function exportRow(s, { artworkTitle = '', nickname = '', withNickname = false } = {}) {
  // 표시 (예전 세션의 핀도 표시로 바꿔 읽음). 표시메모는 "메모(위치)"
  const marks = sessionMarks(s)
  const noted = noteMarks(marks)
  const m1 = s.metrics?.first ?? (s.firstEssay ? computeMetrics(s.firstEssay, marks) : null)
  const m2 = s.metrics?.final ?? (s.status === 'done' && s.finalEssay ? computeMetrics(s.finalEssay, marks) : null)
  const chat = (s.chat ?? []).map((c) => ({
    role: c.role, phase: c.phase, text: c.text,
    ...(c.stage ? { stage: c.stage } : {}),
    ...(c.responseType ? { responseType: c.responseType } : {}),
    ...(c.fallback ? { fallback: true } : {}),
    ...(c.flagged ? { flagged: true } : {}),
    ...(c.at ? { at: new Date(ms(c.at)).toISOString() } : {}),
  }))
  // 학생 반응 유형: 루미가 분류한 것만 (예비 질문으로 답한 것은 분류가 아님)
  const responseTypes = (s.chat ?? []).filter((c) => c.role === 'lumi' && c.responseType && !c.fallback).map((c) => c.responseType)
  const t = s.timing ?? {}
  const revisions = s.revisions ?? []

  return [
    s.id, s.classCode, s.gradeLevel ?? '', s.number ?? '', ...(withNickname ? [nickname] : []),
    dateText(t.startedAt ?? s.updatedAt), s.artworkId ?? '', artworkTitle, s.chooseMethod ?? '',
    noted.length, noted.map((m) => `${m.note.trim()}(${m.place})`).join(' | '), s.zoomCount ?? 0,
    (s.turnCount?.first ?? 0) + (s.turnCount?.connect ?? 0), chat, responseTypes.join('|'),
    s.firstEssay ?? '', s.status === 'done' ? (s.finalEssay ?? '') : '', (s.addedSentences ?? []).join(' | '),
    s.importedFromChat ?? 0, s.importedFromMarks ?? 0, s.importedFirst ? 'Y' : '',
    m1?.evidenceSentences ?? '', m2?.evidenceSentences ?? '', (m1?.artTerms ?? []).join(', '), (m2?.artTerms ?? []).join(', '),
    revisions.length, revisions.at(-1)?.text ?? '',
    ...STEP_COLUMNS.map(([, a, b]) => seconds(t[a], t[b])),
    s.introReadMs ? Math.round(s.introReadMs / 1000) : '', seconds(t.startedAt, t.doneAt),
    s.flagged ? 'Y' : '', '',
  ]
}
