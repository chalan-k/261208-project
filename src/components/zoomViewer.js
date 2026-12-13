// 그림 확대·이동 + 표시(학생이 둘러 그린 구역) 보기·그리기
// - 확대: + − 처음 크기 버튼, 두 손가락 핀치, 마우스 휠/트랙패드, 키보드(+ − 0)
// - 이동: 움직이기 모드에서 한 손가락·마우스 드래그, 키보드 화살표
// - 최대 6배 (화면에 꼭 맞춘 크기 기준)
// - 표시 좌표는 그림 원본 대비 비율(0~1) → 확대·화면 크기가 바뀌어도 제자리 (src/lib/marks.js)
// - 그리기(표시를 고칠 수 있을 때만):
//   · 그리기 모드: 한 손가락·펜·마우스로 드래그하면 선 → 손을 떼면 onDraw(비율 좌표 배열)
//   · 펜(pointerType "pen")은 움직이기 모드여도 바로 그리기
//   · 그리다가 두 번째 손가락이 닿으면 그리던 선은 버리고 확대/이동으로
//   · 톡 누르기도 onDraw([한 점]) → 받는 쪽이 작은 동그라미로 만듦
//   · 움직이기 모드에서 표시를 톡 누르면 onMarkTap(id)
// - 마우스·펜·터치는 Pointer Events 하나로 처리 (setPointerCapture, pointercancel = 선 버리기)
//   그림 영역은 CSS touch-action: none → 브라우저가 스크롤·확대로 가로채지 않음
// - 액자(setFrame): 그림 칸(.viewer)을 액자 안쪽에 그림 비율대로 딱 맞게 → 표시 그리기·좌표는 .viewer 기준이라 액자 두께는 저절로 빠짐
//   액자 모양은 theme.css .frame--*, 고르기는 src/lib/frame.js pickFrame. 액자 아래에 미술관 이름표

import { esc } from '../lib/dom.js'
import { markAt } from '../lib/marks.js'
import { marksLayerInner } from './markLayer.js'

const MAX_ZOOM = 6
const STEP = 1.5
const TAP_SLOP = 8 // 이만큼 움직이면 탭이 아니라 드래그
const DRAW_STEP = 2 // 선을 그릴 때 이만큼(px) 움직여야 점을 더함

export function createZoomViewer(container, { src, fallbackSrc, alt, onZoomIn, onDraw, onMarkTap }) {
  container.innerHTML = `
    <div class="frame-stage is-plain">
      <div class="frame">
        <span class="frame__hang" hidden></span>
        <div class="frame__inner">
          <div class="viewer" tabindex="0" role="group"
               aria-label="${esc(alt)}. 화살표 키로 움직이고, 더하기·빼기 키로 크기를 바꿔요.">
            <img class="viewer__img" alt="${esc(alt)}" draggable="false">
            <div class="viewer__marks"></div>
            <div class="viewer__status" role="status">그림을 불러오는 중이에요…</div>
          </div>
        </div>
      </div>
      <p class="museum-label" hidden></p>
    </div>
    <div class="viewer__toolbar">
      <div class="viewer__tools viewer__tools--left"></div>
      <div class="viewer__tools viewer__tools--right">
        <button type="button" class="btn tool-btn" data-act="in" aria-label="크게 보기">+</button>
        <button type="button" class="btn tool-btn" data-act="out" aria-label="작게 보기">−</button>
        <button type="button" class="btn tool-btn tool-btn--text" data-act="fit">처음 크기</button>
      </div>
    </div>`

  const viewer = container.querySelector('.viewer')
  const stage = container.querySelector('.frame-stage')
  const frame = container.querySelector('.frame')
  const hang = container.querySelector('.frame__hang')
  const label = container.querySelector('.museum-label')
  let frameKind = null
  const img = container.querySelector('.viewer__img')
  const markLayer = container.querySelector('.viewer__marks')
  const status = container.querySelector('.viewer__status')
  const toolsLeft = container.querySelector('.viewer__tools--left')
  const toolsRight = container.querySelector('.viewer__tools--right')

  let W = 0 // 그림 원본 크기
  let H = 0
  let fit = 1 // 화면에 꼭 맞는 배율
  let s = 1 // 지금 배율 (원본 px → 화면 px)
  let tx = 0 // 그림 왼쪽 위 위치
  let ty = 0
  let marks = []
  let mode = 'move' // 'move' | 'draw'
  let editable = false
  let selectedId = null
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
    layoutFrame()
    homeView()
    renderMarks()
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
  const aspect = () => (W && H ? W / H : 1)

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
    positionMarks()
  }

  function fitView() {
    if (!W) return
    computeFit()
    s = fit
    viewer.dataset.size = `${viewer.clientWidth}x${viewer.clientHeight}`
    apply()
  }

  // 처음 화면: 포커스 영역이 꽉 차게 확대(최대 MAX_ZOOM배), 없으면 전체
  let startRegion = null
  function homeView() {
    if (!W || !startRegion) return fitView()
    computeFit()
    const { cw, ch } = size()
    const r = startRegion
    s = Math.min(fit * MAX_ZOOM, Math.max(fit, Math.min(cw / (r.w * W), ch / (r.h * H))))
    tx = cw / 2 - (r.x + r.w / 2) * W * s
    ty = ch / 2 - (r.y + r.h / 2) * H * s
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

  // 화면 위치 → 그림 비율
  const rawRatio = ({ x, y }) => [(x - tx) / (W * s), (y - ty) / (H * s)]
  const inside = ([rx, ry]) => rx >= 0 && rx <= 1 && ry >= 0 && ry <= 1
  const clamp01 = (v) => Math.min(1, Math.max(0, v))

  // ── 표시 층: 그림이 그려진 자리(화면 px)에 딱 맞게 → 안쪽 SVG는 비율 좌표
  function renderMarks() {
    markLayer.innerHTML = marksLayerInner(marks, { aspect: aspect(), selectedId, interactive: editable })
    positionMarks()
  }

  function positionMarks() {
    markLayer.style.transform = `translate(${tx}px, ${ty}px)`
    markLayer.style.width = `${W * s}px`
    markLayer.style.height = `${H * s}px`
  }

  const liveLine = () => markLayer.querySelector('.mark-live')
  function drawLive(points) {
    const line = liveLine()
    if (line) line.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '))
  }

  markLayer.addEventListener('click', (e) => {
    const el = e.target.closest('button[data-mark]')
    if (el) onMarkTap?.(el.dataset.mark)
  })
  // 번호를 누를 때 그림이 끌리거나 선이 그려지지 않게
  markLayer.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button[data-mark]')) e.stopPropagation()
  })

  // ── 포인터: 그리기, 드래그 이동, 핀치 확대
  const pointers = new Map() // pointerId → { x, y, type }
  let gesture = null

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const isDrawPointer = (e) => editable && W && (mode === 'draw' || e.pointerType === 'pen')

  function startPinch() {
    const pts = [...pointers.values()]
    gesture = { type: 'pinch', dist: dist(pts[0], pts[1]), mid: mid(pts[0], pts[1]), startScale: s, counted: false }
  }

  function cancelStroke() {
    if (gesture?.type === 'draw') drawLive([])
  }

  viewer.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target.closest('.viewer__status')) return
    // 펜으로 그리는 중에 손바닥(터치)이 닿으면 무시
    if (gesture?.type === 'draw' && gesture.pointerType === 'pen' && e.pointerType === 'touch') return
    try {
      viewer.setPointerCapture(e.pointerId)
    } catch {}
    const p = localPoint(e)
    pointers.set(e.pointerId, p)

    if (pointers.size === 1) {
      if (isDrawPointer(e)) {
        const r = rawRatio(p)
        gesture = {
          type: 'draw', pointerId: e.pointerId, pointerType: e.pointerType,
          points: [[clamp01(r[0]), clamp01(r[1])]], last: p, startedInside: inside(r),
        }
        drawLive(gesture.points)
      } else {
        gesture = { type: 'pan', start: p, last: p, moved: false }
      }
    } else if (pointers.size === 2) {
      // 두 번째 손가락: 그리던 선은 버리고 확대/이동
      cancelStroke()
      startPinch()
    }
  })

  viewer.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return
    const p = localPoint(e)
    pointers.set(e.pointerId, p)

    if (gesture.type === 'draw') {
      if (e.pointerId !== gesture.pointerId) return
      // 빠르게 그릴 때 사이 점들도 (지원하는 브라우저만)
      const samples = e.getCoalescedEvents?.() ?? []
      for (const ev of samples.length ? samples : [e]) {
        const q = localPoint(ev)
        if (dist(q, gesture.last) < DRAW_STEP) continue
        const r = rawRatio(q)
        gesture.points.push([clamp01(r[0]), clamp01(r[1])])
        gesture.last = q
      }
      drawLive(gesture.points)
      return
    }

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
      const q = pts[0]
      if (!gesture.moved && dist(q, gesture.start) > TAP_SLOP) gesture.moved = true
      if (gesture.moved) {
        tx += q.x - gesture.last.x
        ty += q.y - gesture.last.y
        apply()
      }
      gesture.last = q
    }
  })

  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return
    const point = pointers.get(e.pointerId)
    const g = gesture
    pointers.delete(e.pointerId)

    if (g?.type === 'draw' && e.pointerId === g.pointerId) {
      gesture = null
      const pts = g.points
      drawLive([])
      // pointercancel(브라우저가 가로챔)이면 선을 버림. 그림 밖에서 톡 누른 것도 버림
      if (e.type === 'pointerup' && (pts.length > 1 || g.startedInside)) onDraw?.(pts)
      return
    }

    const wasTap = e.type === 'pointerup' && g?.type === 'pan' && !g.moved && pointers.size === 0
    if (wasTap && editable && W) {
      // 움직이기 모드에서 표시를 톡 누르면 그 표시 고르기
      const r = rawRatio(point)
      const hit = inside(r) ? markAt(marks, r) : null
      if (hit) onMarkTap?.(hit.id)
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
      if (gesture?.type === 'draw') return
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
        // 그리기 모드에서 Enter: 화면 가운데에 작은 동그라미 표시
        if (!editable || mode !== 'draw' || !W) return
        const { cw, ch } = size()
        const r = rawRatio({ x: cw / 2, y: ch / 2 })
        if (inside(r)) onDraw?.([r])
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

  // ── 액자: 그림 칸 크기를 그림 비율에 맞춤 (자리 = 무대 - 액자 두께 - 이름표)
  function layoutFrame() {
    if (!frameKind) {
      viewer.style.width = ''
      viewer.style.height = ''
      return
    }
    const sw = stage.clientWidth
    const sh = stage.clientHeight
    if (!sw || !sh) return
    const decorW = frame.offsetWidth - viewer.offsetWidth
    const decorH = frame.offsetHeight - viewer.offsetHeight
    const labelH = label.hidden ? 0 : label.offsetHeight + 14
    const extra = frameKind === 'scroll' ? 56 : 24 // 족자 걸이 끈·막대, 그림자 여유
    const maxW = Math.max(80, sw - decorW - 24)
    const maxH = Math.max(80, sh - decorH - labelH - extra)
    let w = maxW
    let h = maxH
    if (W && H) {
      const k = Math.min(maxW / W, maxH / H)
      w = Math.floor(W * k)
      h = Math.floor(H * k)
    }
    viewer.style.width = `${w}px`
    viewer.style.height = `${h}px`
  }
  const stageRo = new ResizeObserver(() => layoutFrame())
  stageRo.observe(stage)

  return {
    toolsLeft,
    toolsRight,
    /** 그림 폭/높이 (그림을 불러오기 전에는 1) */
    aspect,
    setMarks(next) {
      marks = next || []
      renderMarks()
    },
    setMarksEditable(on) {
      editable = on
      if (!on) setModeInner('move')
      renderMarks()
    },
    setSelectedMark(id) {
      selectedId = id
      renderMarks()
    },
    setMode(next) {
      setModeInner(next)
    },
    /**
     * 액자 씌우기 / 벗기기
     * @param kind 'scroll' | 'lightwood' | 'gold' | 'wood' | 'thin' | null(액자 없음)
     * @param plate 이름표 { title, who } (없으면 이름표 숨김)
     */
    setFrame(kind, plate = null) {
      frameKind = kind || null
      stage.classList.toggle('is-plain', !frameKind)
      frame.className = `frame${frameKind ? ` frame--${frameKind}` : ''}`
      hang.hidden = frameKind !== 'scroll'
      label.hidden = !frameKind || !plate
      label.innerHTML = plate
        ? `<span class="museum-label__title">${esc(plate.title)}</span><span class="museum-label__who">${esc(plate.who ?? '')}</span>`
        : ''
      layoutFrame()
      requestAnimationFrame(() => {
        layoutFrame()
        homeView()
      })
    },
    /** 처음 화면에 확대해 보여 줄 영역 (0~1 비율, null = 전체). setFrame 전에 부르면 그때 적용 */
    setStartRegion(region) {
      startRegion = region || null
    },
    fit: fitView,
    destroy() {
      ro.disconnect()
      stageRo.disconnect()
      container.innerHTML = ''
    },
  }

  function setModeInner(next) {
    cancelStroke()
    if (gesture?.type === 'draw') gesture = null
    mode = next === 'draw' ? 'draw' : 'move'
    viewer.classList.toggle('is-draw-mode', mode === 'draw')
  }
}
