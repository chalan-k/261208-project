// 한국 시간(Asia/Seoul) 날짜 계산 — 크롬북 시계(시간대) 설정과 상관없이
// 한국은 서머타임이 없어 늘 UTC+9

const KST = 9 * 3600 * 1000
const DAY = 86400 * 1000

/** 한국 시간 오늘 0시 (ms) */
export function seoulDayStart(now = Date.now()) {
  return Math.floor((now + KST) / DAY) * DAY - KST
}

/** 같은 날인지 보는 열쇠: 한국 시간 날짜 "2026-12-11" */
export function seoulDayKey(msValue) {
  return new Date(msValue + KST).toISOString().slice(0, 10)
}

const LABEL = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' })

/** 날짜 구분 줄 글: "12월 11일 (금)" */
export function seoulDayLabel(msValue) {
  return LABEL.format(new Date(msValue))
}

/** Firestore Timestamp·숫자 → ms (없으면 0) */
export const toMs = (ts) => ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : 0)
