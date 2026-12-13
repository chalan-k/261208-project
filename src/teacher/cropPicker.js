// [포커스 정하기]: 미리보기 그림 위에서 네모를 끌어 그리기(마우스·터치)
// → focus { x, y, w, h } (그림 원본 대비 0~1 비율), 옆에 학생 카드 모양 미리보기
// [자동으로 되돌리기] → isAuto() = true (저장할 때 focus = null)
// 키보드: 사각형에 초점을 두고 화살표(이동), Shift+화살표(크기)
import { fitCrop, normalizeCrop, DEFAULT_CROP } from '../lib/crop.js'
import { sizedImage } from '../lib/image.js'

const MIN_SIZE = 0.05 // 이보다 작게 그리면 무시 (실수로 탭한 경우)

export function createCropPicker(container, { onChange } = {}) {
  container.innerHTML = `
    <div class="crop__head">
      <p class="crop__title">포커스 정하기 <span class="crop__state" data-state></span></p>
    </div>
    <div class="crop">
      <div class="crop__stage" data-stage hidden>
        <img class="crop__img" alt="작품 미리보기" draggable="false">
        <div class="crop__shade" aria-hidden="true"></div>
        <div class="crop__rect" tabindex="0" role="group"
             aria-label="카드에 보일 부분. 화살표로 옮기고, Shift와 화살표로 크기를 바꿔요."></div>
      </div>
      <p class="crop__empty" data-empty>이미지 URL을 넣으면 여기에 그림이 보여요.</p>
      <div class="crop__side">
        <p class="crop__label">학생 카드 미리보기</p>
        <div class="crop__card"><img alt="" draggable="false"></div>
        <button type="button" class="btn btn--small" data-reset>자동으로 되돌리기</button>
      </div>
    </div>
    <p class="help">그림 위를 끌어서(손가락도 돼요) 포커스를 네모로 그려 주세요. 학생 카드에는 이 부분이 다 보이고, ② 자세히 보기는 이 부분을 확대한 채로 시작해요.</p>`

  const stage = container.querySelector('[data-stage]')
  const empty = container.querySelector('[data-empty]')
  const img = container.querySelector('.crop__img')
  const rect = container.querySelector('.crop__rect')
  const shade = container.querySelector('.crop__shade')
  const card = container.querySelector('.crop__card')
  const cardImg = card.querySelector('img')

  let crop = { ...DEFAULT_CROP }
  let auto = true
  let drag = null
  const state = container.querySelector('[data-state]')

  function draw() {
    state.textContent = auto ? '(자동: 가운데)' : '(선생님이 정함)'
    container.classList.toggle('is-auto', auto)
    const pct = (v) => `${v * 100}%`
    rect.style.left = pct(crop.x)
    rect.style.top = pct(crop.y)
    rect.style.width = pct(crop.w)
    rect.style.height = pct(crop.h)
    // 바깥을 어둡게: 사각형 자리만 뚫린 테두리 그림자
    shade.style.clipPath = `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0,
      ${pct(crop.x)} ${pct(crop.y)}, ${pct(crop.x)} ${pct(crop.y + crop.h)},
      ${pct(crop.x + crop.w)} ${pct(crop.y + crop.h)}, ${pct(crop.x + crop.w)} ${pct(crop.y)}, ${pct(crop.x)} ${pct(crop.y)})`
    if (cardImg.complete && cardImg.naturalWidth) fitCrop(card, cardImg, crop)
  }

  function set(next, notify = true) {
    crop = normalizeCrop(next)
    if (notify) auto = false // 그리거나 옮기면 선생님이 정한 포커스
    draw()
    if (notify) onChange?.(crop)
  }

  // 그림 위 위치 → 비율
  function toRatio(e) {
    const r = img.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    stage.setPointerCapture(e.pointerId)
    const p = toRatio(e)
    // 사각형 안을 누르면 옮기기, 밖을 누르면 새로 그리기
    const inside = p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + crop.h
    drag = inside ? { mode: 'move', start: p, from: { ...crop } } : { mode: 'draw', start: p, prev: { ...crop } }
  })

  stage.addEventListener('pointermove', (e) => {
    if (!drag) return
    const p = toRatio(e)
    if (drag.mode === 'move') {
      const x = Math.min(1 - drag.from.w, Math.max(0, drag.from.x + p.x - drag.start.x))
      const y = Math.min(1 - drag.from.h, Math.max(0, drag.from.y + p.y - drag.start.y))
      set({ ...drag.from, x, y }, false)
    } else {
      crop = {
        x: Math.min(p.x, drag.start.x),
        y: Math.min(p.y, drag.start.y),
        w: Math.abs(p.x - drag.start.x),
        h: Math.abs(p.y - drag.start.y),
      }
      draw()
    }
  })

  function endDrag() {
    if (!drag) return
    if (drag.mode === 'draw' && (crop.w < MIN_SIZE || crop.h < MIN_SIZE)) set(drag.prev, false) // 너무 작으면 되돌림
    else set(crop)
    drag = null
  }
  stage.addEventListener('pointerup', endDrag)
  stage.addEventListener('pointercancel', endDrag)

  rect.addEventListener('keydown', (e) => {
    const step = 0.02
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    if (e.shiftKey) set({ ...crop, w: crop.w + d[0], h: crop.h + d[1] })
    else {
      const x = Math.min(1 - crop.w, Math.max(0, crop.x + d[0]))
      const y = Math.min(1 - crop.h, Math.max(0, crop.y + d[1]))
      set({ ...crop, x, y })
    }
  })

  container.querySelector('[data-reset]').addEventListener('click', () => {
    set(DEFAULT_CROP)
    auto = true
    draw()
  })

  const ro = new ResizeObserver(draw)
  ro.observe(card)

  img.addEventListener('load', () => {
    stage.hidden = false
    empty.hidden = true
    draw()
  })
  // 그림 서버(위키미디어)가 한꺼번에 많이 부르면 잠깐 거절할 수 있어 한 번 더 불러 봄
  let retried = false
  img.addEventListener('error', () => {
    const src = img.getAttribute('src')
    if (src && !retried) {
      retried = true
      empty.hidden = false
      empty.textContent = '그림을 불러오는 중이에요…'
      setTimeout(() => {
        if (img.getAttribute('src') === src) {
          img.removeAttribute('src')
          img.src = src
        }
      }, 1500)
      return
    }
    stage.hidden = true
    empty.hidden = false
    empty.textContent = '그림을 불러오지 못했어요. 이미지 URL이 그림 파일 주소인지 확인해 주세요.'
  })
  cardImg.addEventListener('load', draw)

  return {
    setImage(url) {
      if (!url) {
        stage.hidden = true
        empty.hidden = false
        empty.textContent = '이미지 URL을 넣으면 여기에 그림이 보여요.'
        img.removeAttribute('src')
        cardImg.removeAttribute('src')
        return
      }
      retried = false
      img.src = sizedImage(url, 960)
      cardImg.src = sizedImage(url, 960)
    },
    setCrop(next, { auto: isAuto = false } = {}) {
      auto = isAuto
      set(next ?? DEFAULT_CROP, false)
    },
    getCrop: () => ({ ...crop }),
    isAuto: () => auto,
    setDisabled(disabled) {
      container.classList.toggle('is-disabled', disabled)
    },
    destroy() {
      ro.disconnect()
      container.innerHTML = ''
    },
  }
}
