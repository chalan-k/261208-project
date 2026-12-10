// 그림 확대·이동 + 단서 핀 보기
// - 확대: + − 맞춤 버튼, 두 손가락 핀치, 마우스 휠/트랙패드, 키보드(+ − 0)
// - 이동: 한 손가락·마우스 드래그, 키보드 화살표
// - 최대 6배 (화면에 꼭 맞춘 크기 기준)
// - 핀 좌표는 그림 원본 대비 비율(0~1) → 확대해도 제자리
// - 핀 꽂기 모드: 그림을 탭(드래그 아님)하면 onPlace({ x, y }) 호출

import { esc } from '../lib/dom.js'

const MAX_ZOOM = 6
const STEP = 1.5
const TAP_SLOP = 8 // 이만큼 움직이면 탭이 아니라 드래그

export function createZoomViewer(container, { src, fallbackSrc, alt, onZoomIn, onPlace, onPinTap }) {
  container.innerHTML = `
    <div class="viewer" tabindex="0" role="group"
         aria-label="${esc(alt)}. 화살표 키로 움직이고, 더하기·빼기 키로 크기를 바꿔요.">
      <img class="viewer__img" alt="${esc(alt)}" draggable="false">
      <div class="viewer__pins"></div>
      <div class="viewer__status" role="status">그림을 불러오는 중이에요…</div>
    </div>
    <div class="viewer__tools viewer__tools--left"></div>
    <div class="viewer__tools viewer__tools--right">
      <button type="button" class="btn tool-btn" data-act="out" aria-label="작게 보기">−</button>
      <button type="button" class="btn tool-btn" data-act="fit">맞춤</button>
      <button type="button" class="btn tool-btn" data-act="in" aria-label="크게 보기">+</button>
    </div>`

  const viewer = container.querySelector('.viewer')
  const img = container.querySelector('.viewer__img')
  const pinLayer = container.querySelector('.viewer__pins')
  const status = container.querySelector('.viewer__status')
  const toolsLeft = container.querySelector('.viewer__tools--left')
  const toolsRight = container.querySelector('.viewer__tools--right')

  let W = 0 // 그림 원본 크기
  let H = 0
  let fit = 1 // 화면에 꼭 맞는 배율
  let s = 1 // 지금 배율 (원본 px → 화면 px)
  let tx = 0 // 그림 왼쪽 위 위치
  let ty = 0
  let pins = []
  let pinMode = false
  let pinsEditable = false
  let selectedPinId = null
  let lastZoomCount = 0

  // ── 그림 불러오기
  let triedFallback = false
  img.addEventListener('load', () => {
    W = img.naturalWidth
    H = img.naturalHeight
    img.style.width = `${W}px`
    img.style.height = `${H}px`
    status.hidden = true
    viewer.classList.add('is-ready')
    fitView()
  })
  img.addEventListener('error', () => {
    if (fallbackSrc && !triedFallback) {
      triedFallback = true
      img.src = fallbackSrc
      return
    }
    status.hidden = false
    status.innerHTML = `그림을 불러오지 못했어요. <button type="button" class="btn btn--secondary" data-act="retry">다시 불러오기</button>`
  })
  img.src = src

  // ── 위치 계산
  const size = () => ({ cw: viewer.clientWidth, ch: viewer.clientHeight })

  function computeFit() {
    const { cw, ch } = size()
    fit = W && cw ? Math.min(cw / W, ch / H) : 1
  }

  function clamp() {
    const { cw, ch } = size()
    const iw = W * s
    const ih = H * s
    tx = iw <= cw ? (cw - iw) / 2 : Math.min(0, Math.max(cw - iw, tx))
    ty = ih <= ch ? (ch - ih) / 2 : Math.min(0, Math.max(ch - ih, ty))
  }

  function apply() {
    clamp()
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`
    positionPins()
  }

  function fitView() {
    if (!W) return
    computeFit()
    s = fit
    viewer.dataset.size = `${viewer.clientWidth}x${viewer.clientHeight}`
    apply()
  }

  function zoomAt(next, px, py) {
    if (!W) return
    const target = Math.min(fit * MAX_ZOOM, Math.max(fit, next))
    tx = px - (px - tx) * (target / s)
    ty = py - (py - ty) * (target / s)
    s = target
    apply()
  }

  // 확대 횟수: 버튼 한 번, 또는 핀치·휠 한 동작(0.6초 안의 연속)을 1번으로
  function countZoomIn() {
    const t = Date.now()
    if (t - lastZoomCount > 600) onZoomIn?.()
    lastZoomCount = t
  }

  // 버튼·키보드: 누를 때마다 1번씩 셈
  function zoomBy(factor) {
    const { cw, ch } = size()
    const before = s
    zoomAt(s * factor, cw / 2, ch / 2)
    if (s > before) {
      onZoomIn?.()
      lastZoomCount = Date.now()
    }
  }

  function localPoint(e) {
    const r = viewer.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // 화면 위치 → 그림 비율 (그림 밖이면 null)
  function toRatio({ x, y }) {
    if (!W) return null
    const rx = (x - tx) / (W * s)
    const ry = (y - ty) / (H * s)
    return rx >= 0 && rx <= 1 && ry >= 0 && ry <= 1 ? { x: rx, y: ry } : null
  }

  // ── 핀
  function renderPins() {
    pinLayer.innerHTML = pins
      .map((p, i) => {
        const label = p.memo ? `핀 ${i + 1}: ${p.memo}` : `핀 ${i + 1}: 아직 메모 없음`
        const cls = ['pin', p.memo ? '' : 'pin--empty', p.id === selectedPinId ? 'is-selected' : ''].join(' ')
        return pinsEditable
          ? `<button type="button" class="${cls}" data-pin="${esc(p.id)}" aria-label="${esc(label)}"><span>${i + 1}</span></button>`
          : `<span class="${cls}" data-pin="${esc(p.id)}" title="${esc(label)}"><span>${i + 1}</span></span>`
      })
      .join('')
    positionPins()
  }

  function positionPins() {
    for (const el of pinLayer.children) {
      const p = pins.find((q) => q.id === el.dataset.pin)
      if (!p) continue
      el.style.transform = `translate(${tx + p.x * W * s}px, ${ty + p.y * H * s}px) translate(-50%, -50%)`
    }
  }

  pinLayer.addEventListener('click', (e) => {
    const el = e.target.closest('button[data-pin]')
    if (el) onPinTap?.(el.dataset.pin)
  })
  // 핀을 누를 때 그림이 끌리지 않게
  pinLayer.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-pin]') && pinsEditable) e.stopPropagation()
  })

  // ── 포인터: 드래그 이동, 핀치 확대, 탭으로 핀 꽂기
  const pointers = new Map()
  let gesture = null

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

  viewer.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return
    viewer.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, localPoint(e))
    const pts = [...pointers.values()]
    if (pts.length === 1) {
      gesture = { type: 'pan', start: pts[0], last: pts[0], moved: false }
    } else if (pts.length === 2) {
      gesture = { type: 'pinch', dist: dist(pts[0], pts[1]), mid: mid(pts[0], pts[1]), startScale: s, counted: false }
    }
  })

  viewer.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return
    pointers.set(e.pointerId, localPoint(e))
    const pts = [...pointers.values()]

    if (gesture.type === 'pinch' && pts.length >= 2) {
      const d = dist(pts[0], pts[1])
      const m = mid(pts[0], pts[1])
      tx += m.x - gesture.mid.x
      ty += m.y - gesture.mid.y
      if (gesture.dist > 0) zoomAt(s * (d / gesture.dist), m.x, m.y)
      else apply()
      gesture.dist = d
      gesture.mid = m
      if (!gesture.counted && s > gesture.startScale * 1.05) {
        gesture.counted = true
        countZoomIn()
      }
    } else if (gesture.type === 'pan') {
      const p = pts[0]
      if (!gesture.moved && dist(p, gesture.start) > TAP_SLOP) gesture.moved = true
      if (gesture.moved) {
        tx += p.x - gesture.last.x
        ty += p.y - gesture.last.y
        apply()
      }
      gesture.last = p
    }
  })

  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return
    const wasTap = e.type === 'pointerup' && gesture?.type === 'pan' && !gesture.moved && pointers.size === 1
    const point = pointers.get(e.pointerId)
    pointers.delete(e.pointerId)

    if (wasTap && pinMode) {
      const ratio = toRatio(point)
      if (ratio) onPlace?.(ratio)
    }
    // 두 손가락 중 하나를 떼면 남은 손가락으로 이어서 이동 (탭으로 치지 않음)
    const rest = [...pointers.values()]
    gesture = rest.length === 1 ? { type: 'pan', start: rest[0], last: rest[0], moved: true } : null
  }
  viewer.addEventListener('pointerup', endPointer)
  viewer.addEventListener('pointercancel', endPointer)

  // 휠·트랙패드 (트랙패드 두 손가락 벌리기는 ctrlKey가 붙은 휠로 들어옴)
  viewer.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const k = e.ctrlKey ? 0.01 : 0.0015
      const factor = Math.exp(-e.deltaY * k)
      const p = localPoint(e)
      zoomAt(s * factor, p.x, p.y)
      if (factor > 1) countZoomIn()
    },
    { passive: false },
  )

  // 키보드
  viewer.addEventListener('keydown', (e) => {
    const move = 60
    const keys = {
      ArrowLeft: () => { tx += move; apply() },
      ArrowRight: () => { tx -= move; apply() },
      ArrowUp: () => { ty += move; apply() },
      ArrowDown: () => { ty -= move; apply() },
      '+': () => zoomBy(STEP),
      '=': () => zoomBy(STEP),
      '-': () => zoomBy(1 / STEP),
      0: () => fitView(),
      Enter: () => {
        // 핀 꽂기 모드에서 Enter: 화면 가운데에 핀
        if (!pinMode) return
        const { cw, ch } = size()
        const ratio = toRatio({ x: cw / 2, y: ch / 2 })
        if (ratio) onPlace?.(ratio)
      },
    }
    const fn = keys[e.key]
    if (fn) {
      e.preventDefault()
      fn()
    }
  })

  // 버튼 (container는 다음 그림에도 쓰이므로 안쪽 요소에만 이벤트를 붙임)
  toolsRight.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'in') zoomBy(STEP)
    else if (act === 'out') zoomBy(1 / STEP)
    else if (act === 'fit') fitView()
  })
  status.addEventListener('click', (e) => {
    if (!e.target.closest('[data-act="retry"]')) return
    triedFallback = false
    status.textContent = '그림을 불러오는 중이에요…'
    img.src = `${src}${src.includes('?') ? '&' : '?'}retry=${Date.now()}`
  })
  // 상태 안내를 누르는 동안 그림이 끌리지 않게
  status.addEventListener('pointerdown', (e) => e.stopPropagation())

  // 화면 크기가 바뀌면 같은 곳을 같은 배율로 보이게
  const ro = new ResizeObserver(() => {
    if (!W) return
    const [pw, ph] = (viewer.dataset.size || '0x0').split('x').map(Number)
    if (!pw || !ph) return fitView()
    const rel = s / fit
    const { cw, ch } = size()
    const cx = (pw / 2 - tx) / (W * s)
    const cy = (ph / 2 - ty) / (H * s)
    computeFit()
    s = fit * rel
    tx = cw / 2 - cx * W * s
    ty = ch / 2 - cy * H * s
    viewer.dataset.size = `${cw}x${ch}`
    apply()
  })
  ro.observe(viewer)
  viewer.dataset.size = `${viewer.clientWidth}x${viewer.clientHeight}`

  return {
    toolsLeft,
    toolsRight,
    setPins(next) {
      pins = next
      renderPins()
    },
    setPinsEditable(on) {
      pinsEditable = on
      renderPins()
    },
    setSelectedPin(id) {
      selectedPinId = id
      renderPins()
    },
    setPinMode(on) {
      pinMode = on
      viewer.classList.toggle('is-pin-mode', on)
    },
    fit: fitView,
    destroy() {
      ro.disconnect()
      container.innerHTML = ''
    },
  }
}
