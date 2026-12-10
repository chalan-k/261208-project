// [반 설정] 안의 "지금 고른 반" 설정 (기능명세 5-2)
// - 작품 보여 주기 방식 (classes.artworkShow): 고른 작품만 / 내 작품 전체 공개 / 무작위 ○점
//   · 내 작품 목록을 썸네일 격자로 → 눌러서 체크·해제, [모두 선택] [모두 해제] [선택한 것만 보기]
//   · 고른 작품은 끌어서(터치도) 순서 바꾸기 = 카드 순서. 키보드: 손잡이에 초점 → ↑↓
//   · 소개 글 검수 전이거나 한글 제목이 없으면 "준비 덜 됨" 표시 (보여 주는 것은 막지 않음)
//   · 저장하면 "학생 화면에 ○점이 보여요"
// - 작품 고르기 방식(카드만 / 카드+전체 목록), 갤러리, 루미 대화 횟수
// 작품이 어디서 왔는지(예시 넣기, 직접 추가 등)와 상관없이 artworks 문서면 모두 같게 다룸
import { esc } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { listArtworks, listArtworksByOwner, listArtworksByIds, updateClassSettings } from '../lib/store.js'
import { normalizeArtworkShow, RANDOM_MIN, RANDOM_MAX, MAX_CARDS } from '../lib/showArtworks.js'

// 보안 규칙(firestore.rules)이 "루미와 3번 이상"을 요구하므로 최소는 3 아래로 내릴 수 없음
const MIN_TURNS_FLOOR = 3
const MAX_TURNS_CEIL = 10

const radio = (name, value, checked, label) =>
  `<label class="choice__item"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}</span></label>`

export async function renderClassSettings(host, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    host.innerHTML = ''
    return
  }

  host.innerHTML = `<section class="section"><h3>「${esc(cls.name)}」 설정</h3><p class="placeholder-text">불러오는 중이에요…</p></section>`

  const show = normalizeArtworkShow(cls)
  const introKey = cls.gradeLevel >= 5 ? 'g56' : 'g34'
  const gradeLabel = cls.gradeLevel >= 5 ? '5~6' : '3~4'

  // 내 작품 + 이미 고른 다른 선생님 작품
  let mine = []
  try {
    mine = await listArtworksByOwner(ctx.user.uid)
  } catch (err) {
    console.error(err)
  }
  const byId = new Map(mine.map((a) => [a.id, a]))
  const otherIds = show.artworkIds.filter((id) => !byId.has(id))
  try {
    for (const a of await listArtworksByIds(otherIds)) byId.set(a.id, a)
  } catch (err) {
    console.error(err)
  }
  let others = null // [다른 선생님 작품도 보기]를 처음 켤 때 불러옴

  // 편집 중인 값 (저장 전까지는 화면에만)
  let chosen = show.artworkIds.filter((id) => byId.has(id))
  const missing = show.artworkIds.length - chosen.length
  let onlyChosen = false
  let showOthers = otherIds.some((id) => byId.has(id))
  let search = ''
  const gallery = { open: true, postMode: 'student', nameDisplay: 'nickname', ...(cls.gallery ?? {}) }
  const lumi = { minTurns: 3, maxTurns: 7, connectTurns: 3, ...(cls.lumi ?? {}) }

  // 준비 덜 됨: 이 반 학년의 소개 글이 검수 전이거나, 제목에 한글이 없음
  function notReadyReasons(a) {
    const r = []
    if (!(a.intro?.reviewed?.[introKey] === true && a.intro?.[introKey])) r.push(`${gradeLabel}학년 소개 글 검수 전`)
    if (!/[가-힣]/.test(a.title ?? '')) r.push('한글 제목 없음')
    return r
  }
  const readyBadge = (a) => {
    const r = notReadyReasons(a)
    return r.length ? `<span class="badge badge--off" title="${esc(r.join(', '))}">준비 덜 됨</span>` : ''
  }

  host.innerHTML = `
    <section class="section">
      <h3>「${esc(cls.name)}」 설정 <span class="sub mono">${esc(cls.classCode)} · ${esc(cls.gradeLevel)}학년</span></h3>
      <form class="form form--wide" data-form novalidate>

        <fieldset class="field">
          <legend>작품 보여 주기 방식</legend>
          <div class="choice">
            ${radio('showMode', 'selected', show.mode === 'selected', '고른 작품만')}
            ${radio('showMode', 'all', show.mode === 'all', '내 작품 전체 공개')}
            ${radio('showMode', 'random', show.mode === 'random', '무작위')}
          </div>
          <div class="sub-fields" data-random-box>
            <div class="row">
              <label for="cs-rcount">학생 한 명에게</label>
              <input id="cs-rcount" class="num-input" name="randomCount" type="number" inputmode="numeric"
                     min="${RANDOM_MIN}" max="${RANDOM_MAX}" value="${esc(show.randomCount)}" />
              <span>점씩 (${RANDOM_MIN}~${RANDOM_MAX}) · 어디서 뽑을까요?</span>
            </div>
            <div class="choice">
              ${radio('randomPool', 'all', show.randomPool !== 'selected', '내 작품 전체에서')}
              ${radio('randomPool', 'selected', show.randomPool === 'selected', '아래에서 고른 작품 중에서')}
            </div>
            <p class="help">학생마다, 날마다 다르게 뽑아요. 같은 날 다시 들어오면 같은 작품이 나와요.</p>
          </div>
          <p class="show-summary" data-summary aria-live="polite"></p>
          ${missing > 0 ? `<p class="warn">지워진 작품 ${missing}점은 목록에서 빠졌어요. 저장하면 반영돼요.</p>` : ''}
        </fieldset>

        <fieldset class="field" data-pick-box>
          <legend>작품 고르기 <span class="sub" data-pick-count></span></legend>
          <p class="help" data-pick-help></p>
          <div class="toolbar">
            <button type="button" class="btn btn--small" data-all>모두 선택</button>
            <button type="button" class="btn btn--small" data-none>모두 해제</button>
            <button type="button" class="btn btn--small" data-only aria-pressed="false">선택한 것만 보기</button>
            <label for="cs-search" class="visually-hidden">작품 찾기</label>
            <input id="cs-search" type="search" placeholder="제목·작가로 찾기" />
            <label class="check"><input type="checkbox" data-others ${showOthers ? 'checked' : ''}> 다른 선생님 작품도 보기</label>
          </div>
          <ul class="pick-grid pick-grid--select" data-grid></ul>

          <p class="field__label">카드 순서 <span class="sub">(고른 작품, 위에서부터. 손잡이 ⠿를 끌어서 바꿔요)</span></p>
          <ol class="chosen" data-chosen></ol>
        </fieldset>

        <fieldset class="field">
          <legend>작품 고르기 화면</legend>
          <div class="choice">
            ${radio('chooseMode', 'card', cls.chooseMode !== 'card_and_list', '카드만')}
            ${radio('chooseMode', 'card_and_list', cls.chooseMode === 'card_and_list', '카드 + 전체 목록')}
          </div>
          <p class="help">카드는 그림의 일부분만 보여 줘요(한 번에 ${MAX_CARDS}장). 보여 줄 작품이 ${MAX_CARDS}점보다 많으면
            [다른 카드 ${MAX_CARDS}장 보기]와 [전체 목록에서 고르기]가 저절로 나와요.</p>
        </fieldset>

        <fieldset class="field">
          <legend>우리 반 갤러리</legend>
          <label class="check"><input type="checkbox" name="galleryOpen" ${gallery.open ? 'checked' : ''}> 갤러리 열기</label>
          <div class="sub-fields" data-gallery-more>
            <p class="field__label">올리기 방식</p>
            <div class="choice">
              ${radio('postMode', 'student', gallery.postMode !== 'auto', '학생이 올릴지 고르기')}
              ${radio('postMode', 'auto', gallery.postMode === 'auto', '완성하면 바로 올리기')}
            </div>
            <p class="field__label">이름 표시</p>
            <div class="choice">
              ${radio('nameDisplay', 'nickname', gallery.nameDisplay === 'nickname', '별명')}
              ${radio('nameDisplay', 'number', gallery.nameDisplay === 'number', '번호')}
              ${radio('nameDisplay', 'none', gallery.nameDisplay === 'none', '표시 안 함')}
            </div>
          </div>
        </fieldset>

        <fieldset class="field">
          <legend>루미 대화 횟수 <span class="sub">(학생이 말하는 횟수)</span></legend>
          <div class="row">
            <label for="cs-min">최소</label>
            <input id="cs-min" class="num-input" name="minTurns" type="number" inputmode="numeric" min="${MIN_TURNS_FLOOR}" max="${MAX_TURNS_CEIL}" value="${esc(lumi.minTurns)}" />
            <span>번</span>
            <label for="cs-max">최대</label>
            <input id="cs-max" class="num-input" name="maxTurns" type="number" inputmode="numeric" min="${MIN_TURNS_FLOOR}" max="${MAX_TURNS_CEIL}" value="${esc(lumi.maxTurns)}" />
            <span>번</span>
          </div>
          <p class="help">최소 횟수를 넘기면 "첫 감상 쓰러 가기" 버튼이 눌러지고, 최대 횟수가 되면 루미가 대화를 마무리해요.
            최소는 ${MIN_TURNS_FLOOR}번 이상, 최대는 ${MAX_TURNS_CEIL}번까지예요.</p>
        </fieldset>

        <p class="form-error" data-error role="alert" hidden></p>
        <div class="row form-actions">
          <button type="submit" class="btn btn--primary">설정 저장</button>
          <span class="help" data-dirty hidden>저장하지 않은 변경이 있어요.</span>
        </div>
      </form>
    </section>`

  const $ = (sel) => host.querySelector(sel)
  const form = $('[data-form]')
  const f = form.elements
  const grid = $('[data-grid]')
  const chosenBox = $('[data-chosen]')
  const error = $('[data-error]')
  const markDirty = () => ($('[data-dirty]').hidden = false)
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  const currentMode = () => f.showMode.value
  const randomCount = () => Math.min(RANDOM_MAX, Math.max(RANDOM_MIN, Math.round(Number(f.randomCount.value) || MAX_CARDS)))

  /** 지금 설정이면 학생 한 명에게 몇 점이 보이는지 (showArtworks.js와 같은 규칙) */
  function studentCount() {
    const mode = currentMode()
    if (mode === 'all') return { n: mine.length, text: `내 작품 ${mine.length}점이 모두 보여요` }
    if (mode === 'random') {
      const pool = f.randomPool.value === 'selected' ? chosen.length : mine.length
      const n = Math.min(randomCount(), pool)
      return { n, text: `학생마다 무작위로 ${n}점씩 보여요 (뽑는 곳 ${pool}점)` }
    }
    return { n: chosen.length, text: `고른 작품 ${chosen.length}점이 보여요` }
  }

  function drawSummary() {
    const mode = currentMode()
    $('[data-random-box]').hidden = mode !== 'random'
    const { n, text } = studentCount()
    $('[data-summary]').innerHTML = `👀 학생 화면: <b>${esc(text)}</b>${n > MAX_CARDS ? ` · 카드는 ${MAX_CARDS}장씩` : ''}${n === 0 ? ' — <span class="warn-inline">아직 보일 작품이 없어요</span>' : ''}`
    // 고른 작품이 쓰이는지 안내
    const usesChosen = mode === 'selected' || (mode === 'random' && f.randomPool.value === 'selected')
    $('[data-pick-box]').classList.toggle('is-unused', !usesChosen)
    $('[data-pick-help]').textContent = usesChosen
      ? '눌러서 고르거나 빼요. 고른 순서가 카드 순서예요.'
      : '지금 방식에서는 고른 작품을 쓰지 않아요. ("고른 작품만"이나 "무작위 – 고른 작품 중에서"로 바꾸면 써요)'
  }

  // ── 썸네일 격자
  function poolList() {
    const list = showOthers && others ? [...mine, ...others] : [...mine, ...[...byId.values()].filter((a) => !mine.includes(a) && chosen.includes(a.id))]
    const q = search.trim().toLowerCase()
    return list.filter(
      (a) => (!onlyChosen || chosen.includes(a.id)) && (!q || [a.title, a.artist].some((v) => String(v ?? '').toLowerCase().includes(q))),
    )
  }

  function drawGrid() {
    const list = poolList()
    $('[data-pick-count]').textContent = `(내 작품 ${mine.length}점 · 고른 작품 ${chosen.length}점)`
    grid.innerHTML = list.length
      ? list
          .map((a) => {
            const order = chosen.indexOf(a.id)
            const isMine = a.ownerUid === ctx.user.uid
            return `<li>
              <button type="button" class="pick-tile" data-toggle="${esc(a.id)}" aria-pressed="${order >= 0}"
                      aria-label="${esc(a.title)}${order >= 0 ? `, ${order + 1}번째로 고름` : ''}">
                <span class="pick-tile__check" aria-hidden="true">${order >= 0 ? order + 1 : ''}</span>
                <img src="${esc(sizedImage(a.imageUrl, 250))}" alt="" loading="lazy">
                <span class="pick-tile__title">${esc(a.title)}</span>
                <span class="pick-tile__meta">${esc(a.artist ?? '')}</span>
                <span class="pick-tile__badges">${isMine ? '' : '<span class="badge">다른 선생님</span>'}${readyBadge(a)}</span>
              </button>
            </li>`
          })
          .join('')
      : `<li class="placeholder-text">${mine.length ? '찾는 작품이 없어요.' : '아직 내 작품이 없어요. [작품] 탭에서 추가해 주세요.'}</li>`
  }

  // ── 카드 순서 (끌어서 바꾸기)
  function drawChosen() {
    chosenBox.innerHTML = chosen.length
      ? chosen
          .map((id, i) => {
            const a = byId.get(id)
            return `<li class="chosen__item" data-id="${esc(id)}">
              <button type="button" class="drag-handle" data-handle aria-label="${esc(a.title)} 순서 바꾸기 (끌거나 위·아래 화살표)">⠿</button>
              <span class="chosen__num">${i + 1}</span>
              <img src="${esc(sizedImage(a.imageUrl, 250))}" alt="" loading="lazy">
              <span class="chosen__text"><b>${esc(a.title)}</b> <span class="muted">${esc(a.artist ?? '')}</span> ${readyBadge(a)}</span>
              <button type="button" class="btn btn--small" data-remove="${esc(id)}">빼기</button>
            </li>`
          })
          .join('')
      : '<li class="chosen__empty">아직 고른 작품이 없어요. 위 격자에서 눌러 골라 주세요.</li>'
  }

  function redraw() {
    drawGrid()
    drawChosen()
    drawSummary()
  }

  function toggle(id) {
    const i = chosen.indexOf(id)
    if (i >= 0) chosen.splice(i, 1)
    else chosen.push(id)
    markDirty()
    redraw()
    grid.querySelector(`[data-toggle="${CSS.escape(id)}"]`)?.focus()
  }

  host.addEventListener('click', async (e) => {
    const b = e.target.closest('button')
    if (!b || b.type === 'submit') return
    if (b.dataset.toggle) return toggle(b.dataset.toggle)
    if (b.dataset.remove) return toggle(b.dataset.remove)
    if ('all' in b.dataset) {
      for (const a of poolList()) if (!chosen.includes(a.id)) chosen.push(a.id)
      markDirty()
      return redraw()
    }
    if ('none' in b.dataset) {
      const visible = new Set(poolList().map((a) => a.id))
      chosen = chosen.filter((id) => !visible.has(id))
      markDirty()
      return redraw()
    }
    if ('only' in b.dataset) {
      onlyChosen = !onlyChosen
      b.setAttribute('aria-pressed', String(onlyChosen))
      return drawGrid()
    }
  })

  $('#cs-search').addEventListener('input', (e) => {
    search = e.target.value
    drawGrid()
  })
  $('[data-others]').addEventListener('change', async (e) => {
    showOthers = e.target.checked
    if (showOthers && !others) {
      try {
        others = (await listArtworks()).filter((a) => a.ownerUid !== ctx.user.uid)
        others.forEach((a) => byId.set(a.id, a))
      } catch (err) {
        console.error(err)
        others = []
      }
    }
    drawGrid()
  })

  // 끌어서 순서 바꾸기 (마우스·터치·펜 모두 pointer 이벤트)
  let drag = null
  chosenBox.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('[data-handle]')
    if (!handle || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const li = handle.closest('.chosen__item')
    handle.setPointerCapture(e.pointerId)
    drag = { li, handle }
    li.classList.add('is-dragging')
  })
  chosenBox.addEventListener('pointermove', (e) => {
    if (!drag) return
    const items = [...chosenBox.querySelectorAll('.chosen__item:not(.is-dragging)')]
    // 손가락 위치보다 아래에 있는 첫 항목 앞에 끼움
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
    const changed = next.join() !== chosen.join()
    const id = drag.li.dataset.id
    chosen = next
    drag = null
    if (changed) markDirty()
    redraw()
    chosenBox.querySelector(`[data-id="${CSS.escape(id)}"] [data-handle]`)?.focus()
  }
  chosenBox.addEventListener('pointerup', endDrag)
  chosenBox.addEventListener('pointercancel', endDrag)
  // 키보드: 손잡이에 초점을 두고 ↑↓
  chosenBox.addEventListener('keydown', (e) => {
    const handle = e.target.closest('[data-handle]')
    if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    const id = handle.closest('.chosen__item').dataset.id
    const i = chosen.indexOf(id)
    const j = e.key === 'ArrowUp' ? i - 1 : i + 1
    if (j < 0 || j >= chosen.length) return
    ;[chosen[i], chosen[j]] = [chosen[j], chosen[i]]
    markDirty()
    redraw()
    chosenBox.querySelector(`[data-id="${CSS.escape(id)}"] [data-handle]`)?.focus()
  })

  form.addEventListener('change', () => {
    markDirty()
    drawSummary()
    $('[data-gallery-more]').hidden = !f.galleryOpen.checked
  })
  f.randomCount.addEventListener('input', drawSummary)

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    const minTurns = Number(f.minTurns.value)
    const maxTurns = Number(f.maxTurns.value)
    if (!Number.isInteger(minTurns) || minTurns < MIN_TURNS_FLOOR || minTurns > MAX_TURNS_CEIL)
      return showError(`최소 횟수는 ${MIN_TURNS_FLOOR}~${MAX_TURNS_CEIL}로 넣어 주세요.`), f.minTurns.focus()
    if (!Number.isInteger(maxTurns) || maxTurns < minTurns || maxTurns > MAX_TURNS_CEIL)
      return showError(`최대 횟수는 최소 횟수(${minTurns}) 이상, ${MAX_TURNS_CEIL} 이하로 넣어 주세요.`), f.maxTurns.focus()
    const rc = Number(f.randomCount.value)
    if (currentMode() === 'random' && (!Number.isInteger(rc) || rc < RANDOM_MIN || rc > RANDOM_MAX))
      return showError(`무작위 개수는 ${RANDOM_MIN}~${RANDOM_MAX}로 넣어 주세요.`), f.randomCount.focus()

    const { n } = studentCount()
    if (n === 0 && !confirm('지금 설정이면 학생 화면에 보일 작품이 없어요. 그래도 저장할까요?')) return

    const settings = {
      artworkShow: { mode: currentMode(), artworkIds: [...chosen], randomCount: randomCount(), randomPool: f.randomPool.value },
      chooseMode: f.chooseMode.value === 'card_and_list' ? 'card_and_list' : 'card',
      gallery: {
        open: f.galleryOpen.checked,
        postMode: f.postMode.value === 'auto' ? 'auto' : 'student',
        nameDisplay: ['nickname', 'number', 'none'].includes(f.nameDisplay.value) ? f.nameDisplay.value : 'nickname',
      },
      lumi: { ...lumi, minTurns, maxTurns },
    }

    const btn = e.submitter
    if (btn) btn.disabled = true
    try {
      await updateClassSettings(cls.classCode, settings)
      ctx.notify(`「${cls.name}」 설정을 저장했어요. 학생 화면에 ${currentMode() === 'random' ? `학생마다 ${n}점씩` : `${n}점이`} 보여요.`)
      await ctx.reloadClasses(cls.classCode) // 화면을 저장된 값으로 다시 그림
    } catch (err) {
      console.error(err)
      showError('저장하지 못했어요. 인터넷 연결과 Firestore 보안 규칙을 확인해 주세요.')
      if (btn) btn.disabled = false
    }
  })

  // 처음 그리기
  if (showOthers && !others) {
    try {
      others = (await listArtworks()).filter((a) => a.ownerUid !== ctx.user.uid)
      others.forEach((a) => byId.set(a.id, a))
    } catch {
      others = []
    }
  }
  $('[data-gallery-more]').hidden = !gallery.open
  redraw()
}
