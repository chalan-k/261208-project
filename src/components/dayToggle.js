// [오늘 n] [전체 m] 보기 버튼 (나의 감상 돌아보기, 우리 반 갤러리, 교사 기록 확인이 함께 씀)
// - 고른 쪽: 검정 바탕 흰 글자 / 안 고른 쪽: 흰 바탕 회색 테두리 (base.css .day-toggle, 공통 --n-* 변수)
// - 버튼이라 Tab·Enter·Space로 바꿀 수 있고 aria-pressed로 상태를 알림
// - 고른 값은 화면마다 sessionStorage에 기억 (다른 화면에 갔다 와도 그대로)
// - "오늘" = 한국 시간 0시부터 (src/lib/seoulDay.js)
import { seoulDayKey, seoulDayLabel, toMs } from '../lib/seoulDay.js'

export const PAGE_SIZE = 30

const storageKey = (key) => `dayView:${key}`

/**
 * @param container 버튼을 넣을 곳
 * @param opts.key 화면 이름 (sessionStorage 열쇠)
 * @param opts.defaultValue 'today' | 'all'
 * @param opts.onChange (value) => void
 */
export function createDayToggle(container, { key, defaultValue = 'today', onChange }) {
  let saved = null
  try {
    saved = sessionStorage.getItem(storageKey(key))
  } catch {}
  let value = saved === 'today' || saved === 'all' ? saved : defaultValue
  const counts = { today: null, all: null }

  container.innerHTML = `
    <div class="day-toggle" role="group" aria-label="기록 보기">
      <button type="button" class="day-toggle__btn" data-day="today"></button>
      <button type="button" class="day-toggle__btn" data-day="all"></button>
    </div>`
  const buttons = [...container.querySelectorAll('[data-day]')]

  function paint() {
    for (const b of buttons) {
      const k = b.dataset.day
      const n = counts[k]
      b.innerHTML = `${k === 'today' ? '오늘' : '전체'}${n == null ? '' : ` <span class="day-toggle__n">${n}</span>`}`
      b.setAttribute('aria-pressed', String(value === k))
      b.setAttribute('aria-label', `${k === 'today' ? '오늘 기록' : '전체 기록'}${n == null ? '' : ` ${n}개`}`)
    }
  }

  function set(next, { silent = false } = {}) {
    if (next !== 'today' && next !== 'all') return
    const changed = next !== value
    value = next
    try {
      sessionStorage.setItem(storageKey(key), value)
    } catch {}
    paint()
    if (changed && !silent) onChange?.(value)
  }

  container.addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]')
    if (b) set(b.dataset.day)
  })
  paint()

  return {
    get value() {
      return value
    },
    set,
    setCounts({ today, all }) {
      if (today !== undefined) counts.today = today
      if (all !== undefined) counts.all = all
      paint()
    },
  }
}

/** 오늘 기록이 없을 때 (회색 글자 + [전체 보기] → data-show-all) */
export function emptyTodayHtml() {
  return `<p class="day-empty">오늘은 아직 기록이 없어요. <button type="button" class="day-empty__btn" data-show-all>전체 보기</button></p>`
}

/**
 * 최신순 목록에 날짜가 바뀌는 곳마다 구분 줄 넣기
 * @param items 최신순 목록
 * @param timeOf (item) => Timestamp | ms
 * @param itemHtml (item) => HTML
 * @param dividerHtml (label) => HTML
 * @param prevKey 앞 페이지 마지막 날짜 (이어 붙일 때 같은 날이면 구분 줄을 다시 넣지 않음)
 * @returns { html, lastKey }
 */
export function withDayDividers(items, { timeOf, itemHtml, dividerHtml, prevKey = null }) {
  let last = prevKey
  const parts = []
  for (const item of items) {
    const t = toMs(timeOf(item))
    const k = t ? seoulDayKey(t) : 'none'
    if (k !== last) {
      parts.push(dividerHtml(t ? seoulDayLabel(t) : '날짜 없음'))
      last = k
    }
    parts.push(itemHtml(item))
  }
  return { html: parts.join(''), lastKey: last }
}

/** [더 보기] 버튼 */
export function moreButtonHtml(loading = false) {
  return `<button type="button" class="btn btn--secondary day-more" data-more ${loading ? 'disabled' : ''}>${loading ? '불러오는 중…' : '더 보기'}</button>`
}

