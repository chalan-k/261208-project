// 그림 위 "표시"(학생이 손가락·펜·마우스로 둘러 그린 구역) — 브라우저와 서버 함수(lumi-chat)가 함께 씀
// 저장 형식 (sessions.marks, docs/데이터구조.md):
//   { id, shape: "lasso" | "circle", points: [{x,y}, …], center: [x,y], bbox: [x1,y1,x2,y2],
//     area, place: "왼쪽 위", note: "메모", createdAt }
//   ※ Firestore는 배열 안의 배열을 저장하지 못해서 points는 [{x,y}, …]로 저장 (계산할 때는 toPairs로 [[x,y], …])
//   좌표는 모두 그림 기준 비율(0~1). x는 그림 폭, y는 그림 높이에 대한 비율이라 확대·화면 크기와 상관없이 같은 곳.
//   area = 그림 넓이에 대한 비율(0~1)
// 예전 세션의 pins({ id, x, y, memo, at })는 지우지 않고, 읽을 때 sessionMarks()가 circle 표시로 바꿔 보여 줌

export const MIN_MARKS = 3 // 메모를 적은 표시가 이만큼 있어야 루미와 이야기
export const MAX_MARKS = 8
export const NOTE_MAX = 60
export const MAX_POINTS = 60
export const TAP_RADIUS = 0.04 // 톡 눌렀을 때 동그라미 반지름 (그림 폭 대비)
export const MIN_SIZE = 0.02 // 그린 모양의 가로·세로가 모두 그림의 2% 미만이면 작은 동그라미로
const CIRCLE_STEPS = 24

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const round = (v) => Math.round(v * 10000) / 10000

/** 저장된 points([{x,y}, …]) → 계산용 [[x,y], …] (예전·계산 중의 [[x,y]]도 그대로 받음) */
export function toPairs(points) {
  return (points || []).map((p) => (Array.isArray(p) ? p : [Number(p?.x) || 0, Number(p?.y) || 0]))
}

/** 계산용 [[x,y], …] → 저장용 [{x,y}, …] */
const toStored = (pairs) => pairs.map(([x, y]) => ({ x: round(x), y: round(y) }))

/** 그림 속 위치 말: 가로 왼쪽/가운데/오른쪽 × 세로 위/가운데/아래 (가운데·가운데 = 한가운데) */
export function placeOf([x, y]) {
  const col = x < 1 / 3 ? '왼쪽' : x < 2 / 3 ? '가운데' : '오른쪽'
  const row = y < 1 / 3 ? '위' : y < 2 / 3 ? '가운데' : '아래'
  if (col === '가운데' && row === '가운데') return '한가운데'
  return `${col} ${row}`
}

/** 다각형 넓이 (비율 좌표 → 그림 넓이 대비) */
export function polygonArea(points) {
  let a = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a) / 2
}

export function bboxOf(points) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** 다각형의 무게중심 (넓이가 거의 없으면 점들의 평균) */
export function centroidOf(points) {
  let a = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    const f = x1 * y2 - x2 * y1
    a += f
    cx += (x1 + x2) * f
    cy += (y1 + y2) * f
  }
  if (Math.abs(a) < 1e-9) {
    const n = points.length || 1
    return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n]
  }
  return [cx / (3 * a), cy / (3 * a)]
}

// ── 점 줄이기 (Ramer–Douglas–Peucker). aspect = 그림 폭/높이 (비율 좌표를 실제 모양대로 재기 위해)
function perpDist(p, a, b, aspect) {
  const px = p[0] * aspect
  const ax = a[0] * aspect
  const bx = b[0] * aspect
  const dx = bx - ax
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  if (len === 0) return Math.hypot(px - ax, p[1] - a[1])
  return Math.abs(dy * px - dx * p[1] + bx * a[1] - b[1] * ax) / len
}

function rdp(points, eps, aspect) {
  if (points.length < 3) return points
  let maxD = 0
  let idx = 0
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i], points[0], points[points.length - 1], aspect)
    if (d > maxD) {
      maxD = d
      idx = i
    }
  }
  if (maxD <= eps) return [points[0], points[points.length - 1]]
  const left = rdp(points.slice(0, idx + 1), eps, aspect)
  const right = rdp(points.slice(idx), eps, aspect)
  return [...left.slice(0, -1), ...right]
}

/** 점을 max개 이하로 줄임 (모양은 그대로, 허용 오차를 조금씩 키워 가며) */
export function simplify(points, max = MAX_POINTS, aspect = 1) {
  if (points.length <= max) return points
  let eps = 0.001
  let out = rdp(points, eps, aspect)
  while (out.length > max && eps < 1) {
    eps *= 1.5
    out = rdp(points, eps, aspect)
  }
  // 그래도 많으면(거의 일어나지 않음) 고르게 솎아 냄
  if (out.length > max) {
    const step = out.length / max
    out = Array.from({ length: max }, (_, i) => out[Math.floor(i * step)])
  }
  return out
}

/** 동그라미 꼭짓점 (반지름 r = 그림 폭 대비, 세로는 aspect로 맞춰 실제로 둥글게) */
function circlePoints([cx, cy], r, aspect) {
  const ry = r * aspect
  return Array.from({ length: CIRCLE_STEPS }, (_, i) => {
    const t = (i / CIRCLE_STEPS) * Math.PI * 2
    return [round(clamp01(cx + r * Math.cos(t))), round(clamp01(cy + ry * Math.sin(t)))]
  })
}

function finish(base) {
  const bbox = bboxOf(base.points).map(round)
  return {
    ...base,
    points: toStored(base.points),
    center: base.center.map(round),
    bbox,
    area: round(polygonArea(base.points)),
    place: placeOf(base.center),
  }
}

/** 작은 동그라미 표시 (톡 눌렀거나 아주 작게 그렸을 때, 예전 핀) */
export function circleMark({ id, center, aspect = 1, note = '', createdAt = 0 }) {
  const c = [clamp01(center[0]), clamp01(center[1])]
  return finish({ id, shape: 'circle', points: circlePoints(c, TAP_RADIUS, aspect), center: c, note, createdAt })
}

/**
 * 그린 선(비율 좌표 [[x,y], …])으로 표시 만들기: 시작점과 끝점을 이어 닫힌 모양(올가미)
 * 너무 작거나 톡 누른 것이면 그 자리에 작은 동그라미
 * @param aspect 그림 폭/높이
 */
export function buildMark({ id, points, aspect = 1, createdAt = 0 }) {
  const pts = toPairs(points).map(([x, y]) => [clamp01(x), clamp01(y)])
  if (!pts.length) return null
  const [x1, y1, x2, y2] = bboxOf(pts)
  // 가로는 그림 폭, 세로는 그림 높이 대비이므로 각각 2%와 비교
  const tiny = x2 - x1 < MIN_SIZE && y2 - y1 < MIN_SIZE
  // 거의 넓이가 없는 선(한 줄 긋기)도 그 가운데에 동그라미
  const flat = polygonArea(pts) < (MIN_SIZE * MIN_SIZE) / 2
  if (pts.length < 3 || tiny || flat) {
    return circleMark({ id, center: [(x1 + x2) / 2, (y1 + y2) / 2], aspect, createdAt })
  }
  const simple = simplify(pts, MAX_POINTS, aspect).map(([x, y]) => [round(x), round(y)])
  return finish({ id, shape: 'lasso', points: simple, center: centroidOf(simple), note: '', createdAt })
}

/** 예전 핀 → circle 표시 (메모·시각은 그대로) */
export function pinsToMarks(pins, aspect = 1) {
  return (pins || [])
    .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p, i) =>
      circleMark({
        id: p.id || `pin${i}`,
        center: [p.x, p.y],
        aspect,
        note: String(p.memo ?? ''),
        createdAt: p.at ?? 0,
      }),
    )
}

/** 세션의 표시 (새 세션은 marks, 예전 세션은 pins를 바꿔서) */
export function sessionMarks(session, aspect = 1) {
  if (Array.isArray(session?.marks)) return session.marks
  return pinsToMarks(session?.pins, aspect)
}

/** 메모를 적은 표시만 */
export function noteMarks(marks) {
  return (marks || []).filter((m) => m && String(m.note ?? '').trim())
}

/** 루미(서버)에 넘길 것: 메모와 위치 말만 (좌표 숫자는 넘기지 않음) */
export function marksForLumi(marks) {
  return noteMarks(marks).map((m) => ({ note: String(m.note).trim(), place: m.place || placeOf(m.center || [0.5, 0.5]) }))
}

/** 점이 표시 안에 있는지 (비율 좌표) */
export function containsPoint(mark, [x, y]) {
  const pts = toPairs(mark.points)
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** 그 자리에 있는 표시 (겹치면 가장 작은 것) */
export function markAt(marks, point) {
  return (
    (marks || [])
      .filter((m) => containsPoint(m, point))
      .sort((a, b) => (a.area ?? 0) - (b.area ?? 0))[0] ?? null
  )
}

/** 번호 동그라미 자리: 모양의 오른쪽 위 모서리 (그림 밖으로 나가지 않게) */
export function badgeSpot(mark) {
  const [, y1, x2] = mark.bbox || bboxOf(mark.points?.length ? toPairs(mark.points) : [[0.5, 0.5]])
  return [Math.min(0.97, Math.max(0.03, x2)), Math.min(0.97, Math.max(0.03, y1))]
}

/** SVG polygon points 문자열 (viewBox 0 0 1 1) */
export function svgPoints(points) {
  return toPairs(points).map(([x, y]) => `${x},${y}`).join(' ')
}
