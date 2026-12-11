// [작품] 탭 > 우리 반에 보여 줄 작품 (기능명세 5-4, 예전 [반 설정]의 "작품 고르기"·"카드 순서"를 옮김)
// 저장하는 값은 예전과 같음: classes.artworkShow { mode, artworkIds, randomCount, randomPool } (src/lib/showArtworks.js)
//
// - 맨 위: 반 선택 + 한 줄 요약 "학생 화면에 고른 작품 8점이 보여요" + 방식 [고른 작품만] [내 작품 전체] [무작위 ○점]
// - 왼쪽: 작품 격자 (눌러서 고르기, 모두 선택/해제, 선택한 것만 보기, 검색, 다른 선생님 작품도 보기)
// - 오른쪽: 카드 순서 (끌어서 바꾸기, 키보드는 손잡이에서 ↑↓). 900px 이하에서는 아래로
// - 작품을 길게 누르거나 [⋯] → [수정하기] / "준비 덜 됨"을 누르면 빠진 것 → 그 칸을 채우는 수정 화면
// - 저장은 아래쪽 저장 막대
import { esc } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { displayTitle } from '../lib/artwork.js'
import { listArtworks, listArtworksByOwner, listArtworksByIds, updateArtworkShow } from '../lib/store.js'
import { normalizeArtworkShow, RANDOM_MIN, RANDOM_MAX, MAX_CARDS } from '../lib/showArtworks.js'
import { createSaveBar } from '../components/saveBar.js'
import { confirmBox } from '../components/confirmBox.js'
import { missingParts } from './artworkReady.js'

const LONG_PRESS_MS = 550

/**
 * @param host 그릴 곳
 * @param ctx 교사 화면 ctx (currentClass, classes, user, notify, reloadClasses, setLeaveGuard)
 * @param opts.openEditor (artwork, focusKey?) => void  수정 화면 열기 (focusKey: 'title'|'intro'|'aiContext'|'crop')
 */
export async function renderShowPanel(host, ctx, { openEditor }) {
  const cls = ctx.currentClass
  if (!cls) {
    host.innerHTML = '<p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요. 반을 만들면 여기서 학생에게 보여 줄 작품을 골라요.</p>'
    return
  }
  host.innerHTML = '<p class="placeholder-text">불러오는 중이에요…</p>'

  const saved = normalizeArtworkShow(cls)
  const grade = Number(cls.gradeLevel) || 4

  // 내 작품 + 이미 고른 다른 선생님 작품
  let mine = []
  try {
    mine = await listArtworksByOwner(ctx.user.uid)
  } catch (err) {
    console.error(err)
  }
  const byId = new Map(mine.map((a) => [a.id, a]))
  const otherIds = saved.artworkIds.filter((id) => !byId.has(id))
  try {
    for (const a of await listArtworksByIds(otherIds)) byId.set(a.id, a)
  } catch (err) {
    console.error(err)
  }
  let others = null // [다른 선생님 작품도 보기]를 처음 켤 때 불러옴

  // 편집 중인 값 (저장 전까지는 화면에만)
  const initial = () => ({
    mode: saved.mode,
    chosen: saved.artworkIds.filter((id) => byId.has(id)),
    randomCount: saved.randomCount,
    randomPool: saved.randomPool,
  })
  let edit = initial()
  const missingDeleted = saved.artworkIds.length - edit.chosen.length
  let onlyChosen = false
  let showOthers = otherIds.some((id) => byId.has(id))
  let search = ''

  host.innerHTML = `
    <div class="show-head">
      <label class="show-head__class">
        <span>반</span>
        <select data-class-select aria-label="어느 반 설정인지 고르기">
          ${ctx.classes.map((c) => `<option value="${esc(c.classCode)}" ${c.classCode === cls.classCode ? 'selected' : ''}>${esc(c.name)} (${esc(c.classCode)}) · ${esc(c.gradeLevel)}학년</option>`).join('')}
        </select>
      </label>
      <p class="show-head__summary" data-summary aria-live="polite"></p>
    </div>

    <div class="show-modes" role="group" aria-label="보여 주기 방식">
      <button type="button" class="nbtn" data-mode="selected">고른 작품만</button>
      <button type="button" class="nbtn" data-mode="all">내 작품 전체</button>
      <button type="button" class="nbtn" data-mode="random" data-rc-label>무작위</button>
    </div>
    <div class="show-random" data-random-box>
      <label for="sp-rcount">학생 한 명에게</label>
      <input id="sp-rcount" class="num-input" type="number" inputmode="numeric" min="${RANDOM_MIN}" max="${RANDOM_MAX}" value="${esc(edit.randomCount)}" />
      <span>점씩 (${RANDOM_MIN}~${RANDOM_MAX}) · 뽑는 곳</span>
      <span class="show-random__pool" role="group" aria-label="어디서 뽑을까요">
        <button type="button" class="nbtn nbtn--small" data-pool="all">내 작품 전체</button>
        <button type="button" class="nbtn nbtn--small" data-pool="selected">고른 작품</button>
      </span>
      <p class="help">학생마다, 날마다 다르게 뽑아요. 같은 날 다시 들어오면 같은 작품이 나와요.</p>
    </div>
    ${missingDeleted > 0 ? `<p class="warn">지워진 작품 ${missingDeleted}점은 목록에서 빠졌어요. 저장하면 반영돼요.</p>` : ''}

    <div class="show-layout" data-pick-box>
      <section class="show-layout__grid" aria-labelledby="sp-grid-title">
        <h3 id="sp-grid-title">작품 고르기 <span class="sub" data-pick-count></span></h3>
        <p class="help" data-pick-help></p>
        <div class="toolbar">
          <button type="button" class="nbtn nbtn--small" data-all>모두 선택</button>
          <button type="button" class="nbtn nbtn--small" data-none>모두 해제</button>
          <button type="button" class="nbtn nbtn--small" data-only aria-pressed="false">선택한 것만 보기</button>
          <label for="sp-search" class="visually-hidden">작품 찾기</label>
          <input id="sp-search" type="search" placeholder="제목·작가로 찾기" />
          <label class="check"><input type="checkbox" data-others ${showOthers ? 'checked' : ''}> 다른 선생님 작품도 보기</label>
        </div>
        <ul class="pick-grid pick-grid--select" data-grid></ul>
      </section>

      <section class="show-layout__order" aria-labelledby="sp-order-title">
        <h3 id="sp-order-title">카드 순서 <span class="sub">(위에서부터, ⠿를 끌어서 바꿔요)</span></h3>
        <ol class="chosen" data-chosen></ol>
      </section>
    </div>

    <div data-savebar></div>
    <div class="row-menu" data-menu role="menu" hidden></div>`

  const $ = (sel) => host.querySelector(sel)
  const grid = $('[data-grid]')
  const chosenBox = $('[data-chosen]')
  const menu = $('[data-menu]')
  const rcInput = $('#sp-rcount')

  const randomCount = () => Math.min(RANDOM_MAX, Math.max(RANDOM_MIN, Math.round(Number(rcInput.value) || MAX_CARDS)))

  // ── 저장 막대
  const bar = createSaveBar($('[data-savebar]'), {
    label: '저장',
    onSave: save,
    onReset: () => {
      edit = initial()
      rcInput.value = edit.randomCount
      redraw()
    },
  })
  const markDirty = () => bar.setDirty(true)
  // 탭·반을 바꾸기 전에 묻기
  ctx.setLeaveGuard?.(async () =>
    !bar.dirty ||
    confirmBox({
      title: '저장하지 않은 변경이 있어요',
      message: '학생에게 보여 줄 작품을 바꾼 것이 아직 저장되지 않았어요. 저장하지 않고 나갈까요?',
      ok: '저장하지 않고 나가기',
      cancel: '머무르기',
    }),
  )

  /** 지금 설정이면 학생 한 명에게 몇 점이 보이는지 (showArtworks.js와 같은 규칙) */
  function studentCount() {
    if (edit.mode === 'all') return { n: mine.length, text: `내 작품 ${mine.length}점이 모두 보여요` }
    if (edit.mode === 'random') {
      const pool = edit.randomPool === 'selected' ? edit.chosen.length : mine.length
      const n = Math.min(randomCount(), pool)
      return { n, text: `학생마다 무작위로 ${n}점씩 보여요 (뽑는 곳 ${pool}점)` }
    }
    return { n: edit.chosen.length, text: `고른 작품 ${edit.chosen.length}점이 보여요` }
  }

  function drawSummary() {
    const { n, text } = studentCount()
    $('[data-summary]').innerHTML =
      `학생 화면에 <b>${esc(text)}</b>` +
      (n > MAX_CARDS ? ` <span class="sub">· 카드는 ${MAX_CARDS}장씩</span>` : '') +
      (n === 0 ? ' <span class="warn-inline">— 아직 보일 작품이 없어요</span>' : '')
    host.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === edit.mode)))
    $('[data-rc-label]').textContent = `무작위 ${randomCount()}점`
    $('[data-random-box]').hidden = edit.mode !== 'random'
    host.querySelectorAll('[data-pool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pool === edit.randomPool)))
    const usesChosen = edit.mode === 'selected' || (edit.mode === 'random' && edit.randomPool === 'selected')
    $('[data-pick-box]').classList.toggle('is-unused', !usesChosen)
    $('[data-pick-help]').textContent = usesChosen
      ? '눌러서 고르거나 빼요. 고른 순서가 카드 순서예요. 길게 누르거나 ⋯를 누르면 수정할 수 있어요.'
      : '지금 방식에서는 고른 작품을 쓰지 않아요. ([고른 작품만]이나 무작위 – 뽑는 곳 [고른 작품]이면 써요)'
    bar.setMessage(n === 0 ? '<span class="warn-inline">학생 화면에 보일 작품이 없어요</span>' : `학생 화면: ${esc(text)}`)
  }

  // ── 준비 덜 됨
  function readyBadge(a) {
    const miss = missingParts(a, grade)
    if (!miss.length) return ''
    return `<button type="button" class="ready-badge" data-ready="${esc(a.id)}" aria-haspopup="menu"
              title="빠진 것: ${esc(miss.map((m) => m.label).join(' / '))}">준비 덜 됨 ${miss.length}</button>`
  }

  // ── 썸네일 격자
  function poolList() {
    const list =
      showOthers && others
        ? [...mine, ...others]
        : [...mine, ...[...byId.values()].filter((a) => !mine.includes(a) && edit.chosen.includes(a.id))]
    const q = search.trim().toLowerCase()
    return list.filter(
      (a) =>
        (!onlyChosen || edit.chosen.includes(a.id)) &&
        (!q || [displayTitle(a), a.title, a.artist].some((v) => String(v ?? '').toLowerCase().includes(q))),
    )
  }

  function drawGrid() {
    const list = poolList()
    $('[data-pick-count]').textContent = `(내 작품 ${mine.length}점 · 고른 작품 ${edit.chosen.length}점)`
    grid.innerHTML = list.length
      ? list
          .map((a) => {
            const order = edit.chosen.indexOf(a.id)
            const isMine = a.ownerUid === ctx.user.uid
            const title = displayTitle(a)
            return `<li class="pick-item" data-item="${esc(a.id)}">
              <button type="button" class="pick-tile" data-toggle="${esc(a.id)}" aria-pressed="${order >= 0}"
                      aria-label="${esc(title)}${order >= 0 ? `, ${order + 1}번째로 고름` : ''}">
                <span class="pick-tile__check" aria-hidden="true">${order >= 0 ? order + 1 : ''}</span>
                <img src="${esc(sizedImage(a.thumbUrl || a.imageUrl, 250))}" alt="" loading="lazy" draggable="false">
                <span class="pick-tile__title">${esc(title)}</span>
                <span class="pick-tile__meta">${esc(a.artist ?? '')}</span>
              </button>
              <div class="pick-item__foot">
                ${isMine ? '' : '<span class="nbadge nbadge--line">다른 선생님</span>'}
                ${readyBadge(a)}
                <span class="pick-item__spacer"></span>
                <button type="button" class="dots-btn" data-more="${esc(a.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(title)} 더 보기">⋯</button>
              </div>
            </li>`
          })
          .join('')
      : `<li class="placeholder-text">${mine.length ? '찾는 작품이 없어요.' : '아직 내 작품이 없어요. [작품 목록 관리]나 [교과서 명화]에서 추가해 주세요.'}</li>`
  }

  // ── 카드 순서
  function drawChosen() {
    chosenBox.innerHTML = edit.chosen.length
      ? edit.chosen
          .map((id, i) => {
            const a = byId.get(id)
            const title = displayTitle(a)
            return `<li class="chosen__item" data-id="${esc(id)}">
              <button type="button" class="drag-handle" data-handle aria-label="${esc(title)} 순서 바꾸기 (끌거나 위·아래 화살표)">⠿</button>
              <span class="chosen__num">${i + 1}</span>
              <img src="${esc(sizedImage(a.thumbUrl || a.imageUrl, 250))}" alt="" loading="lazy" draggable="false">
              <span class="chosen__text"><b>${esc(title)}</b> <span class="muted">${esc(a.artist ?? '')}</span> ${readyBadge(a)}</span>
              <button type="button" class="nbtn nbtn--small" data-remove="${esc(id)}">빼기</button>
            </li>`
          })
          .join('')
      : '<li class="chosen__empty">아직 고른 작품이 없어요. 왼쪽 격자에서 눌러 골라 주세요.</li>'
  }

  function redraw() {
    drawGrid()
    drawChosen()
    drawSummary()
  }

  function toggle(id) {
    const i = edit.chosen.indexOf(id)
    if (i >= 0) edit.chosen.splice(i, 1)
    else edit.chosen.push(id)
    markDirty()
    redraw()
    grid.querySelector(`[data-toggle="${CSS.escape(id)}"]`)?.focus()
  }

  // ── 메뉴 ([⋯] / 길게 누르기 / 준비 덜 됨)
  let menuFor = null
  function closeMenu() {
    menu.hidden = true
    menuFor?.setAttribute('aria-expanded', 'false')
    menuFor = null
  }
  function openMenu(anchor, items, title) {
    closeMenu()
    menuFor = anchor
    anchor.setAttribute('aria-expanded', 'true')
    menu.innerHTML =
      (title ? `<p class="row-menu__title">${esc(title)}</p>` : '') +
      items.map((it, i) => `<button type="button" role="menuitem" class="row-menu__item" data-menu-i="${i}">${esc(it.label)}</button>`).join('')
    menu._items = items
    menu.hidden = false
    const r = anchor.getBoundingClientRect()
    const w = menu.offsetWidth
    const h = menu.offsetHeight
    const top = r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4
    menu.style.top = `${Math.max(4, top)}px`
    menu.style.left = `${Math.min(window.innerWidth - w - 4, Math.max(4, r.right - w))}px`
    menu.querySelector('button')?.focus()
  }
  function editItems(a) {
    const mineArt = a.ownerUid === ctx.user.uid
    return [{ label: mineArt ? '수정하기' : '자세히 보기 (다른 선생님 작품)', run: () => openEditor(a) }]
  }
  function readyItems(a) {
    return missingParts(a, grade).map((m) => ({ label: `${m.label} 채우기 →`, run: () => openEditor(a, m.key) }))
  }
  async function leaveTo(run) {
    // 수정 화면으로 가기 전에 저장하지 않은 변경이 있으면 묻기
    if (bar.dirty) {
      const ok = await confirmBox({
        title: '저장하지 않은 변경이 있어요',
        message: '고른 작품·순서를 바꾼 것이 아직 저장되지 않았어요. 저장하지 않고 수정 화면으로 갈까요?',
        ok: '수정 화면으로',
        cancel: '머무르기',
      })
      if (!ok) return
    }
    ctx.setLeaveGuard?.(null)
    run()
  }
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu-i]')
    if (!b) return
    const item = menu._items[Number(b.dataset.menuI)]
    closeMenu()
    leaveTo(item.run)
  })
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'Escape') {
      const a = menuFor
      closeMenu()
      a?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
    }
  })
  const onOutside = (e) => {
    if (!host.isConnected) return document.removeEventListener('pointerdown', onOutside)
    if (!menu.hidden && !menu.contains(e.target) && e.target !== menuFor) closeMenu()
  }
  document.addEventListener('pointerdown', onOutside)
  const onScroll = () => {
    if (!host.isConnected) return window.removeEventListener('scroll', onScroll, true)
    if (!menu.hidden) closeMenu()
  }
  window.addEventListener('scroll', onScroll, true)

  // ── 길게 누르기 → 메뉴 (누른 뒤의 click은 고르기로 치지 않음)
  let press = null
  let suppressClick = false
  grid.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('[data-toggle]')
    if (!tile || (e.pointerType === 'mouse' && e.button !== 0)) return
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        suppressClick = true
        const a = byId.get(tile.dataset.toggle)
        if (a) openMenu(tile, editItems(a), displayTitle(a))
        press = null
      }, LONG_PRESS_MS),
    }
  })
  grid.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
      clearTimeout(press.timer)
      press = null
    }
  })
  const endPress = () => {
    if (press) clearTimeout(press.timer)
    press = null
  }
  grid.addEventListener('pointerup', endPress)
  grid.addEventListener('pointercancel', endPress)
  grid.addEventListener('contextmenu', (e) => {
    const tile = e.target.closest('[data-toggle]')
    if (!tile) return
    e.preventDefault() // 길게 누를 때 뜨는 기본 메뉴 대신
    const a = byId.get(tile.dataset.toggle)
    if (a && menu.hidden) openMenu(tile, editItems(a), displayTitle(a))
  })

  host.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b || menu.contains(b)) return
    if (b.dataset.toggle) {
      if (suppressClick) {
        suppressClick = false
        return
      }
      return toggle(b.dataset.toggle)
    }
    if (b.dataset.more) {
      if (menuFor === b) return closeMenu()
      const a = byId.get(b.dataset.more)
      return a && openMenu(b, editItems(a), displayTitle(a))
    }
    if (b.dataset.ready) {
      if (menuFor === b) return closeMenu()
      const a = byId.get(b.dataset.ready)
      return a && openMenu(b, readyItems(a), '빠진 것')
    }
    if (b.dataset.remove) return toggle(b.dataset.remove)
    if (b.dataset.mode) {
      if (edit.mode === b.dataset.mode) return
      edit.mode = b.dataset.mode
      markDirty()
      if (edit.mode === 'random') rcInput.focus()
      return drawSummary()
    }
    if (b.dataset.pool) {
      if (edit.randomPool === b.dataset.pool) return
      edit.randomPool = b.dataset.pool
      markDirty()
      return drawSummary()
    }
    if ('all' in b.dataset) {
      for (const a of poolList()) if (!edit.chosen.includes(a.id)) edit.chosen.push(a.id)
      markDirty()
      return redraw()
    }
    if ('none' in b.dataset) {
      const visible = new Set(poolList().map((a) => a.id))
      edit.chosen = edit.chosen.filter((id) => !visible.has(id))
      markDirty()
      return redraw()
    }
    if ('only' in b.dataset) {
      onlyChosen = !onlyChosen
      b.setAttribute('aria-pressed', String(onlyChosen))
      return drawGrid()
    }
  })

  rcInput.addEventListener('input', () => {
    edit.randomCount = randomCount()
    markDirty()
    drawSummary()
  })
  $('#sp-search').addEventListener('input', (e) => {
    search = e.target.value
    drawGrid()
  })
  $('[data-others]').addEventListener('change', async (e) => {
    showOthers = e.target.checked
    if (showOthers && !others) await loadOthers()
    drawGrid()
  })
  async function loadOthers() {
    try {
      others = (await listArtworks()).filter((a) => a.ownerUid !== ctx.user.uid)
      others.forEach((a) => byId.set(a.id, a))
    } catch (err) {
      console.error(err)
      others = []
    }
  }

  // 반 바꾸기 (위 반 선택과 같은 값)
  $('[data-class-select]').addEventListener('change', (e) => {
    const global = document.querySelector('#class-select')
    if (!global) return
    const next = e.target.value
    e.target.value = cls.classCode // 실제로 바뀌면 화면을 새로 그림 (저장 안 한 변경이 있으면 먼저 물음)
    global.value = next
    global.dispatchEvent(new Event('change', { bubbles: true }))
  })

  // ── 끌어서 순서 바꾸기 (마우스·터치·펜 모두 pointer 이벤트)
  let drag = null
  chosenBox.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('[data-handle]')
    if (!handle || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const li = handle.closest('.chosen__item')
    handle.setPointerCapture(e.pointerId)
    drag = { li }
    li.classList.add('is-dragging')
  })
  chosenBox.addEventListener('pointermove', (e) => {
    if (!drag) return
    const items = [...chosenBox.querySelectorAll('.chosen__item:not(.is-dragging)')]
    const before = items.find((el) => {
      const r = el.getBoundingClientRect()
      return e.clientY < r.top + r.height / 2
    })
    if (before) chosenBox.insertBefore(drag.li, before)
    else chosenBox.append(drag.li)
  })
  function endDrag() {
    if (!drag) return
    drag.li.classList.remove('is-dragging')
    const next = [...chosenBox.querySelectorAll('.chosen__item')].map((el) => el.dataset.id)
    const changed = next.join() !== edit.chosen.join()
    const id = drag.li.dataset.id
    edit.chosen = next
    drag = null
    if (changed) markDirty()
    redraw()
    chosenBox.querySelector(`[data-id="${CSS.escape(id)}"] [data-handle]`)?.focus()
  }
  chosenBox.addEventListener('pointerup', endDrag)
  chosenBox.addEventListener('pointercancel', endDrag)
  chosenBox.addEventListener('keydown', (e) => {
    const handle = e.target.closest('[data-handle]')
    if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    const id = handle.closest('.chosen__item').dataset.id
    const i = edit.chosen.indexOf(id)
    const j = e.key === 'ArrowUp' ? i - 1 : i + 1
    if (j < 0 || j >= edit.chosen.length) return
    ;[edit.chosen[i], edit.chosen[j]] = [edit.chosen[j], edit.chosen[i]]
    markDirty()
    redraw()
    chosenBox.querySelector(`[data-id="${CSS.escape(id)}"] [data-handle]`)?.focus()
  })

  // ── 저장
  async function save() {
    const rc = Number(rcInput.value)
    if (edit.mode === 'random' && (!Number.isInteger(rc) || rc < RANDOM_MIN || rc > RANDOM_MAX)) {
      ctx.notify(`무작위 개수는 ${RANDOM_MIN}~${RANDOM_MAX}로 넣어 주세요.`)
      rcInput.focus()
      return false
    }
    const { n } = studentCount()
    if (
      n === 0 &&
      !(await confirmBox({ title: '학생 화면에 보일 작품이 없어요', message: '그래도 저장할까요?', ok: '저장' }))
    ) {
      return false
    }
    try {
      await updateArtworkShow(cls.classCode, {
        mode: edit.mode,
        artworkIds: [...edit.chosen],
        randomCount: randomCount(),
        randomPool: edit.randomPool,
      })
    } catch (err) {
      console.error(err)
      ctx.notify('저장하지 못했어요. 인터넷 연결과 Firestore 보안 규칙을 확인해 주세요.')
      return false
    }
    ctx.notify(`「${cls.name}」 학생 화면에 ${edit.mode === 'random' ? `학생마다 ${n}점씩` : `${n}점이`} 보여요.`)
    ctx.setLeaveGuard?.(null)
    await ctx.reloadClasses(cls.classCode) // 저장된 값으로 다시 그림
    return true
  }

  if (showOthers && !others) await loadOthers()
  redraw()
}
