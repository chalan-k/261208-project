// 학생에게 보여 줄 작품 정하기 (반 설정 artworkShow + 학생 ID → 작품 ID 목록)
// - 작품이 어디서 왔는지(예시 넣기, 직접 추가, 추천 등)와 상관없이 artworks 문서면 모두 같게 다룸
// - Firestore를 쓰지 않는 순수 함수만 둠 → 시험하기 쉽고, 교사 화면(미리 세기)과 학생 화면이 같은 규칙을 씀
//
// artworkShow: {
//   mode: "selected" | "random",    (예전 "all"은 교사가 [작품] 탭을 열 때 선반으로 옮겨 "selected"가 됨. 그 전까지는 아래에서 그대로 읽음)
//   artworkIds: [...],          // 선반 = 우리 반 작품 (순서는 쓰지 않음), 개수 제한 없음
//   randomCount: 3,             // random일 때 학생 한 명에게 보여 줄 개수 (1~8)
//   randomPool: "selected"      // random일 때 뽑는 곳 = 선반(artworkIds). (예전 "all" = 내 작품 전체도 읽음)
// }
// "all" = 이 반 선생님이 [작품] 탭에서 추가한 작품 전체 (ownerUid == 반의 teacherUid)
// 학생 카드 순서는 늘 무작위: 학생 ID + 오늘 날짜 시드로 섞음 → 같은 날에는 같은 순서 (예전의 order 칸이 있어도 읽지 않음)

export const MAX_CARDS = 8
export const RANDOM_MIN = 1
export const RANDOM_MAX = 8

/** 반 문서의 작품 보여 주기 설정을 정리. 예전 필드(artworkIds)만 있는 반도 그대로 동작하게 옮겨 읽음 */
export function normalizeArtworkShow(cls = {}) {
  const raw = cls.artworkShow ?? {}
  const legacy = Array.isArray(cls.artworkIds) ? cls.artworkIds : []
  const mode = ['selected', 'all', 'random'].includes(raw.mode) ? raw.mode : 'selected'
  const ids = Array.isArray(raw.artworkIds) ? raw.artworkIds : legacy
  const count = Math.round(Number(raw.randomCount))
  return {
    mode,
    artworkIds: [...new Set(ids.filter((id) => typeof id === 'string' && id))],
    randomCount: Number.isFinite(count) ? Math.min(RANDOM_MAX, Math.max(RANDOM_MIN, count)) : MAX_CARDS,
    randomPool: raw.randomPool === 'selected' ? 'selected' : 'all',
  }
}

// ── 시드가 있는 무작위: 같은 시드면 언제나 같은 순서
function hashString(text) {
  // FNV-1a 32비트
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 시드로 섞기 (원본은 그대로) */
export function seededShuffle(list, seedText) {
  const rand = mulberry32(hashString(seedText))
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** 오늘 날짜 (기기 시간대 기준 YYYY-MM-DD) → 날마다 다른 시드 */
export function todayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

/**
 * 학생에게 보여 줄 작품 ID 목록
 * @param cls 반 문서
 * @param studentUid 학생 ID (random 시드)
 * @param opts.ownerArtworkIds 이 반 선생님의 작품 ID 전체 (mode all, random+pool all일 때 필요)
 * @param opts.date 오늘 (시험용)
 * @returns { ids, mode, sampled }  sampled = 무작위로 뽑은 목록인지
 */
export function showArtworkIds(cls, studentUid, { ownerArtworkIds = [], date = new Date() } = {}) {
  const show = normalizeArtworkShow(cls)
  const owner = [...new Set(ownerArtworkIds)]
  if (show.mode === 'all') return { ids: owner, mode: 'all', sampled: false }
  if (show.mode === 'random') {
    const pool = show.randomPool === 'selected' ? show.artworkIds : owner
    const ids = seededShuffle(pool, `${studentUid}|${todayKey(date)}|pick`).slice(0, show.randomCount)
    return { ids, mode: 'random', sampled: true }
  }
  return { ids: show.artworkIds, mode: 'selected', sampled: false }
}

/**
 * 카드 뒤집기 화면에 보여 줄 카드 (최대 8장). 순서는 늘 학생 ID + 오늘 날짜 시드로 섞음
 * 8점이 넘으면 page번째 묶음 8장 ([다른 카드 8장 보기]마다 page + 1, 끝나면 처음부터), sampled = true
 */
export function pickCards(ids, studentUid, page = 0, { date = new Date() } = {}) {
  const order = seededShuffle(ids, `${studentUid}|${todayKey(date)}|cards`)
  if (ids.length <= MAX_CARDS) return { cards: order, pages: 1, sampled: false }
  const pages = Math.ceil(order.length / MAX_CARDS)
  const start = (((page % pages) + pages) % pages) * MAX_CARDS
  let cards = order.slice(start, start + MAX_CARDS)
  // 마지막 묶음이 8장보다 적으면 앞에서 채움 (늘 8장)
  if (cards.length < MAX_CARDS) cards = cards.concat(order.filter((id) => !cards.includes(id)).slice(0, MAX_CARDS - cards.length))
  return { cards, pages, sampled: true }
}
