// [작품] 탭 (기능명세 5-4)
// 맨 위 전환: [우리 반에 보여 줄 작품](처음 열 때) [작품 목록 관리] [교과서 명화]
// - 우리 반에 보여 줄 작품: artworkShowPanel.js (classes.artworkShow, 예전 [반 설정]에 있던 것)
// - 작품 목록 관리: 모든 교사가 함께 보는 작품 라이브러리. 썸네일 격자 + 검색, 내 작품만 보기
//   · 추가/수정: 만든 교사만. 다른 교사의 작품은 보기만
//   · 카드용 부분 영역(cardCrop): 미리보기 위에서 드래그
// - 교과서 명화: presetLibrary.js
// 수정 화면은 "준비 덜 됨 → 빠진 것"에서 열면 그 칸으로 바로 감(focus)
import { esc } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { normalizeCrop } from '../lib/crop.js'
import { listArtworks, createArtwork, updateArtwork, deleteArtwork } from '../lib/store.js'
import { callApi } from '../lib/api.js'
import { createCropPicker } from './cropPicker.js'
import { renderPresetLibrary } from './presetLibrary.js'
import { displayTitle } from '../lib/artwork.js'
import { renderShowPanel } from './artworkShowPanel.js'

const THUMB = 500
const VIEWS = [
  ['show', '우리 반에 보여 줄 작품'],
  ['mine', '작품 목록 관리'],
  ['presets', '교과서 명화'],
]
let lastView = 'show' // 탭을 다시 열 때 보던 화면 (수정 화면은 빼고)
let current = null // { view, showShow } 지금 그려진 화면

function reviewBadges(a) {
  const r = a.intro?.reviewed ?? {}
  const badge = (on, label) =>
    `<span class="badge ${on ? '' : 'badge--off'}">${label} ${on ? '검수 완료' : '검수 전'}</span>`
  return badge(r.g34 === true && !!a.intro?.g34, '3~4') + badge(r.g56 === true && !!a.intro?.g56, '5~6')
}

/**
 * @param reason 'tab'(탭을 열 때) | 'class'(위에서 반을 바꿨을 때)
 */
export async function render(panel, ctx, reason = 'tab') {
  // 반을 바꿨을 때: 반마다 다른 "우리 반에 보여 줄 작품"만 다시 그림 (목록·수정 화면은 반과 상관없음)
  if (reason === 'class' && current?.panel === panel) {
    if (current.view === 'show') current.showShow()
    return
  }

  let artworks = []
  let filter = { text: '', mineOnly: false }
  let cropPicker = null
  let view = lastView
  current = { panel, view, showShow }

  const setView = (v) => {
    view = v
    current.view = v
    if (v !== 'editor') lastView = v
    if (v !== 'show') ctx.setLeaveGuard?.(null)
  }

  const viewSwitch = () => `
    <div class="view-switch" role="group" aria-label="작품 화면">
      ${VIEWS.map(([v, label]) => `<button type="button" class="nbtn" data-view-switch="${v}" aria-pressed="${view === v}">${label}</button>`).join('')}
    </div>`

  function bindViewSwitch() {
    panel.querySelectorAll('[data-view-switch]').forEach((b) =>
      b.addEventListener('click', async () => {
        const next = b.dataset.viewSwitch
        if (next === view) return
        if (ctx.leaveGuard && !(await ctx.leaveGuard())) return
        ctx.setLeaveGuard?.(null)
        if (next === 'show') showShow()
        else if (next === 'presets') showPresets()
        else showList()
      }),
    )
  }

  // ══ 우리 반에 보여 줄 작품 ══
  async function showShow() {
    cropPicker?.destroy()
    cropPicker = null
    setView('show')
    panel.innerHTML = `<h2>작품</h2>${viewSwitch()}<div data-show></div>`
    bindViewSwitch()
    await renderShowPanel(panel.querySelector('[data-show]'), ctx, {
      openEditor: (artwork, focus) => showEditor(artwork, { focus, back: 'show' }),
    })
  }

  // ══ 교과서 명화 ══
  async function showPresets() {
    cropPicker?.destroy()
    cropPicker = null
    setView('presets')
    panel.innerHTML = `<h2>작품</h2>${viewSwitch()}<div data-presets></div>`
    bindViewSwitch()
    if (!artworks.length) artworks = await listArtworks().catch(() => [])
    await renderPresetLibrary(panel.querySelector('[data-presets]'), ctx, {
      myArtworks: artworks.filter((a) => a.ownerUid === ctx.user.uid),
      onAdded: (artwork) => {
        if (!artworks.some((a) => a.id === artwork.id)) artworks.unshift(artwork)
        showEditor(artwork, { back: 'mine' })
      },
    })
  }

  // ══ 작품 목록 관리 ══
  async function showList() {
    cropPicker?.destroy()
    cropPicker = null
    setView('mine')
    panel.innerHTML = `
      <h2>작품</h2>
      ${viewSwitch()}
      <p class="help">모든 선생님이 함께 보는 작품 라이브러리예요. 작품은 만든 선생님만 고칠 수 있어요.
        저작권이 끝났거나 공개 이용이 허락된 그림만 넣어 주세요 (국립중앙박물관 e뮤지엄, 메트로폴리탄·시카고 미술관 Open Access, 위키미디어 커먼즈).</p>
      <div class="toolbar">
        <label for="aw-search" class="visually-hidden">작품 찾기</label>
        <input id="aw-search" type="search" placeholder="제목·작가·소장처로 찾기" value="${esc(filter.text)}" />
        <label class="check"><input type="checkbox" data-mine ${filter.mineOnly ? 'checked' : ''}> 내 작품만</label>
        <span class="toolbar__spacer"></span>
        <button type="button" class="btn btn--primary" data-new>+ 새 작품</button>
      </div>
      <div data-grid><p class="placeholder-text">불러오는 중이에요…</p></div>`

    const grid = panel.querySelector('[data-grid]')
    panel.querySelector('#aw-search').addEventListener('input', (e) => {
      filter.text = e.target.value
      drawGrid()
    })
    panel.querySelector('[data-mine]').addEventListener('change', (e) => {
      filter.mineOnly = e.target.checked
      drawGrid()
    })
    panel.querySelector('[data-new]').addEventListener('click', () => showEditor(null))
    bindViewSwitch()
    grid.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-id]')
      if (tile) showEditor(artworks.find((a) => a.id === tile.dataset.id))
    })

    function drawGrid() {
      const q = filter.text.trim().toLowerCase()
      const list = artworks.filter(
        (a) =>
          (!filter.mineOnly || a.ownerUid === ctx.user.uid) &&
          (!q || [a.title, a.artist, a.collection, a.year].some((v) => String(v ?? '').toLowerCase().includes(q))),
      )
      if (!artworks.length) {
        grid.innerHTML = '<p class="placeholder-text">아직 작품이 없어요. [+ 새 작품]이나 [교과서 명화]에서 추가해 보세요.</p>'
        return
      }
      if (!list.length) {
        grid.innerHTML = '<p class="placeholder-text">찾는 작품이 없어요.</p>'
        return
      }
      grid.innerHTML = `
        <p class="help">${list.length}점</p>
        <ul class="art-grid">
          ${list
            .map(
              (a) => `<li>
                <button type="button" class="art-tile" data-id="${esc(a.id)}">
                  <img src="${esc(sizedImage(a.imageUrl, THUMB))}" alt="" loading="lazy">
                  <span class="art-tile__title">${esc(a.title)}</span>
                  <span class="art-tile__artist">${esc(a.artist)}${a.year ? ` · ${esc(a.year)}` : ''}</span>
                  <span class="art-tile__badges">
                    ${a.ownerUid === ctx.user.uid ? '<span class="badge badge--mine">내 작품</span>' : ''}
                    ${reviewBadges(a)}
                  </span>
                </button>
              </li>`,
            )
            .join('')}
        </ul>`
    }

    try {
      artworks = await listArtworks()
      drawGrid()
    } catch (err) {
      console.error(err)
      grid.innerHTML = '<p class="form-error">작품 목록을 불러오지 못했어요. 인터넷 연결과 Firestore 보안 규칙을 확인해 주세요.</p>'
    }
  }

  // ══ 추가 / 수정 / 보기 ══
  function showEditor(artwork, { focus = null, back = 'mine' } = {}) {
    setView('editor')
    const goBack = () => (back === 'show' ? showShow() : showList())
    const isNew = !artwork
    const mine = isNew || artwork.ownerUid === ctx.user.uid
    const a = artwork ?? { intro: { reviewed: {} } }
    const intro = a.intro ?? {}
    const reviewed = intro.reviewed ?? {}
    let dirty = false

    panel.innerHTML = `
      <div class="editor-head">
        <button type="button" class="btn btn--ghost" data-back>← ${back === 'show' ? '우리 반에 보여 줄 작품' : '목록'}으로</button>
        <h2>${isNew ? '새 작품' : mine ? '작품 고치기' : '작품 보기'}</h2>
      </div>
      ${mine ? '' : '<p class="notice">다른 선생님이 만든 작품이라 볼 수만 있어요. [우리 반에 보여 줄 작품]에서 고를 수는 있어요.</p>'}
      ${a.note ? `<p class="teacher-check">선생님 확인: ${esc(a.note)}</p>` : ''}
      ${a.presetId ? `<p class="help">교과서 명화(${esc(a.presetId)})에서 가져온 작품이에요. 카드 영역, 루미 참고 메모, 소개 글을 채워 주세요.</p>` : ''}

      <form class="art-form" novalidate>
        <fieldset class="art-form__grid" ${mine ? '' : 'disabled'}>
          <div class="art-form__col">
            <div class="field">
              <label for="aw-image">이미지 URL <span class="req">*</span></label>
              <input id="aw-image" name="imageUrl" type="url" inputmode="url" placeholder="https://…jpg" value="${esc(a.imageUrl ?? '')}" />
              <p class="help">그림 파일 자체의 주소(…jpg, …png)를 넣어 주세요. 위키미디어 커먼즈는 파일 페이지의 "원본 파일" 링크 주소예요.</p>
            </div>
            <div class="field">
              <span class="field__label">카드용 부분 영역</span>
              <div data-crop></div>
            </div>
          </div>

          <div class="art-form__col">
            <div class="field-row">
              <div class="field"><label for="aw-title">제목 <span class="req">*</span> <span class="sub">(한글, 학생에게 보여요)</span></label>
                <input id="aw-title" name="title" type="text" maxlength="60" value="${esc(a.titleKo || a.title || '')}" /></div>
              <div class="field"><label for="aw-artist">작가 <span class="req">*</span></label>
                <input id="aw-artist" name="artist" type="text" maxlength="40" value="${esc(a.artist ?? '')}" /></div>
            </div>
            <div class="field-row">
              <div class="field"><label for="aw-year">연도</label>
                <input id="aw-year" name="year" type="text" maxlength="30" placeholder="예: 18세기 후반" value="${esc(a.year ?? '')}" /></div>
              <div class="field"><label for="aw-collection">소장처</label>
                <input id="aw-collection" name="collection" type="text" maxlength="60" value="${esc(a.collection ?? '')}" /></div>
            </div>
            <div class="field-row">
              <div class="field"><label for="aw-license">라이선스</label>
                <input id="aw-license" name="license" type="text" maxlength="60" placeholder="예: Public Domain, CC0, 공공누리 제1유형" value="${esc(a.license ?? '')}" /></div>
              <div class="field"><label for="aw-source">출처 링크</label>
                <input id="aw-source" name="sourceUrl" type="url" inputmode="url" placeholder="소장처·커먼즈 작품 페이지" value="${esc(a.sourceUrl ?? '')}" /></div>
            </div>
            <div class="field-row">
              <div class="field"><label for="aw-orig">원제목 <span class="sub">(선택)</span></label>
                <input id="aw-orig" name="titleOriginal" type="text" maxlength="120" placeholder="예: The Starry Night" value="${esc(a.titleOriginal ?? '')}" /></div>
              <div class="field"><label for="aw-credit">출처 표기 <span class="sub">(소개 글 단계에서 학생에게 보여요)</span></label>
                <input id="aw-credit" name="credit" type="text" maxlength="300" placeholder="비우면 작가·제목·연도·소장처·라이선스로 만들어요" value="${esc(a.credit ?? '')}" /></div>
            </div>

            <div class="field">
              <label for="aw-context">루미 참고 메모</label>
              <textarea id="aw-context" name="aiContext" rows="3" maxlength="600"
                placeholder="예: 가운데 씨름하는 두 사람, 둘레에 둥글게 앉은 구경꾼들, 아래쪽 엿판을 멘 소년">${esc(a.aiContext ?? '')}</textarea>
              <p class="help">⚠️ <b>그림에 보이는 것만</b> 적어 주세요. 작가·제목·시대·해석은 쓰지 않아요.
                루미가 학생 말이 그림의 어디를 가리키는지 이해하는 데만 쓰고, 학생에게 먼저 말하지 않아요.</p>
            </div>

            <div class="ai-draft">
              <button type="button" class="btn btn--secondary" data-draft>✨ AI로 소개 글 초안 만들기</button>
              <p class="help">제목·작가·연도·소장처·출처·루미 참고 메모를 바탕으로 두 학년용 초안을 채워요. 검수 완료는 직접 체크해 주세요.</p>
              <div class="check-list" data-check-list role="status" hidden></div>
            </div>

            <div class="field">
              <label for="aw-g34">3~4학년용 소개 글 <span class="sub">(3~4문장, 쉬운 낱말)</span></label>
              <textarea id="aw-g34" name="g34" rows="4" maxlength="800">${esc(intro.g34 ?? '')}</textarea>
              <label class="check"><input type="checkbox" name="reviewedG34" ${reviewed.g34 === true ? 'checked' : ''}> 검수 완료 (학생에게 보여요)</label>
            </div>
            <div class="field">
              <label for="aw-g56">5~6학년용 소개 글 <span class="sub">(5~6문장, 조형 요소·시대 배경)</span></label>
              <textarea id="aw-g56" name="g56" rows="5" maxlength="1200">${esc(intro.g56 ?? '')}</textarea>
              <label class="check"><input type="checkbox" name="reviewedG56" ${reviewed.g56 === true ? 'checked' : ''}> 검수 완료 (학생에게 보여요)</label>
            </div>
            <p class="help">소개 글은 <b>검수 완료</b>를 체크한 것만 학생에게 보여요. 사실(연도·소장처 등)은 원문(소장처 페이지)과 꼭 대조해 주세요.</p>
          </div>
        </fieldset>

        <p class="form-error" data-error role="alert" hidden></p>
        ${
          mine
            ? `<div class="row form-actions">
                 <button type="submit" class="btn btn--primary">저장</button>
                 ${isNew ? '' : '<button type="button" class="btn btn--ghost btn--danger" data-delete>작품 지우기</button>'}
               </div>`
            : ''
        }
      </form>`

    const form = panel.querySelector('.art-form')
    const f = form.elements
    const error = panel.querySelector('[data-error]')
    const showError = (msg, field) => {
      error.textContent = msg || ''
      error.hidden = !msg
      field?.focus()
    }

    cropPicker = createCropPicker(panel.querySelector('[data-crop]'), { onChange: () => (dirty = true) })
    cropPicker.setCrop(normalizeCrop(a.cardCrop))
    cropPicker.setImage(a.imageUrl)
    cropPicker.setDisabled(!mine)

    // 이미지 URL을 넣으면 미리보기 (입력을 멈추고 0.5초 뒤)
    let t = null
    f.imageUrl.addEventListener('input', () => {
      clearTimeout(t)
      t = setTimeout(() => cropPicker.setImage(f.imageUrl.value.trim()), 500)
    })
    form.addEventListener('input', () => (dirty = true))

    // ── AI로 소개 글 초안 (/api/intro-draft). 저장하지 않고 칸만 채움, 검수 완료는 자동으로 하지 않음
    const draftBtn = panel.querySelector('[data-draft]')
    const checkList = panel.querySelector('[data-check-list]')
    draftBtn?.addEventListener('click', async () => {
      showError('')
      const v = (name) => f[name].value.trim()
      if (!v('title') || !v('artist')) return showError('초안을 만들려면 제목과 작가를 먼저 넣어 주세요.', v('title') ? f.artist : f.title)
      if ((v('g34') || v('g56')) && !confirm('지금 쓴 소개 글을 AI 초안으로 바꿀까요?')) return

      const label = draftBtn.textContent
      draftBtn.disabled = true
      draftBtn.textContent = '초안을 만드는 중… (최대 30초)'
      try {
        const draft = await callApi('intro-draft', {
          artwork: {
            title: v('title'), artist: v('artist'), year: v('year'),
            collection: v('collection'), sourceUrl: v('sourceUrl'), aiContext: v('aiContext'),
          },
        })
        f.g34.value = draft.g34 ?? ''
        f.g56.value = draft.g56 ?? ''
        // 새 글이 들어왔으므로 검수 완료는 꺼 둠 (교사가 확인한 뒤 직접 체크)
        f.reviewedG34.checked = false
        f.reviewedG56.checked = false
        dirty = true
        const items = (draft.check_list ?? []).filter(Boolean)
        checkList.hidden = false
        checkList.innerHTML = `
          <p class="check-list__title">🔍 사실 확인 필요 ${items.length ? `(${items.length})` : ''}</p>
          ${
            items.length
              ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
              : '<p>AI가 따로 표시한 문장은 없어요. 그래도 원문과 한 번 대조해 주세요.</p>'
          }
          <p class="help">원문(소장처 페이지)과 대조해 고친 뒤 검수 완료를 체크해 주세요. [확인 필요]라고 적힌 곳은 꼭 고쳐 주세요.</p>`
        ctx.notify('초안을 채웠어요. 사실을 확인한 뒤 검수 완료를 체크해 주세요.')
        f.g34.focus()
      } catch (err) {
        console.error(err)
        showError(err.message || 'AI 초안을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.')
      } finally {
        draftBtn.disabled = false
        draftBtn.textContent = label
      }
    })

    panel.querySelector('[data-back]').addEventListener('click', () => {
      if (dirty && mine && !confirm('저장하지 않은 내용이 있어요. 저장하지 않고 돌아갈까요?')) return
      goBack()
    })

    panel.querySelector('[data-delete]')?.addEventListener('click', async () => {
      if (!confirm(`「${a.title}」을(를) 지울까요?\n이 작품을 공개 작품으로 고른 반(다른 선생님 반 포함)에서도 보이지 않게 돼요.`)) return
      try {
        await deleteArtwork(a.id)
        ctx.notify('작품을 지웠어요.')
        goBack()
      } catch (err) {
        console.error(err)
        showError('지우지 못했어요. 다시 해 주세요.')
      }
    })

    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      if (!mine) return
      showError('')
      const v = (name) => f[name].value.trim()
      const data = {
        title: v('title'),
        titleKo: v('title'), // 학생에게 보이는 한글 제목
        titleOriginal: v('titleOriginal'),
        credit: v('credit'),
        artist: v('artist'),
        year: v('year'),
        collection: v('collection'),
        imageUrl: v('imageUrl'),
        license: v('license'),
        sourceUrl: v('sourceUrl'),
        aiContext: v('aiContext'),
        cardCrop: normalizeCrop(cropPicker.getCrop()),
        intro: {
          g34: v('g34'),
          g56: v('g56'),
          reviewed: { g34: f.reviewedG34.checked, g56: f.reviewedG56.checked },
        },
      }

      if (!data.title) return showError('제목을 넣어 주세요.', f.title)
      if (!data.artist) return showError('작가를 넣어 주세요.', f.artist)
      if (!/^https:\/\/\S+$/.test(data.imageUrl)) return showError('이미지 URL을 https:// 로 시작하는 주소로 넣어 주세요.', f.imageUrl)
      if (data.sourceUrl && !/^https?:\/\/\S+$/.test(data.sourceUrl)) return showError('출처 링크는 http(s):// 로 시작하는 주소로 넣어 주세요.', f.sourceUrl)
      if (data.intro.reviewed.g34 && !data.intro.g34) return showError('3~4학년용 소개 글이 비어 있어요. 글을 쓰거나 검수 완료를 꺼 주세요.', f.g34)
      if (data.intro.reviewed.g56 && !data.intro.g56) return showError('5~6학년용 소개 글이 비어 있어요. 글을 쓰거나 검수 완료를 꺼 주세요.', f.g56)

      // 라이선스·출처가 비어 있으면 저장 전 경고
      const missing = [!data.license && '라이선스', !data.sourceUrl && '출처 링크'].filter(Boolean)
      if (
        missing.length &&
        !confirm(`[${missing.join(', ')}] 칸이 비어 있어요.\n저작권이 끝났거나 공개 이용이 허락된 그림인지 꼭 확인해 주세요.\n그래도 저장할까요?`)
      ) {
        return (missing[0] === '라이선스' ? f.license : f.sourceUrl).focus()
      }

      const btn = e.submitter
      if (btn) btn.disabled = true
      try {
        if (isNew) await createArtwork(data, ctx.user.uid)
        else await updateArtwork(a.id, data)
        dirty = false
        ctx.notify(`「${data.title}」을(를) 저장했어요.`)
        goBack()
      } catch (err) {
        console.error(err)
        showError(
          err?.code === 'permission-denied'
            ? '저장할 권한이 없어요. 교사 가입이 됐는지, 보안 규칙을 게시했는지 확인해 주세요.'
            : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.',
        )
        if (btn) btn.disabled = false
      }
    })

    // "준비 덜 됨 → 빠진 것"에서 왔으면 그 칸으로
    focusField(focus)
  }

  function focusField(key) {
    const f = panel.querySelector('.art-form')?.elements
    if (!f) return
    const introKey = (ctx.currentClass?.gradeLevel ?? 4) >= 5 ? 'g56' : 'g34'
    const target =
      key === 'title' ? f.title
      : key === 'intro' ? f[introKey]
      : key === 'aiContext' ? f.aiContext
      : key === 'crop' ? panel.querySelector('[data-crop] .crop__rect') ?? panel.querySelector('[data-crop]')
      : f.imageUrl
    const box = target?.closest('.field') ?? target
    if (key && box) {
      box.classList.add('is-target')
      box.scrollIntoView({ block: 'center' })
    }
    target?.focus({ preventScroll: !!key })
  }

  if (view === 'presets') await showPresets()
  else if (view === 'mine') await showList()
  else await showShow()
}
