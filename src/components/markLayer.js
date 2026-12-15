// 그림 위에 학생 "표시"를 겹쳐 그리기
// - SVG 하나(viewBox 0 0 1 1, preserveAspectRatio none)를 실제 그림이 그려진 자리에 겹침 → 비율 좌표 그대로
// - 선 굵기는 vector-effect="non-scaling-stroke"로 화면 px 그대로 (확대해도 2px)
// - 번호 동그라미는 HTML(%)로 → 찌그러지지 않음
// 쓰는 곳: 확대 보기(zoomViewer), 반 갤러리 카드, 나의 갤러리, 교사 학생 기록 보기
import { esc } from '../lib/dom.js'
import { imgAttrs } from '../lib/image.js'
import { svgPoints, badgeSpot } from '../lib/marks.js'

/**
 * 표시 층 안쪽 HTML
 * @param marks 표시 배열
 * @param opts.aspect 그림 폭/높이 (circle을 둥글게)
 * @param opts.selectedId 강조할 표시
 * @param opts.interactive 번호를 버튼으로 (② 자세히 보기)
 * @param opts.thin 얇은 테두리만 (작은 그림)
 */
export function marksLayerInner(marks, { aspect = 1, selectedId = null, interactive = false, thin = false } = {}) {
  const shapes = (marks || [])
    .map((m) => {
      const sel = m.id === selectedId ? ' is-selected' : ''
      if (m.shape === 'circle' && m.center && m.bbox) {
        // 가로 반지름 = 가운데에서 bbox 끝까지 (가장자리에서 잘린 쪽은 짧으므로 먼 쪽), 세로 = 가로 × 폭/높이 → 늘 둥글게
        const r = Math.max(0.004, m.center[0] - m.bbox[0], m.bbox[2] - m.center[0])
        const shape = (cls) =>
          `<ellipse class="${cls}${sel}" cx="${m.center[0]}" cy="${m.center[1]}" rx="${r}" ry="${r * aspect}" vector-effect="non-scaling-stroke"/>`
        return shape('mark-halo') + shape('mark-shape')
      }
      const pts = svgPoints(m.points)
      return (
        `<polygon class="mark-halo${sel}" points="${pts}" vector-effect="non-scaling-stroke"/>` +
        `<polygon class="mark-shape${sel}" points="${pts}" vector-effect="non-scaling-stroke"/>`
      )
    })
    .join('')
  const badges = (marks || [])
    .map((m, i) => {
      const [x, y] = badgeSpot(m)
      const label = `표시 ${i + 1}${m.place ? ` (${m.place})` : ''}: ${String(m.note ?? '').trim() || '아직 메모 없음'}`
      const cls = `mark-num${m.id === selectedId ? ' is-selected' : ''}${String(m.note ?? '').trim() ? '' : ' is-empty'}`
      const style = `left:${x * 100}%;top:${y * 100}%`
      return interactive
        ? `<button type="button" class="${cls}" style="${style}" data-mark="${esc(m.id)}" aria-label="${esc(label)}">${i + 1}</button>`
        : `<span class="${cls}" style="${style}" title="${esc(label)}">${i + 1}</span>`
    })
    .join('')
  return `<svg class="marks-svg${thin ? ' marks-svg--thin' : ''}" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">${shapes}<polyline class="mark-live" points=""/></svg>${badges}`
}

// ══ 고정 칸 안의 그림(작은 카드·목록) ══
// <div class="marked 칸클래스"><img class="marked__img"><div class="mark-layer"></div></div>
// object-fit: contain으로 그림이 줄어든 곳에서도 실제 그림이 그려진 자리에만 겹치도록 위치를 계산함

/** 표시를 겹친 그림 HTML (bindMarkedImages(root)로 위치를 맞춤) */
export function markedImageHtml({ src, fallback = '', title = '', alt = '', marks = [], className = '', loading = 'lazy', natural = false }) {
  const data = (marks || []).map(({ id, shape, points, center, bbox, place, note }) => ({ id, shape, points, center, bbox, place, note }))
  return `<div class="marked ${natural ? 'marked--natural ' : ''}${className}">
    <img class="marked__img" ${imgAttrs({ src, fallback, title: title || alt, lazy: loading === 'lazy' })} alt="${esc(alt)}">
    ${data.length ? `<div class="mark-layer" data-marks="${esc(JSON.stringify(data))}" hidden></div>` : ''}
  </div>`
}

const ro = typeof ResizeObserver !== 'undefined'
  ? new ResizeObserver((entries) => {
      for (const { target } of entries) {
        if (!target.isConnected) ro.unobserve(target)
        else placeLayer(target.closest('.marked'))
      }
    })
  : null

/** object-fit: contain 그림이 칸 안에 실제로 그려진 자리 */
function placeLayer(box) {
  const img = box?.querySelector('.marked__img')
  const layer = box?.querySelector('.mark-layer')
  if (!img || !layer || !img.naturalWidth) return
  const cw = img.clientWidth
  const ch = img.clientHeight
  if (!cw || !ch) return
  const cs = getComputedStyle(img)
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
  const iw = cw - padX
  const ih = ch - padY
  const k = Math.min(iw / img.naturalWidth, ih / img.naturalHeight)
  const w = img.naturalWidth * k
  const h = img.naturalHeight * k
  layer.style.left = `${img.offsetLeft + img.clientLeft + parseFloat(cs.paddingLeft) + (iw - w) / 2}px`
  layer.style.top = `${img.offsetTop + img.clientTop + parseFloat(cs.paddingTop) + (ih - h) / 2}px`
  layer.style.width = `${w}px`
  layer.style.height = `${h}px`
  if (!layer.dataset.drawn) {
    let marks = []
    try {
      marks = JSON.parse(layer.dataset.marks || '[]')
    } catch {}
    layer.innerHTML = marksLayerInner(marks, { aspect: img.naturalWidth / img.naturalHeight, thin: true })
    layer.dataset.drawn = '1'
  }
  layer.hidden = false
}

/** root 안의 표시 그림을 모두 맞춤 (새로 그린 뒤 한 번 부르면 됨) */
export function bindMarkedImages(root = document) {
  for (const box of root.querySelectorAll('.marked')) {
    if (box.dataset.bound) continue
    box.dataset.bound = '1'
    const img = box.querySelector('.marked__img')
    if (!box.querySelector('.mark-layer')) continue
    const go = () => placeLayer(box)
    if (img.complete && img.naturalWidth) go()
    img.addEventListener('load', go)
    ro?.observe(img)
  }
}
