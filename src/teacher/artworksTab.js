// [작품] 탭: 위아래 선반형 (기능명세 5-4)
// ┌ 위: 우리 반 작품 선반 (sticky) — 반 고르기 · "우리 반 작품 n점" · 보여 주는 방식 [고른 작품 모두] [무작위 ○점] · [모두 빼기]
// │   작은 사진(높이 72px)을 가로 한 줄로, 많으면 옆으로 넘김(좌우 화살표). ×로 빼기
// └ 아래: 전체 작품 — 칩 [한국] [서양] [일본] [내 작품](여러 개 함께, 안 켜면 전체) · 검색 · [보이는 작품 모두 담기] · [+ 작품 직접 추가]
//     카드를 누르면 선반에 담기/빼기(바로 저장), [설정]은 오른쪽 편집 서랍(artworkDrawer.js)
// 저장 형식 그대로: 선반 = classes.artworkShow.artworkIds
//   [고른 작품 모두] → mode "selected" / [무작위 ○점] → mode "random", randomPool "selected"(= 선반에서 뽑기), randomCount ○(1~8)
//   예전 "all"(내 작품 전체)·무작위-내 작품 전체 반은 처음 열 때 내 작품 전체를 선반에 넣고 위 형식으로 바꿔 저장
// 교과서 명화(public/presets/artworks.json)는 처음 담을 때 artworks 문서를 자동으로 만듦(presetId로 중복 확인)
// 학생 카드 순서는 늘 무작위(학생 ID + 오늘 날짜 시드, src/lib/showArtworks.js)
import { esc } from '../lib/dom.js'
import { artImgAttrs } from '../lib/image.js'
import { displayTitle } from '../lib/artwork.js'
import { normalizeArtworkShow, RANDOM_MIN, RANDOM_MAX, MAX_CARDS } from '../lib/showArtworks.js'
import { listArtworksByOwner, listArtworksByIds, createArtwork, updateArtwork, updateArtworkShow, deleteArtwork, listClassSessions } from '../lib/store.js'
import { confirmBox } from '../components/confirmBox.js'
import { openArtworkDrawer } from './artworkDrawer.js'
import { loadPresets, loadDescriptions, presetToArtwork } from './presets.js'
import { isEmptyDescription } from '../lib/description.js'

const REGIONS = { 한국: ['한국'], 서양: ['유럽', '미국'], 일본: ['일본'] }
const CHIPS = ['한국', '서양', '일본', '내 작품']

// 거르기는 반을 바꿔도 유지
const view = { chips: new Set(), text: '' }

export async function render(panel, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = '<h2>작품</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>'
    return
  }
  panel.innerHTML = '<h2>작품</h2><p class="placeholder-text">불러오는 중이에요…</p>'

  const me = ctx.user.uid
  let show = normalizeArtworkShow(cls)
  const [mineList, presets] = await Promise.all([listArtworksByOwner(me).catch(() => []), loadPresets(), loadDescriptions()])
  const byId = new Map(mineList.map((a) => [a.id, a]))
  for (const a of await listArtworksByIds(show.artworkIds.filter((id) => !byId.has(id))).catch(() => [])) byId.set(a.id, a)
  const byPreset = () => new Map([...byId.values()].filter((a) => a.presetId && a.ownerUid === me).map((a) => [a.presetId, a]))

  // ── 저장 (한 번에 하나씩 차례로)
  let saving = Promise.resolve()
  function saveShow() {
    const next = { ...show, artworkIds: show.artworkIds.filter((id) => byId.has(id)) }
    saving = saving.then(async () => {
      await updateArtworkShow(cls.classCode, next)
      cls.artworkShow = normalizeArtworkShow({ artworkShow: next })
      delete cls.artworkIds
    })
    return saving
  }

  // 이미 만들어진 교과서 작품 문서 중 설명이 비어 있는 것은 기본 설명으로 채움 (조용히, 한 번)
  for (const a of mineList) {
    if (!a.presetId || !isEmptyDescription(a.description)) continue
    const filled = presetToArtwork({ presetId: a.presetId }).description
    if (!filled) continue
    a.description = filled
    updateArtwork(a.id, { description: filled }).catch((err) => console.error(err))
  }

  // 교과서 명화 목록에서 그림 파일을 바꾼 작품(예: 수련)은 이미 담긴 문서의 그림 주소·포커스도 새것으로 (조용히, 한 번)
  // 선생님이 이미지 주소를 직접 바꾼 문서(주소가 옛 출처 파일과 다름)는 그대로 둠
  const presetById = new Map(presets.map((p) => [p.presetId, p]))
  const fileOf = (u) => decodeURIComponent(String(u ?? '').split('File:')[1] ?? '').replace(/ /g, '_')
  for (const a of mineList) {
    const p = a.presetId && presetById.get(a.presetId)
    if (!p || !a.sourceUrl || a.sourceUrl === p.sourceUrl) continue
    const oldFile = fileOf(a.sourceUrl)
    if (!oldFile || !decodeURIComponent(a.imageUrl ?? '').includes(oldFile)) continue
    const fresh = presetToArtwork(p)
    const patch = { imageUrl: p.imageUrl, thumbUrl: p.thumbUrl, sourceUrl: p.sourceUrl, license: p.license, credit: p.credit, collection: p.collection, cardCrop: fresh.cardCrop, focus: fresh.focus }
    Object.assign(a, patch)
    updateArtwork(a.id, patch).catch((err) => console.error(err))
  }

  // 교과서 명화 목록에서 뺀 작품(예: 금강전도·책거리)은 내 작품 목록에서 숨기고 내 모든 반 선반에서 뺌 (조용히, 한 번)
  // 문서는 지우지 않음: 지난 감상 기록이 이 문서를 가리킴. 목록을 못 불러왔을 때(presets 비어 있음)는 아무것도 안 함
  if (presets.length) {
    const retired = new Set([...byId.values()].filter((a) => a.presetId && !presetById.has(a.presetId)).map((a) => a.id))
    if (retired.size) {
      for (const id of retired) byId.delete(id)
      for (const c of ctx.classes ?? []) {
        const s = c.classCode === cls.classCode ? show : normalizeArtworkShow(c)
        if (!s.artworkIds.some((id) => retired.has(id))) continue
        const next = { ...s, artworkIds: s.artworkIds.filter((id) => !retired.has(id)) }
        if (c.classCode === cls.classCode) {
          show = next
          saveShow().catch((err) => console.error(err))
        } else {
          updateArtworkShow(c.classCode, next)
            .then(() => {
              c.artworkShow = normalizeArtworkShow({ artworkShow: next })
              delete c.artworkIds
            })
            .catch((err) => console.error(err))
        }
      }
    }
  }

  // 예전 "전체" 방식 → 내 작품 전체를 선반에 넣고 고른 작품으로 (무작위-내 작품 전체도 같음)
  if (show.mode === 'all' || (show.mode === 'random' && show.randomPool === 'all')) {
    const ids = [...new Set([...show.artworkIds, ...mineList.map((a) => a.id)])]
    show = { ...show, mode: show.mode === 'all' ? 'selected' : 'random', randomPool: 'selected', artworkIds: ids }
    try {
      await saveShow()
      ctx.notify(`예전 "전체" 설정을 바꿨어요: 내 작품 ${ids.length}점을 우리 반 선반에 담았어요.`)
    } catch (err) {
      console.error(err)
    }
  }

  /** 아래 목록의 작품: { key, artwork(문서, 없으면 null), preset } */
  function items() {
    const pm = byPreset()
    const out = []
    for (const a of [...byId.values()].reverse()) if (a.ownerUid === me && !a.presetId && !a.replacedBy) out.push({ key: a.id, artwork: a, preset: null })
    for (const p of presets) out.push({ key: pm.get(p.presetId)?.id ?? `preset:${p.presetId}`, artwork: pm.get(p.presetId) ?? null, preset: p })
    const listed = new Set(out.map((i) => i.key))
    for (const a of byId.values()) if (!listed.has(a.id) && !a.replacedBy && (a.ownerUid === me || show.artworkIds.includes(a.id))) out.push({ key: a.id, artwork: a, preset: null })
    return out
  }
  const field = (it, k) => it.artwork?.[k] ?? it.preset?.[k]
  const titleOf = (it) => (it.artwork ? displayTitle(it.artwork) : it.preset.titleKo)
  const isMineDirect = (it) => it.artwork?.ownerUid === me && !it.artwork.presetId
  const onShelf = (it) => !!it.artwork && show.artworkIds.includes(it.artwork.id)
  const shelfArtworks = () => show.artworkIds.map((id) => byId.get(id)).filter(Boolean)

  panel.innerHTML = `
    <h2 class="visually-hidden">작품</h2>
    <section class="aw-shelf" aria-labelledby="aw-shelf-title">
      <div class="aw-shelf__bar">
        <label class="aw-class">
          <span class="visually-hidden">반</span>
          <select data-class-select aria-label="반 고르기">
            ${ctx.classes.map((c) => `<option value="${esc(c.classCode)}" ${c.classCode === cls.classCode ? 'selected' : ''}>${esc(c.name)} · ${esc(c.gradeLevel)}학년</option>`).join('')}
          </select>
        </label>
        <h3 class="aw-shelf__title" id="aw-shelf-title">우리 반 작품 <b data-shelf-count></b></h3>
        <div class="aw-modes" role="group" aria-label="보여 주는 방식">
          <span class="aw-modes__label">보여 주는 방식</span>
          <button type="button" class="aw-mode" data-mode="selected">고른 작품 모두</button>
          <button type="button" class="aw-mode" data-mode="random">무작위</button>
          <span class="aw-random" data-random-box>
            <label for="aw-rcount" class="visually-hidden">학생마다 보여 줄 개수</label>
            <input id="aw-rcount" class="aw-num" type="number" inputmode="numeric" min="${RANDOM_MIN}" max="${RANDOM_MAX}" value="${esc(show.randomCount)}" />
            <span>점</span>
          </span>
        </div>
        <p class="aw-shelf__note" data-shelf-note></p>
        <span class="aw-spacer"></span>
        <button type="button" class="aw-btn" data-clear>모두 빼기</button>
      </div>
      <div class="aw-strip-wrap">
        <button type="button" class="aw-arrow" data-scroll="-1" aria-label="선반 왼쪽으로">‹</button>
        <ul class="aw-strip" data-strip aria-label="우리 반 작품 선반"></ul>
        <button type="button" class="aw-arrow" data-scroll="1" aria-label="선반 오른쪽으로">›</button>
      </div>
    </section>

    <section class="aw-lib" aria-label="전체 작품">
      <div class="aw-lib__bar">
        <div class="aw-chips" role="group" aria-label="거르기 (여러 개 함께 켤 수 있어요)">
          ${CHIPS.map((c) => `<button type="button" class="aw-chip" data-chip="${c}">${c}</button>`).join('')}
        </div>
        <label for="aw-search" class="visually-hidden">제목, 화가로 찾기</label>
        <input id="aw-search" class="aw-search" type="search" placeholder="제목, 화가로 찾기" value="${esc(view.text)}" />
        <span class="aw-spacer"></span>
        <button type="button" class="aw-btn" data-dedupe hidden></button>
        <button type="button" class="aw-btn" data-add-visible>보이는 작품 모두 담기</button>
        <button type="button" class="aw-btn aw-btn--dark" data-new>+ 작품 직접 추가</button>
      </div>
      <p class="aw-result" data-result></p>
      <ul class="aw-grid" data-grid></ul>
    </section>
    <p class="aw-saved-toast" data-saved role="status" aria-live="polite"></p>`

  const $ = (sel) => panel.querySelector(sel)
  const grid = $('[data-grid]')
  const strip = $('[data-strip]')
  const rcInput = $('#aw-rcount')

  function flashSaved(text = '저장됨 ✓') {
    const el = $('[data-saved]')
    el.textContent = text
    el.classList.add('is-on')
    clearTimeout(el._t)
    el._t = setTimeout(() => el.classList.remove('is-on'), 1600)
  }

  // ── 위 선반
  function drawShelf() {
    const list = shelfArtworks()
    $('[data-shelf-count]').textContent = `${list.length}점`
    panel.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === show.mode)))
    $('[data-random-box]').hidden = show.mode !== 'random'
    const n = list.length
    $('[data-shelf-note]').textContent =
      show.mode === 'random'
        ? `학생마다 ${Math.min(show.randomCount, n)}점씩 무작위`
        : n > MAX_CARDS
          ? `학생 카드는 ${MAX_CARDS}장씩 무작위`
          : ''
    $('[data-clear]').disabled = !n
    strip.innerHTML = n
      ? list
          .map((a) => {
            const t = displayTitle(a)
            return `<li class="aw-shelf__item" data-shelf-id="${esc(a.id)}">
              <span class="aw-shelf__img"><img ${artImgAttrs(a, { width: 250, title: t })} alt="" draggable="false"></span>
              <span class="aw-shelf__name" title="${esc(t)}">${esc(t)}</span>
              <button type="button" class="aw-shelf__x" data-remove="${esc(a.id)}" aria-label="${esc(t)} 선반에서 빼기">×</button>
            </li>`
          })
          .join('')
      : '<li class="aw-shelf__empty">아래에서 작품을 눌러 담아 보세요</li>'
    updateArrows()
  }
  function updateArrows() {
    const [left, right] = panel.querySelectorAll('[data-scroll]')
    const max = strip.scrollWidth - strip.clientWidth
    left.disabled = strip.scrollLeft <= 1
    right.disabled = strip.scrollLeft >= max - 1
  }
  strip.addEventListener('scroll', updateArrows, { passive: true })

  // ── 아래 전체 작품
  function filtered() {
    const q = view.text.trim().toLowerCase()
    const regions = [...view.chips].filter((c) => REGIONS[c]).flatMap((c) => REGIONS[c])
    const wantMine = view.chips.has('내 작품')
    return items().filter((it) => {
      if (view.chips.size) {
        const hit = regions.includes(field(it, 'region') ?? '') || (wantMine && isMineDirect(it))
        if (!hit) return false
      }
      if (q && ![titleOf(it), field(it, 'title'), field(it, 'artist')].some((v) => String(v ?? '').toLowerCase().includes(q))) return false
      return true
    })
  }

  function cardHtml(it) {
    const on = onShelf(it)
    const t = titleOf(it)
    const img = { presetId: field(it, 'presetId'), thumbUrl: field(it, 'thumbUrl'), imageUrl: field(it, 'imageUrl') }
    const meta = [field(it, 'artist'), field(it, 'year')].filter(Boolean).join(' · ')
    return `<li class="aw-card${on ? ' is-on' : ''}" data-key="${esc(it.key)}" role="button" tabindex="0" aria-pressed="${on}"
                aria-label="${esc(t)}${on ? ', 담김' : ''}. 누르면 ${on ? '빼요' : '우리 반 선반에 담아요'}">
      <span class="aw-card__img">
        ${img.presetId || img.thumbUrl || img.imageUrl ? `<img ${artImgAttrs(img, { width: 500, title: t })} alt="" draggable="false">` : ''}
        ${on ? '<span class="aw-card__check" aria-hidden="true">✓</span>' : ''}
      </span>
      <span class="aw-card__body">
        <span class="aw-card__text">
          <span class="aw-card__title">${esc(t)}</span>
          <span class="aw-card__meta">${esc(meta)}${it.artwork && it.artwork.ownerUid !== me ? ' · 다른 선생님' : ''}</span>
        </span>
        <button type="button" class="aw-card__set" data-settings="${esc(it.key)}" aria-label="${esc(t)} 설정">설정</button>
      </span>
    </li>`
  }

  function drawGrid() {
    const list = filtered()
    $('[data-result]').textContent = `${list.length}점${view.chips.size || view.text ? ' (거른 결과)' : ''}`
    panel.querySelectorAll('[data-chip]').forEach((b) => b.setAttribute('aria-pressed', String(view.chips.has(b.dataset.chip))))
    grid.innerHTML = list.length ? list.map(cardHtml).join('') : '<li class="aw-empty">찾는 작품이 없어요.</li>'
  }

  function redraw() {
    drawShelf()
    drawGrid()
    drawDedupe()
  }

  // ── 겹치는 작품: 직접 추가한 작품(presetId 없음) 중 교과서 명화와 같은 그림
  //    (위키미디어 파일 이름이 같거나, 괄호를 뺀 제목이 같음. 예: 첫 구현의 [예시 작품] 8점)
  const wmFile = (u) => {
    const m = /\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/.exec(u ?? '') || /File:([^?#]+)/.exec(u ?? '')
    return m ? decodeURIComponent(m[1]).replace(/ /g, '_').toLowerCase() : ''
  }
  const bareTitle = (t) => String(t ?? '').replace(/\(.*?\)/g, '').replace(/\s+/g, '')
  function duplicates() {
    const byFile = new Map(presets.map((p) => [wmFile(p.sourceUrl), p]))
    const byTitle = new Map(presets.map((p) => [bareTitle(p.titleKo), p]))
    return [...byId.values()]
      .filter((a) => a.ownerUid === me && !a.presetId && !a.replacedBy)
      .map((a) => ({ a, p: byFile.get(wmFile(a.imageUrl)) ?? byTitle.get(bareTitle(a.title)) }))
      .filter((d) => d.p)
  }
  function drawDedupe() {
    const btn = $('[data-dedupe]')
    const n = duplicates().length
    btn.hidden = !n
    btn.textContent = `겹치는 작품 ${n}점 정리`
  }

  async function dedupe(btn) {
    const dups = duplicates()
    if (!dups.length) return
    const list = dups.map(({ a, p }) => `「${displayTitle(a)}」→「${p.titleKo}」`).join(' · ')
    if (!(await confirmBox({ title: `겹치는 작품 ${dups.length}점을 정리할까요?`, message: `직접 추가한 작품 중 교과서 명화와 같은 그림이에요. 모든 반 선반에서 교과서 명화로 바꾸고, 겹치는 작품은 삭제해요(학생 감상 기록이 있는 작품은 기록을 위해 숨겨만 둬요). ${list}`, ok: '정리하기' }))) return
    btn.disabled = true
    btn.textContent = '정리하는 중…'
    try {
      // 감상 기록이 가리키는 작품 (보관한 반 포함)
      const allClasses = [...(ctx.classes ?? []), ...(ctx.archivedClasses ?? [])]
      const used = new Set()
      for (const c of allClasses) for (const s of await listClassSessions(c.classCode)) used.add(s.artworkId)
      // 겹치는 작품 → 교과서 명화 문서 (없으면 만듦)
      const swap = new Map()
      for (const { a, p } of dups) swap.set(a.id, (await ensureArtwork({ artwork: null, preset: p })).id)
      const swapIds = (ids) => [...new Set(ids.map((id) => swap.get(id) ?? id))]
      // 모든 반 선반에서 바꿈
      for (const c of allClasses) {
        const isCur = c.classCode === cls.classCode
        const s = isCur ? show : normalizeArtworkShow(c)
        if (!s.artworkIds.some((id) => swap.has(id))) continue
        const next = { ...s, artworkIds: swapIds(s.artworkIds) }
        if (isCur) {
          show = next
          await saveShow()
        } else {
          await updateArtworkShow(c.classCode, next)
          c.artworkShow = normalizeArtworkShow({ artworkShow: next })
          delete c.artworkIds
        }
      }
      // 겹치는 작품: 기록이 없으면 삭제, 있으면 숨김
      let removed = 0
      let hidden = 0
      for (const { a } of dups) {
        if (used.has(a.id)) {
          await updateArtwork(a.id, { replacedBy: swap.get(a.id) })
          a.replacedBy = swap.get(a.id)
          hidden++
        } else {
          await deleteArtwork(a.id)
          byId.delete(a.id)
          removed++
        }
      }
      redraw()
      flashSaved(`겹치는 작품 정리: 삭제 ${removed}점${hidden ? ` · 기록이 있어 숨김 ${hidden}점` : ''} ✓`)
    } catch (err) {
      console.error(err)
      ctx.notify('다 정리하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
      redraw()
    } finally {
      btn.disabled = false
    }
  }

  // ── 담기 / 빼기
  async function ensureArtwork(it) {
    if (it.artwork) return it.artwork
    // 교과서 명화를 처음 담음 → 내 작품 문서 만들기 (이미 있으면 presetId로 찾아 씀)
    const found = byPreset().get(it.preset.presetId)
    if (found) return found
    const data = presetToArtwork(it.preset)
    const id = await createArtwork(data, me)
    const artwork = { id, ...data, ownerUid: me, createdAt: { toMillis: () => Date.now() } }
    byId.set(id, artwork)
    return artwork
  }

  // 담기/빼기는 화면에 바로 반영하고 저장은 차례로 (빠르게 여러 번 눌러도 빠지지 않게).
  // 교과서 명화 문서를 만드는 동안만 그 카드를 잠금
  const creating = new Set()
  async function toggleCard(card) {
    const key = card.dataset.key
    if (creating.has(key)) return
    const it = items().find((x) => x.key === key)
    if (!it) return
    const adding = !onShelf(it)
    let artwork = it.artwork
    if (!artwork) {
      creating.add(key)
      card.classList.add('is-busy')
      try {
        artwork = await ensureArtwork(it)
      } catch (err) {
        console.error(err)
        ctx.notify('작품을 담지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.')
        card.classList.remove('is-busy')
        return
      } finally {
        creating.delete(key)
      }
    }
    const ids = new Set(show.artworkIds)
    if (adding) ids.add(artwork.id)
    else ids.delete(artwork.id)
    show = { ...show, artworkIds: [...ids] }
    const hadFocus = card.contains(document.activeElement)
    redraw()
    if (adding) strip.scrollTo({ left: strip.scrollWidth, behavior: 'smooth' })
    if (hadFocus) grid.querySelector(`[data-key="${CSS.escape(artwork.id)}"]`)?.focus({ preventScroll: true })
    try {
      await saveShow()
      flashSaved(adding ? '담았어요 · 저장됨 ✓' : '뺐어요 · 저장됨 ✓')
    } catch (err) {
      console.error(err)
      ctx.notify('저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.')
      show = normalizeArtworkShow(cls) // 마지막으로 저장된 상태로
      redraw()
    }
  }

  async function removeFromShelf(id) {
    show = { ...show, artworkIds: show.artworkIds.filter((x) => x !== id) }
    redraw()
    try {
      await saveShow()
      flashSaved('뺐어요 · 저장됨 ✓')
    } catch (err) {
      console.error(err)
      ctx.notify('저장하지 못했어요. 다시 해 주세요.')
    }
  }

  async function setMode(next) {
    show = { ...show, ...next }
    drawShelf()
    try {
      await saveShow()
      flashSaved()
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
        flashSaved()
      },
      onDeleted: async (id) => {
        byId.delete(id)
        if (show.artworkIds.includes(id)) await removeFromShelf(id)
        else redraw()
      },
    })
  }

  // ── 이벤트
  panel.addEventListener('click', async (e) => {
    const b = e.target.closest('button')
    if (b?.dataset.settings) {
      e.stopPropagation() // [설정]은 담기/빼기가 아님
      return openDrawer(items().find((x) => x.key === b.dataset.settings))
    }
    if (b?.dataset.remove) return removeFromShelf(b.dataset.remove)
    if (b?.dataset.scroll) {
      strip.scrollBy({ left: Number(b.dataset.scroll) * strip.clientWidth * 0.8, behavior: 'smooth' })
      return
    }
    if (b?.dataset.mode) {
      if (b.dataset.mode === 'selected') return show.mode !== 'selected' && setMode({ mode: 'selected' })
      if (show.mode !== 'random') setMode({ mode: 'random', randomPool: 'selected', randomCount: show.randomCount })
      return rcInput.focus()
    }
    if (b?.dataset.chip) {
      const c = b.dataset.chip
      view.chips.has(c) ? view.chips.delete(c) : view.chips.add(c)
      return drawGrid()
    }
    if (b && 'clear' in b.dataset) {
      const n = show.artworkIds.length
      if (!n || !(await confirmBox({ title: `${n}점을 모두 뺄까요?`, message: '우리 반 선반이 비면 학생 화면에 보일 작품이 없어요.', ok: '모두 빼기' }))) return
      show = { ...show, artworkIds: [] }
      redraw()
      try {
        await saveShow()
        flashSaved('모두 뺐어요 · 저장됨 ✓')
      } catch (err) {
        console.error(err)
        ctx.notify('저장하지 못했어요. 다시 해 주세요.')
      }
      return
    }
    if (b && 'addVisible' in b.dataset) return addVisible(b)
    if (b && 'dedupe' in b.dataset) return dedupe(b)
    if (b && 'new' in b.dataset) return openDrawer(null)
    const card = e.target.closest('.aw-card')
    if (card && !b) toggleCard(card)
  })
  grid.addEventListener('keydown', (e) => {
    const card = e.target.closest('.aw-card')
    if (!card || e.target !== card) return // [설정] 버튼의 Enter는 그대로
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggleCard(card)
    }
  })

  async function addVisible(btn) {
    const todo = filtered().filter((it) => !onShelf(it))
    if (!todo.length) return ctx.notify('보이는 작품은 이미 모두 담겨 있어요.')
    if (!(await confirmBox({ title: `${todo.length}점을 담을까요?`, message: '지금 거르기·검색으로 보이는 작품을 모두 우리 반 선반에 담아요.', ok: '모두 담기' }))) return
    btn.disabled = true
    const label = btn.textContent
    btn.textContent = '담는 중…'
    try {
      // 교과서 명화는 문서를 만들어야 해서 5개씩 나눠 처리
      const ids = new Set(show.artworkIds)
      for (let i = 0; i < todo.length; i += 5) {
        const made = await Promise.all(todo.slice(i, i + 5).map(ensureArtwork))
        made.forEach((a) => ids.add(a.id))
        btn.textContent = `담는 중… ${Math.min(i + 5, todo.length)}/${todo.length}`
      }
      show = { ...show, artworkIds: [...ids] }
      redraw()
      await saveShow()
      flashSaved(`${todo.length}점 담았어요 · 저장됨 ✓`)
    } catch (err) {
      console.error(err)
      ctx.notify('다 담지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
      redraw()
    } finally {
      btn.disabled = false
      btn.textContent = label
    }
  }

  let rcTimer = null
  rcInput.addEventListener('input', () => {
    clearTimeout(rcTimer)
    const n = Math.round(Number(rcInput.value))
    if (!Number.isInteger(n) || n < RANDOM_MIN || n > RANDOM_MAX) return
    rcTimer = setTimeout(() => setMode({ randomCount: n }), 500)
  })
  $('#aw-search').addEventListener('input', (e) => {
    view.text = e.target.value
    drawGrid()
  })
  $('[data-class-select]').addEventListener('change', (e) => {
    const global = document.querySelector('#class-select')
    const next = e.target.value
    e.target.value = cls.classCode // 실제로 바뀌면 화면을 새로 그림
    if (!global) return
    global.value = next
    global.dispatchEvent(new Event('change', { bubbles: true }))
  })

  // 그림을 못 불러오면 다시 시도·회색 칸은 src/lib/image.js가 함께 처리 (data-art)

  redraw()
}
