// 작품 포커스(보이는 영역) 도우미 — 학생 카드, 교사 미리보기, ② 자세히 보기 처음 화면이 같은 계산을 씀
// - artworks.focus { x, y, w, h } (그림 원본 대비 0~1 비율): 교사가 편집 서랍 [포커스 정하기]로 그린 네모. null/없음 = 자동
// - 예전 칸 artworks.cardCrop도 읽음 (focus가 없을 때). 자동 = 가운데 DEFAULT_CROP

export const DEFAULT_CROP = { x: 0.35, y: 0.35, w: 0.3, h: 0.3 }

/** 비율 영역이 0~1 안에 들어오고 너무 작지 않게 */
export function normalizeCrop(c) {
  if (!c) return { ...DEFAULT_CROP }
  const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0))
  const x = clamp(c.x)
  const y = clamp(c.y)
  const w = Math.max(0.02, Math.min(1 - x, clamp(c.w)))
  const h = Math.max(0.02, Math.min(1 - y, clamp(c.h)))
  return { x: round(x), y: round(y), w: round(w), h: round(h) }
}

const round = (v) => Math.round(v * 1000) / 1000

export const sameCrop = (a, b) => !!a && !!b && ['x', 'y', 'w', 'h'].every((k) => Math.abs(Number(a[k]) - b[k]) < 0.0005)

/** 교사가 포커스를 정하지 않았는지 (focus 없음 + 예전 cardCrop도 없거나 처음 값) */
export const isAutoFocus = (a) => !a?.focus && (!a?.cardCrop || sameCrop(a.cardCrop, DEFAULT_CROP))

/** 작품의 포커스 (focus → 예전 cardCrop → 자동 가운데) */
export const focusOf = (a) => normalizeCrop(a?.focus ?? a?.cardCrop)

/**
 * 상자(box)에 그림(img)을 놓되 포커스 영역(crop)이 다 보이게(남는 칸은 주변 그림으로 채움).
 * 그림이 상자를 늘 꽉 채우도록 크기·위치를 맞춤. img는 상자 안에서 position:absolute
 */
export function fitCrop(box, img, crop) {
  const cw = box.clientWidth
  const ch = box.clientHeight
  const W = img.naturalWidth
  const H = img.naturalHeight
  if (!W || !cw || !ch || !crop) return
  const cover = Math.max(cw / W, ch / H) // 상자를 빈칸 없이 채우는 가장 작은 배율
  const k = Math.max(cover, Math.min(cw / (crop.w * W), ch / (crop.h * H)))
  const clamp = (v, min) => Math.min(0, Math.max(min, v))
  const left = clamp(cw / 2 - (crop.x + crop.w / 2) * W * k, cw - W * k)
  const top = clamp(ch / 2 - (crop.y + crop.h / 2) * H * k, ch - H * k)
  img.style.width = `${W * k}px`
  img.style.height = `${H * k}px`
  img.style.transform = `translate(${left}px, ${top}px)`
}
