// [반 설정] 안의 "지금 고른 반" 설정 (기능명세 5-2)
// - 공개 작품 고르기(최대 8점, 카드 순서 바꾸기)
// - 작품 고르기 방식(카드만 / 카드+전체 목록)
// - 갤러리(열기, 올리기 방식, 이름 표시)
// - 루미 대화 횟수(최소·최대)
import { esc } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { listArtworks, updateClassSettings } from '../lib/store.js'

const MAX_ARTWORKS = 8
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

  let library = []
  try {
    library = await listArtworks()
  } catch (err) {
    console.error(err)
  }
  const byId = new Map(library.map((a) => [a.id, a]))
  const introKey = cls.gradeLevel >= 5 ? 'g56' : 'g34'

  // 편집 중인 값 (저장 전까지는 화면에만)
  let chosen = (cls.artworkIds ?? []).filter((id) => byId.has(id)).slice(0, MAX_ARTWORKS)
  const missing = (cls.artworkIds ?? []).length - chosen.length
  const gallery = { open: true, postMode: 'student', nameDisplay: 'nickname', ...(cls.gallery ?? {}) }
  const lumi = { minTurns: 3, maxTurns: 7, connectTurns: 3, ...(cls.lumi ?? {}) }

  host.innerHTML = `
    <section class="section">
      <h3>「${esc(cls.name)}」 설정 <span class="sub mono">${esc(cls.classCode)} · ${esc(cls.gradeLevel)}학년</span></h3>
      <form class="form form--wide" data-form novalidate>

        <fieldset class="field">
          <legend>공개 작품 <span class="sub">(최대 ${MAX_ARTWORKS}점, 위에서부터 카드 순서)</span></legend>
          ${missing > 0 ? `<p class="warn">지워진 작품 ${missing}점은 목록에서 빠졌어요. 저장하면 반영돼요.</p>` : ''}
          <ol class="chosen" data-chosen></ol>
          <details class="picker" ${chosen.length ? '' : 'open'}>
            <summary>작품 라이브러리에서 고르기</summary>
            <div class="toolbar">
              <label for="cs-search" class="visually-hidden">작품 찾기</label>
              <input id="cs-search" type="search" placeholder="제목·작가로 찾기" />
            </div>
            <ul class="pick-grid" data-picker></ul>
          </details>
        </fieldset>

        <fieldset class="field">
          <legend>작품 고르기 방식</legend>
          <div class="choice">
            ${radio('chooseMode', 'card', cls.chooseMode !== 'card_and_list', '카드만')}
            ${radio('chooseMode', 'card_and_list', cls.chooseMode === 'card_and_list', '카드 + 전체 목록')}
          </div>
          <p class="help">카드는 그림의 일부분만 보여 줘요. 전체 목록을 켜면 학생이 썸네일을 보고 직접 고를 수도 있어요(제목·작가는 숨김).</p>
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

  const form = host.querySelector('[data-form]')
  const chosenBox = host.querySelector('[data-chosen]')
  const pickerBox = host.querySelector('[data-picker]')
  const search = host.querySelector('#cs-search')
  const error = host.querySelector('[data-error]')
  const dirtyNote = host.querySelector('[data-dirty]')
  const galleryMore = host.querySelector('[data-gallery-more]')

  const markDirty = () => (dirtyNote.hidden = false)
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  const introNote = (a) =>
    a.intro?.reviewed?.[introKey] === true && a.intro?.[introKey]
      ? ''
      : `<span class="badge badge--off">${cls.gradeLevel >= 5 ? '5~6' : '3~4'}학년 소개 글 검수 전</span>`

  function drawChosen() {
    if (!chosen.length) {
      chosenBox.innerHTML = '<li class="chosen__empty">아직 고른 작품이 없어요. 아래 라이브러리에서 [추가]를 눌러 주세요.</li>'
    } else {
      chosenBox.innerHTML = chosen
        .map((id, i) => {
          const a = byId.get(id)
          return `<li class="chosen__item">
            <span class="chosen__num">${i + 1}</span>
            <img src="${esc(sizedImage(a.imageUrl, 250))}" alt="" loading="lazy">
            <span class="chosen__text"><b>${esc(a.title)}</b> <span class="muted">${esc(a.artist)}</span> ${introNote(a)}</span>
            <span class="chosen__actions">
              <button type="button" class="btn btn--small" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="${esc(a.title)} 위로">↑</button>
              <button type="button" class="btn btn--small" data-down="${i}" ${i === chosen.length - 1 ? 'disabled' : ''} aria-label="${esc(a.title)} 아래로">↓</button>
              <button type="button" class="btn btn--small" data-remove="${i}">빼기</button>
            </span>
          </li>`
        })
        .join('')
    }
    drawPicker()
  }

  function drawPicker() {
    const q = search.value.trim().toLowerCase()
    const full = chosen.length >= MAX_ARTWORKS
    const list = library.filter((a) => !q || [a.title, a.artist].some((v) => String(v ?? '').toLowerCase().includes(q)))
    pickerBox.innerHTML = list.length
      ? list
          .map((a) => {
            const isChosen = chosen.includes(a.id)
            return `<li class="pick">
              <img src="${esc(sizedImage(a.imageUrl, 250))}" alt="" loading="lazy">
              <span class="pick__title">${esc(a.title)}</span>
              <span class="pick__artist muted">${esc(a.artist)}</span>
              <button type="button" class="btn btn--small" data-add="${esc(a.id)}" ${isChosen || full ? 'disabled' : ''}>
                ${isChosen ? '고름' : full ? '8점 가득' : '추가'}</button>
            </li>`
          })
          .join('')
      : `<li class="placeholder-text">${library.length ? '찾는 작품이 없어요.' : '라이브러리에 작품이 없어요. [작품] 탭에서 먼저 넣어 주세요.'}</li>`
  }

  function syncGallery() {
    galleryMore.hidden = !form.elements.galleryOpen.checked
  }

  host.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b || b.type === 'submit') return
    const swap = (i, j) => ([chosen[i], chosen[j]] = [chosen[j], chosen[i]])
    if (b.dataset.add) chosen.push(b.dataset.add)
    else if (b.dataset.up) swap(+b.dataset.up, +b.dataset.up - 1)
    else if (b.dataset.down) swap(+b.dataset.down, +b.dataset.down + 1)
    else if (b.dataset.remove) chosen.splice(+b.dataset.remove, 1)
    else return
    markDirty()
    drawChosen()
    // 순서를 바꾼 뒤에도 같은 작품의 버튼에 초점 유지
    const keep = b.dataset.up ? `[data-up="${+b.dataset.up - 1}"]` : b.dataset.down ? `[data-down="${+b.dataset.down + 1}"]` : null
    if (keep) host.querySelector(keep)?.focus()
  })
  search.addEventListener('input', drawPicker)
  form.addEventListener('change', () => {
    markDirty()
    syncGallery()
  })

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    const f = form.elements
    const minTurns = Number(f.minTurns.value)
    const maxTurns = Number(f.maxTurns.value)
    if (!Number.isInteger(minTurns) || minTurns < MIN_TURNS_FLOOR || minTurns > MAX_TURNS_CEIL)
      return showError(`최소 횟수는 ${MIN_TURNS_FLOOR}~${MAX_TURNS_CEIL}로 넣어 주세요.`), f.minTurns.focus()
    if (!Number.isInteger(maxTurns) || maxTurns < minTurns || maxTurns > MAX_TURNS_CEIL)
      return showError(`최대 횟수는 최소 횟수(${minTurns}) 이상, ${MAX_TURNS_CEIL} 이하로 넣어 주세요.`), f.maxTurns.focus()

    const settings = {
      artworkIds: [...chosen],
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
      ctx.notify(`「${cls.name}」 설정을 저장했어요.`)
      await ctx.reloadClasses(cls.classCode) // 화면을 저장된 값으로 다시 그림
    } catch (err) {
      console.error(err)
      showError('저장하지 못했어요. 인터넷 연결과 Firestore 보안 규칙을 확인해 주세요.')
      if (btn) btn.disabled = false
    }
  })

  drawChosen()
  syncGallery()
}
