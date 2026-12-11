// [작품] 탭: 한 화면에서 보고 고르기 (기능명세 5-4)
// 맨 위 줄: 반 고르기 · 보여 주는 방식 [고른 작품만] [전체] [무작위 ○점] · "지금 학생에게 보이는 작품 n점" · [+ 작품 직접 추가]
// 둘째 줄: 필터 칩 [전체] [고른 작품] [교과서 명화] [내가 추가한 작품] · 지역(한국/서양/일본) · 검색
// 작품 카드 격자: 카드 오른쪽 위 [보여 주기] 스위치 → classes.artworkShow.artworkIds에 넣고 빼기, 바로 저장
//   · 교과서 명화(public/presets/artworks.json)를 처음 켜면 artworks 문서를 자동으로 만듦(ownerUid = 나, presetId).
//     이미 만든 것은 presetId로 찾아서 다시 만들지 않음
//   · 방식이 [전체]·[무작위]면 스위치 대신 "전체 공개 중" / "무작위 후보" (무작위 + 뽑는 곳 "고른 작품"이면 스위치로 후보를 고름)
//   · 카드를 누르면 오른쪽 편집 서랍 (artworkDrawer.js)
// 저장 형식(classes.artworkShow { mode, artworkIds, randomCount, randomPool })과 서버 함수는 그대로.
// 학생 카드 순서는 늘 무작위(학생 ID + 오늘 날짜 시드, src/lib/showArtworks.js)라서 여기서는 순서를 다루지 않음
import { esc } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { displayTitle } from '../lib/artwork.js'
import { normalizeArtworkShow, RANDOM_MIN, RANDOM_MAX, MAX_CARDS } from '../lib/showArtworks.js'
import { listArtworksByOwner, listArtworksByIds, createArtwork, updateArtworkShow } from '../lib/store.js'
import { openArtworkDrawer } from './artworkDrawer.js'
import { loadPresets, presetToArtwork } from './presets.js'

const REGIONS = { 한국: ['한국'], 서양: ['유럽', '미국'], 일본: ['일본'] }
const CHIPS = [
  ['all', '전체'],
  ['chosen', '고른 작품'],
  ['presets', '교과서 명화'],
  ['mine', '내가 추가한 작품'],
]

// 필터 등이 반을 바꿔도 유지되게
const view = { chip: 'all', region: '', text: '' }

/**
 * @param reason 'tab'(탭을 열 때) | 'class'(위에서 반을 바꿨을 때) — 어느 쪽이든 이 반 기준으로 다시 그림
 */
export async function render(panel, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = '<h2>작품</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>'
    return
  }
  panel.innerHTML = '<h2>작품</h2><p class="placeholder-text">불러오는 중이에요…</p>'

  const me = ctx.user.uid
  let show = normalizeArtworkShow(cls)
  const [mineList, presets] = await Promise.all([listArtworksByOwner(me).catch(() => []), loadPresets()])
  const byId = new Map(mineList.map((a) => [a.id, a]))
  // 고른 작품 중 다른 선생님 작품
  const otherIds = show.artworkIds.filter((id) => !byId.has(id))
  for (const a of await listArtworksByIds(otherIds).catch(() => [])) byId.set(a.id, a)
  const byPreset = () => new Map([...byId.values()].filter((a) => a.presetId && a.ownerUid === me).map((a) => [a.presetId, a]))

  /** 화면에 보일 카드 목록: { key, artwork(문서, 없으면 null), preset(교과서 명화면) } */
  function items() {
    const pm = byPreset()
    const out = []
    // 내가 직접 추가한 작품 (최근 것 먼저)
    for (const a of [...byId.values()].reverse()) if (a.ownerUid === me && !a.presetId) out.push({ key: a.id, artwork: a, preset: null })
    // 교과서 명화 (이미 만든 문서가 있으면 그 문서로)
    for (const p of presets) out.push({ key: pm.get(p.presetId)?.id ?? `preset:${p.presetId}`, artwork: pm.get(p.presetId) ?? null, preset: p })
    // 목록에 없는 교과서 명화 문서(목록에서 빠진 것)와 고른 다른 선생님 작품
    const listed = new Set(out.map((i) => i.key))
    for (const a of byId.values()) if (!listed.has(a.id) && (a.ownerUid === me || show.artworkIds.includes(a.id))) out.push({ key: a.id, artwork: a, preset: null })
    return out
  }
  const field = (it, k) => it.artwork?.[k] ?? it.preset?.[k]
  const titleOf = (it) => (it.artwork ? displayTitle(it.artwork) : it.preset.titleKo)
  const regionOf = (it) => field(it, 'region') ?? ''
  const isMine = (it) => it.artwork?.ownerUid === me
  const isChosen = (it) => !!it.artwork && show.artworkIds.includes(it.artwork.id)
  const usesToggle = () => show.mode === 'selected' || (show.mode === 'random' && show.randomPool === 'selected')
  const mineArtworks = () => [...byId.values()].filter((a) => a.ownerUid === me)

  /** 학생 화면에 보이는가 (테두리 검정) */
  function isOn(it) {
    if (show.mode === 'all') return isMine(it)
    if (show.mode === 'random' && show.randomPool === 'all') return isMine(it)
    return isChosen(it)
  }

  function studentCount() {
    const chosen = show.artworkIds.filter((id) => byId.has(id)).length
    if (show.mode === 'all') return `지금 학생에게 보이는 작품 <b>${mineArtworks().length}점</b>`
    if (show.mode === 'random') {
      const pool = show.randomPool === 'selected' ? chosen : mineArtworks().length
      return `지금 학생마다 <b>${Math.min(show.randomCount, pool)}점</b>씩 무작위 (후보 ${pool}점)`
    }
    return `지금 학생에게 보이는 작품 <b>${chosen}점</b>${chosen > MAX_CARDS ? ` <span class="aw-sub">(카드는 ${MAX_CARDS}장씩)</span>` : ''}`
  }

  panel.innerHTML = `
    <h2 class="visually-hidden">작품</h2>
    <div class="aw-top">
      <label class="aw-class">
        <span class="visually-hidden">반</span>
        <select data-class-select aria-label="어느 반에 보여 줄지 고르기">
          ${ctx.classes.map((c) => `<option value="${esc(c.classCode)}" ${c.classCode === cls.classCode ? 'selected' : ''}>${esc(c.name)} · ${esc(c.gradeLevel)}학년</option>`).join('')}
        </select>
      </label>
      <div class="aw-modes" role="group" aria-label="보여 주는 방식">
        <button type="button" class="aw-mode" data-mode="selected">고른 작품만</button>
        <button type="button" class="aw-mode" data-mode="all">전체</button>
        <button type="button" class="aw-mode" data-mode="random" data-rc-label>무작위</button>
      </div>
      <div class="aw-random" data-random-box>
        <label for="aw-rcount" class="visually-hidden">무작위 개수</label>
        <input id="aw-rcount" class="aw-num" type="number" inputmode="numeric" min="${RANDOM_MIN}" max="${RANDOM_MAX}" value="${esc(show.randomCount)}" />
        <label for="aw-pool">점 · 후보</label>
        <select id="aw-pool" class="aw-select">
          <option value="all">내 작품 전체</option>
          <option value="selected">고른 작품</option>
        </select>
      </div>
      <span class="aw-spacer"></span>
      <p class="aw-count" data-count aria-live="polite"></p>
      <span class="aw-saved" data-top-saved aria-live="polite"></span>
      <button type="button" class="aw-btn aw-btn--dark" data-add>+ 작품 직접 추가</button>
    </div>

    <div class="aw-filters">
      <div class="aw-chips" role="group" aria-label="작품 거르기">
        ${CHIPS.map(([k, label]) => `<button type="button" class="aw-chip" data-chip="${k}">${label}</button>`).join('')}
      </div>
      <div class="aw-chips" role="group" aria-label="지역">
        ${Object.keys(REGIONS).map((r) => `<button type="button" class="aw-chip aw-chip--light" data-region="${r}">${r}</button>`).join('')}
      </div>
      <label for="aw-search" class="visually-hidden">제목·화가로 찾기</label>
      <input id="aw-search" class="aw-search" type="search" placeholder="제목, 화가로 찾기" value="${esc(view.text)}" />
    </div>

    <p class="aw-result" data-result></p>
    <ul class="aw-grid" data-grid></ul>`

  const $ = (sel) => panel.querySelector(sel)
  const grid = $('[data-grid]')
  const rcInput = $('#aw-rcount')
  const poolSelect = $('#aw-pool')
  poolSelect.value = show.randomPool

  // ── 저장 (바로): 한 번에 하나씩 차례로
  let saving = Promise.resolve()
  function saveShow() {
    const next = { ...show, artworkIds: show.artworkIds.filter((id) => byId.has(id)) }
    saving = saving.then(async () => {
      await updateArtworkShow(cls.classCode, next)
      // 다른 탭·다시 그리기에서도 새 값을 쓰게
      cls.artworkShow = normalizeArtworkShow({ artworkShow: next })
      delete cls.artworkIds
    })
    return saving
  }
  function flashSaved(el) {
    if (!el) return
    el.textContent = '저장됨 ✓'
    el.classList.add('is-on')
    clearTimeout(el._t)
    el._t = setTimeout(() => el.classList.remove('is-on'), 1600)
  }

  // ── 그리기
  function drawTop() {
    panel.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === show.mode)))
    $('[data-rc-label]').textContent = `무작위 ${show.randomCount}점`
    $('[data-random-box]').hidden = show.mode !== 'random'
    $('[data-count]').innerHTML = studentCount()
    panel.querySelectorAll('[data-chip]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.chip === view.chip)))
    panel.querySelectorAll('[data-region]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.region === view.region)))
  }

  function filtered() {
    const q = view.text.trim().toLowerCase()
    return items().filter((it) => {
      if (view.chip === 'chosen' && !isChosen(it)) return false
      if (view.chip === 'presets' && !it.preset && !it.artwork?.presetId) return false
      if (view.chip === 'mine' && !(isMine(it) && !it.artwork.presetId)) return false
      if (view.region && !REGIONS[view.region].includes(regionOf(it))) return false
      if (q && ![titleOf(it), field(it, 'title'), field(it, 'artist')].some((v) => String(v ?? '').toLowerCase().includes(q))) return false
      return true
    })
  }

  function cardHtml(it) {
    const on = isOn(it)
    const title = titleOf(it)
    const img = field(it, 'thumbUrl') || field(it, 'imageUrl')
    let control = ''
    if (usesToggle()) {
      const readOnly = !it.artwork && !it.preset
      control = `<label class="aw-toggle">
          <input type="checkbox" role="switch" data-toggle="${esc(it.key)}" ${isChosen(it) ? 'checked' : ''} ${readOnly ? 'disabled' : ''}>
          <span class="aw-toggle__track" aria-hidden="true"></span>
          <span class="aw-toggle__label">보여 주기<span class="visually-hidden">: ${esc(title)}</span></span>
        </label>`
    }
    let note = ''
    if (show.mode === 'all' && isMine(it)) note = '전체 공개 중'
    if (show.mode === 'random' && ((show.randomPool === 'all' && isMine(it)) || (show.randomPool === 'selected' && isChosen(it)))) note = '무작위 후보'
    const meta = [field(it, 'artist'), field(it, 'year')].filter(Boolean).join(' · ')
    return `<li class="aw-card${on ? ' is-on' : ''}" data-key="${esc(it.key)}">
      <button type="button" class="aw-card__open" data-open="${esc(it.key)}" aria-label="${esc(title)} 자세히 보기·고치기">
        <span class="aw-card__img">${img ? `<img src="${esc(sizedImage(img, 400))}" alt="" loading="lazy" draggable="false">` : ''}</span>
        <span class="aw-card__title">${esc(title)}</span>
        <span class="aw-card__meta">${esc(meta)}</span>
        ${!isMine(it) && it.artwork ? '<span class="aw-card__tag">다른 선생님</span>' : ''}
      </button>
      ${control}
      ${note ? `<span class="aw-card__note">${note}</span>` : ''}
      <span class="aw-saved aw-card__saved" data-saved aria-live="polite"></span>
    </li>`
  }

  function drawGrid() {
    const list = filtered()
    $('[data-result]').textContent = `${list.length}점`
    grid.innerHTML = list.length
      ? list.map(cardHtml).join('')
      : `<li class="aw-empty">${view.chip === 'chosen' ? '아직 고른 작품이 없어요. [전체]에서 [보여 주기]를 켜 보세요.' : '찾는 작품이 없어요.'}</li>`
  }

  function redraw() {
    drawTop()
    drawGrid()
  }

  // ── 보여 주기 스위치
  async function toggle(input) {
    const key = input.dataset.toggle
    const it = items().find((x) => x.key === key)
    if (!it) return
    const turnOn = input.checked
    const card = input.closest('.aw-card')
    input.disabled = true
    try {
      let artwork = it.artwork
      if (turnOn && !artwork && it.preset) {
        // 교과서 명화를 처음 켬 → 내 작품 문서 만들기 (이미 있으면 presetId로 찾아 씀)
        artwork = byPreset().get(it.preset.presetId)
        if (!artwork) {
          const data = presetToArtwork(it.preset)
          const id = await createArtwork(data, me)
          artwork = { id, ...data, ownerUid: me, createdAt: { toMillis: () => Date.now() } }
          byId.set(id, artwork)
        }
      }
      if (!artwork) return
      const set = new Set(show.artworkIds)
      if (turnOn) set.add(artwork.id)
      else set.delete(artwork.id)
      show = { ...show, artworkIds: [...set] }
      await saveShow()
      // 카드 키가 preset:… → 문서 ID로 바뀌었을 수 있어 다시 그림
      redraw()
      const newCard = grid.querySelector(`[data-key="${CSS.escape(artwork.id)}"]`) ?? card
      flashSaved(newCard?.querySelector('[data-saved]'))
      newCard?.querySelector('[data-toggle]')?.focus()
    } catch (err) {
      console.error(err)
      input.checked = !turnOn
      ctx.notify('저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.')
    } finally {
      input.disabled = false
    }
  }

  async function setMode(next) {
    show = { ...show, ...next }
    redraw()
    try {
      await saveShow()
      flashSaved($('[data-top-saved]'))
    } catch (err) {
      console.error(err)
      ctx.notify('저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
    }
  }

  // ── 편집 서랍
  function openDrawer(it) {
    openArtworkDrawer(ctx, {
      artwork: it?.artwork ?? null,
      preset: it?.artwork ? null : (it?.preset ?? null),
      gradeLevel: cls.gradeLevel,
      onSaved: (artwork) => {
        byId.set(artwork.id, artwork)
        redraw()
        flashSaved(grid.querySelector(`[data-key="${CSS.escape(artwork.id)}"] [data-saved]`))
      },
      onDeleted: async (id) => {
        byId.delete(id)
        if (show.artworkIds.includes(id)) {
          show = { ...show, artworkIds: show.artworkIds.filter((x) => x !== id) }
          await saveShow().catch((err) => console.error(err))
        }
        redraw()
      },
    })
  }

  // ── 이벤트
  // 카드 그림: 그림 서버가 한꺼번에 많이 부르면 잠깐 거절할 수 있어 조금 뒤 한 번 더
  grid.addEventListener(
    'error',
    (e) => {
      const img = e.target
      if (img.tagName !== 'IMG' || img.dataset.retried) return
      img.dataset.retried = '1'
      const src = img.getAttribute('src')
      setTimeout(() => {
        img.removeAttribute('src')
        img.src = src
      }, 1500 + Math.random() * 1500)
    },
    true,
  )

  panel.addEventListener('change', (e) => {
    if (e.target.matches('[data-toggle]')) return toggle(e.target)
  })
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.mode) {
      if (b.dataset.mode !== show.mode) setMode({ mode: b.dataset.mode })
      if (b.dataset.mode === 'random') rcInput.focus()
      return
    }
    if (b.dataset.chip) {
      view.chip = b.dataset.chip
      return redraw()
    }
    if (b.dataset.region) {
      view.region = view.region === b.dataset.region ? '' : b.dataset.region // 다시 누르면 해제
      return redraw()
    }
    if (b.dataset.open) return openDrawer(items().find((x) => x.key === b.dataset.open))
    if ('add' in b.dataset) return openDrawer(null)
  })
  let rcTimer = null
  rcInput.addEventListener('input', () => {
    clearTimeout(rcTimer)
    const n = Math.round(Number(rcInput.value))
    if (!Number.isInteger(n) || n < RANDOM_MIN || n > RANDOM_MAX) return
    rcTimer = setTimeout(() => setMode({ randomCount: n }), 600)
  })
  poolSelect.addEventListener('change', () => setMode({ randomPool: poolSelect.value === 'selected' ? 'selected' : 'all' }))
  $('#aw-search').addEventListener('input', (e) => {
    view.text = e.target.value
    drawGrid()
  })
  // 반 바꾸기 (위의 "우리 반 ▼"와 같은 값)
  $('[data-class-select]').addEventListener('change', (e) => {
    const global = document.querySelector('#class-select')
    const next = e.target.value
    e.target.value = cls.classCode // 실제로 바뀌면 화면을 새로 그림
    if (!global) return
    global.value = next
    global.dispatchEvent(new Event('change', { bubbles: true }))
  })

  redraw()
}
