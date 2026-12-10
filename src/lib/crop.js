// 카드용 부분 영역(cardCrop) 도우미 — 학생 카드와 교사 미리보기가 같은 계산을 씀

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

/** 상자(box)를 꽉 채우도록 그림(img)의 crop 영역을 확대해 배치. img는 상자 안에서 position:absolute */
export function fitCrop(box, img, crop) {
  const cw = box.clientWidth
  const ch = box.clientHeight
  const W = img.naturalWidth
  const H = img.naturalHeight
  if (!W || !cw || !ch || !crop) return
  const k = Math.max(cw / (crop.w * W), ch / (crop.h * H))
  const left = cw / 2 - (crop.x + crop.w / 2) * W * k
  const top = ch / 2 - (crop.y + crop.h / 2) * H * k
  img.style.width = `${W * k}px`
  img.style.height = `${H * k}px`
  img.style.transform = `translate(${left}px, ${top}px)`
}
