// [작품] 탭 오른쪽 편집 서랍 (화면을 바꾸지 않고 옆에서 열림, 폭 약 420px)
// - 큰 그림(카드에 보일 부분을 끌어서 고름), 작품 정보(제목·화가·연도·소장처·라이선스·출처 링크·이미지 주소·원제목·출처 표기)
// - "보이는 것 메모"(루미가 보는 aiContext)
// - 작품 설명(description: 학년별 첫 글·질문·답, 낱말 풀이) — 처음부터 기본 설명이 들어 있고, 고치고 싶을 때만 고침
//   · 고쳐서 저장하면 origin "teacher" → [기본 설명으로 되돌리기]가 보임
//   · 교과서 명화의 기본 설명 = public/presets/descriptions.json
//   · 교사가 직접 추가한 작품은 저장하는 순간 서버(/api/intro-draft)가 기본 설명을 만들어 채움 (버튼·검수 단계 없음)
// - [저장] [닫기], 내가 만든 작품이면 [삭제]. 다른 선생님 작품은 보기만
// - 교과서 명화에 note가 있으면 "선생님 확인: …"을 노란 글씨로
// - 아직 문서가 없는 교과서 명화를 저장하면 그때 내 작품 문서를 만듦(presetId)
// - [+ 작품 직접 추가]는 빈 서랍
import { esc } from '../lib/dom.js'
import { FRAMES, pickFrame } from '../lib/frame.js'
import { normalizeCrop, focusOf, isAutoFocus, DEFAULT_CROP } from '../lib/crop.js'
import { callApi } from '../lib/api.js'
import { normalizeDescription, isEmptyDescription } from '../lib/description.js'
import { createArtwork, updateArtwork, deleteArtwork } from '../lib/store.js'
import { confirmBox } from '../components/confirmBox.js'
import { createCropPicker } from './cropPicker.js'
import { missingParts } from './artworkReady.js'
import { presetToArtwork, defaultDescription, loadDescriptions } from './presets.js'
import { createDescriptionEditor, sameDescription } from './descriptionEditor.js'

let current = null // 열린 서랍 { el, close(force) }

// 설명을 다시 만들 때 보는 칸 (이것이 바뀌면 기본 설명을 새로 만듦)
const INFO_KEYS = ['title', 'artist', 'year', 'collection', 'aiContext']

/** 처음 칸에 넣을 설명: description, 없으면 예전 소개 글(intro)을 첫 글로 */
function startDescription(a) {
  if (!isEmptyDescription(a.description)) return normalizeDescription(a.description)
  const g34 = String(a.intro?.g34 ?? '').trim()
  const g56 = String(a.intro?.g56 ?? '').trim()
  return g34 || g56 ? normalizeDescription({ g34: { lead: g34, qa: [] }, g56: { lead: g56, qa: [] }, terms: [] }, { origin: 'teacher' }) : null
}

/**
 * @param opts.artwork artworks 문서 (없으면 새 작품 또는 교과서 명화)
 * @param opts.preset 아직 문서가 없는 교과서 명화
 * @param opts.gradeLevel 지금 반 학년 (빠진 것 안내, 펼쳐 둘 설명 칸)
 * @param opts.onSaved (artwork) => void  (설명을 서버가 나중에 채우면 한 번 더 불림)
 * @param opts.onDeleted (id) => void
 */
export async function openArtworkDrawer(ctx, { artwork = null, preset = null, gradeLevel = 4, onSaved, onDeleted }) {
  if (current && !(await current.close())) return // 고치던 서랍이 있으면 먼저 물어봄
  await loadDescriptions()

  const me = ctx.user.uid
  const isNew = !artwork && !preset
  const a = artwork ?? (preset ? { ...presetToArtwork(preset), ownerUid: me } : {})
  const editable = !artwork || artwork.ownerUid === me
  const canDelete = !!artwork && artwork.ownerUid === me
  const presetId = a.presetId ?? null
  const startDesc = startDescription(a)
  const miss = artwork ? missingParts(artwork, gradeLevel) : []
  const back = document.activeElement

  const el = document.createElement('aside')
  el.className = 'aw-drawer'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-modal', 'false')
  el.setAttribute('aria-labelledby', 'aw-drawer-title')
  el.innerHTML = `
    <header class="aw-drawer__head">
      <h3 id="aw-drawer-title">${isNew ? '작품 직접 추가' : esc(a.titleKo || a.title || '작품')}</h3>
      <button type="button" class="aw-drawer__x" data-close aria-label="닫기">✕</button>
    </header>
    <form class="aw-drawer__body" novalidate>
      ${a.note ? `<p class="teacher-check">선생님 확인: ${esc(a.note)}</p>` : ''}
      ${editable ? '' : '<p class="aw-drawer__notice">다른 선생님이 만든 작품이라 볼 수만 있어요.</p>'}
      ${miss.length ? `<p class="aw-drawer__miss">학생 화면 준비: <b>${esc(miss.map((m) => m.label).join(' · '))}</b>이(가) 비어 있어요.</p>` : ''}

      <div class="aw-drawer__crop" data-crop></div>

      <fieldset class="aw-drawer__fields" ${editable ? '' : 'disabled'}>
        <div class="aw-f"><label for="dw-title">제목 <span class="aw-req">*</span> <span class="aw-sub">(한글, 학생에게 보여요)</span></label>
          <input id="dw-title" name="title" type="text" maxlength="60" value="${esc(a.titleKo || a.title || '')}" /></div>
        <div class="aw-f"><label for="dw-artist">화가 <span class="aw-req">*</span></label>
          <input id="dw-artist" name="artist" type="text" maxlength="60" value="${esc(a.artist ?? '')}" /></div>
        <div class="aw-f2">
          <div class="aw-f"><label for="dw-year">연도</label>
            <input id="dw-year" name="year" type="text" maxlength="30" value="${esc(a.year ?? '')}" /></div>
          <div class="aw-f"><label for="dw-collection">소장처</label>
            <input id="dw-collection" name="collection" type="text" maxlength="60" value="${esc(a.collection ?? '')}" /></div>
        </div>
        <div class="aw-f"><label for="dw-frame">액자 <span class="aw-sub">(② 자세히 보기·감상 쓰기 화면의 큰 그림 · 자동이면 지금 「${esc(FRAMES.find((x) => x.value === pickFrame({ ...a, frame: '' }))?.label ?? '')}」)</span></label>
          <select id="dw-frame" name="frame">${FRAMES.map((x) => `<option value="${x.value}" ${(a.frame ?? '') === x.value ? 'selected' : ''}>${x.label}</option>`).join('')}</select></div>
        <div class="aw-f"><label for="dw-license">라이선스</label>
          <input id="dw-license" name="license" type="text" maxlength="60" placeholder="예: Public domain, CC0, 공공누리 제1유형" value="${esc(a.license ?? '')}" /></div>
        <div class="aw-f"><label for="dw-source">출처 링크</label>
          <div class="aw-inline">
            <input id="dw-source" name="sourceUrl" type="url" inputmode="url" value="${esc(a.sourceUrl ?? '')}" />
            ${a.sourceUrl ? `<a class="aw-link" href="${esc(a.sourceUrl)}" target="_blank" rel="noopener noreferrer">열기 ↗</a>` : ''}
          </div></div>
        <div class="aw-f"><label for="dw-image">이미지 주소 <span class="aw-req">*</span></label>
          <input id="dw-image" name="imageUrl" type="url" inputmode="url" placeholder="https://…jpg" value="${esc(a.imageUrl ?? '')}" /></div>
        <details class="aw-more">
          <summary>원제목·출처 표기</summary>
          <div class="aw-f"><label for="dw-orig">원제목</label>
            <input id="dw-orig" name="titleOriginal" type="text" maxlength="120" value="${esc(a.titleOriginal ?? '')}" /></div>
          <div class="aw-f"><label for="dw-credit">출처 표기 <span class="aw-sub">(작품 정보와 출처에서 학생에게 보여요)</span></label>
            <input id="dw-credit" name="credit" type="text" maxlength="300" placeholder="비우면 화가·제목·연도·소장처·라이선스로 만들어요" value="${esc(a.credit ?? '')}" /></div>
        </details>

        <div class="aw-f"><label for="dw-context">보이는 것 메모 <span class="aw-sub">(루미가 봐요)</span></label>
          <textarea id="dw-context" name="aiContext" rows="3" maxlength="600" placeholder="예: 가운데 씨름하는 두 사람, 둘레에 둥글게 앉은 구경꾼들">${esc(a.aiContext ?? '')}</textarea>
          <p class="aw-hint">그림에 보이는 것만 적어요. 작가·제목·해석은 쓰지 않아요. 루미는 학생에게 먼저 말하지 않아요.</p></div>

        <div class="de-head">
          <p class="aw-f__title">작품 설명 <span class="aw-sub" data-origin></span></p>
          <button type="button" class="aw-btn de-restore" data-restore hidden>기본 설명으로 되돌리기</button>
        </div>
        <p class="aw-hint" data-desc-hint></p>
        <div data-desc></div>
      </fieldset>
      <p class="form-error" data-error role="alert" hidden></p>
    </form>
    <footer class="aw-drawer__foot">
      ${editable ? '<button type="button" class="aw-btn aw-btn--dark" data-save>저장</button>' : ''}
      <button type="button" class="aw-btn" data-close>닫기</button>
      <span class="aw-spacer"></span>
      ${canDelete ? '<button type="button" class="aw-btn aw-btn--danger" data-delete>삭제</button>' : ''}
    </footer>`
  document.body.append(el)

  const form = el.querySelector('form')
  const f = form.elements
  const error = el.querySelector('[data-error]')
  const showError = (msg, field) => {
    error.textContent = msg || ''
    error.hidden = !msg
    if (field) {
      field.focus()
      field.scrollIntoView({ block: 'center' })
    }
  }
  let dirty = false
  const markDirty = () => (dirty = true)

  const crop = createCropPicker(el.querySelector('[data-crop]'), { onChange: markDirty })
  crop.setCrop(focusOf(a), { auto: isAutoFocus(a) })
  crop.setImage(a.imageUrl)
  crop.setDisabled(!editable)
  let imgTimer = null
  f.imageUrl.addEventListener('input', () => {
    clearTimeout(imgTimer)
    imgTimer = setTimeout(() => crop.setImage(f.imageUrl.value.trim()), 500)
  })
  form.addEventListener('input', markDirty)
  form.addEventListener('submit', (e) => e.preventDefault())

  // ── 작품 설명
  let origin = a.description?.origin ?? (startDesc ? 'teacher' : 'default')
  let restored = null // [기본 설명으로 되돌리기]를 눌렀으면 { description } (직접 추가 작품은 null 설명 = 서버가 다시 만듦)
  const editor = createDescriptionEditor(el.querySelector('[data-desc]'), {
    description: startDesc,
    gradeLevel,
    onChange: () => {
      markDirty()
      drawOrigin()
    },
  })
  const descChanged = () => !sameDescription(editor.get(), restored ? (restored.description ?? {}) : startDesc ?? {})
  function drawOrigin() {
    const changedNow = descChanged()
    const shownOrigin = changedNow ? 'teacher' : restored ? 'default' : origin
    const empty = isEmptyDescription(editor.get())
    el.querySelector('[data-origin]').textContent = empty
      ? '(비어 있음)'
      : shownOrigin === 'teacher'
        ? '(선생님이 고친 설명)'
        : '(기본 설명)'
    el.querySelector('[data-restore]').hidden = !editable || shownOrigin !== 'teacher' || (!presetId && isNew)
    el.querySelector('[data-desc-hint]').textContent = presetId
      ? '교과서 명화의 기본 설명이 들어 있어요. 고치고 싶을 때만 고쳐 주세요.'
      : empty && !restored
        ? '저장하면 작품 정보와 보이는 것 메모로 기본 설명을 저절로 만들어요.'
        : '고치고 싶을 때만 고쳐 주세요.'
  }
  drawOrigin()

  async function restore() {
    if (presetId) {
      const d = defaultDescription(presetId)
      if (!d) return showError('이 작품은 기본 설명이 아직 없어요.')
      restored = { description: d }
      editor.set(d)
    } else {
      const ok = await confirmBox({
        title: '기본 설명으로 되돌릴까요?',
        message: '고친 설명을 지우고, 저장할 때 작품 정보와 보이는 것 메모로 기본 설명을 새로 만들어요.',
        ok: '되돌리기',
      })
      if (!ok) return
      restored = { description: null }
      editor.set(null)
    }
    markDirty()
    drawOrigin()
  }

  // ── 닫기 (고친 것이 있으면 물어봄). force면 묻지 않음
  async function close(force = false) {
    if (!force && dirty && editable) {
      const ok = await confirmBox({
        title: '저장하지 않은 내용이 있어요',
        message: '고친 내용을 저장하지 않고 닫을까요?',
        ok: '저장하지 않고 닫기',
        cancel: '계속 고치기',
      })
      if (!ok) return false
    }
    crop.destroy?.()
    el.remove()
    document.removeEventListener('keydown', onKey)
    ctx.setLeaveGuard?.(null)
    if (current?.el === el) current = null
    if (back instanceof HTMLElement && back.isConnected) back.focus()
    return true
  }
  const onKey = (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close()
  }
  document.addEventListener('keydown', onKey)
  current = { el, close }
  // 탭·반을 바꾸면 서랍을 닫음 (고친 것이 있으면 먼저 물어봄)
  ctx.setLeaveGuard?.(() => close())

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if ('close' in b.dataset) return close()
    if ('save' in b.dataset) return save(b)
    if ('delete' in b.dataset) return remove(b)
    if ('restore' in b.dataset) return restore()
  })

  // ── 저장
  async function save(btn) {
    showError('')
    const v = (n) => f[n].value.trim()
    const data = {
      ...(preset && !artwork ? presetToArtwork(preset) : {}), // 교과서 명화를 처음 저장하면 목록 값(기본 설명 포함)을 바탕으로
      title: v('title'),
      titleKo: v('title'),
      titleOriginal: v('titleOriginal'),
      credit: v('credit'),
      artist: v('artist'),
      year: v('year'),
      collection: v('collection'),
      imageUrl: v('imageUrl'),
      license: v('license'),
      sourceUrl: v('sourceUrl'),
      aiContext: v('aiContext'),
      frame: v('frame'), // 비어 있으면 자동 (src/lib/frame.js)
      // 포커스: 자동이면 focus = null(카드는 가운데), 정했으면 focus = 네모 (카드 썸네일·자세히 보기 처음 화면이 씀)
      focus: crop.isAuto() ? null : normalizeCrop(crop.getCrop()),
      cardCrop: crop.isAuto() ? { ...DEFAULT_CROP } : normalizeCrop(crop.getCrop()),
    }
    // 설명: 고쳤으면 선생님 것, 되돌렸으면 기본 것, 아니면 그대로(쓰지 않음)
    const sources = a.description?.sources ?? []
    if (descChanged()) {
      const now = editor.get()
      data.description = isEmptyDescription(now) ? null : { ...now, sources, origin: 'teacher' }
    } else if (restored) {
      data.description = restored.description ? { ...restored.description } : null
    }
    if (!data.title) return showError('제목을 넣어 주세요.', f.title)
    if (!data.artist) return showError('화가를 넣어 주세요.', f.artist)
    if (!/^https:\/\/\S+$/.test(data.imageUrl)) return showError('이미지 주소를 https:// 로 시작하게 넣어 주세요.', f.imageUrl)
    if (data.sourceUrl && !/^https?:\/\/\S+$/.test(data.sourceUrl)) return showError('출처 링크는 http(s):// 로 시작해야 해요.', f.sourceUrl)
    const missing = [!data.license && '라이선스', !data.sourceUrl && '출처 링크'].filter(Boolean)
    if (
      missing.length &&
      !(await confirmBox({
        title: `[${missing.join(', ')}] 칸이 비어 있어요`,
        message: '저작권이 끝났거나 공개 이용이 허락된 그림인지 꼭 확인해 주세요. 그래도 저장할까요?',
        ok: '저장',
      }))
    ) {
      return
    }
    btn.disabled = true
    btn.textContent = '저장하는 중…'
    try {
      let saved
      if (artwork) {
        await updateArtwork(artwork.id, data)
        saved = { ...artwork, ...data }
      } else {
        const id = await createArtwork(data, me)
        saved = { id, ...data, ownerUid: me, createdAt: { toMillis: () => Date.now() } }
      }
      if (saved.description === null) delete saved.description
      ctx.notify(`「${data.title}」을(를) 저장했어요.`)
      dirty = false
      await close(true)
      onSaved?.(saved)
      // 직접 추가한 작품: 설명이 비었거나(또는 기본 설명인데 작품 정보가 바뀌었으면) 서버가 기본 설명을 만들어 채움
      const infoChanged = INFO_KEYS.some((k) => String(k === 'title' ? a.titleKo || a.title || '' : a[k] ?? '') !== String(data[k] ?? ''))
      const needs = !saved.presetId && (isEmptyDescription(saved.description) || (saved.description?.origin !== 'teacher' && infoChanged))
      if (needs) autoDescribe(ctx, saved, onSaved)
    } catch (err) {
      console.error(err)
      showError(err?.code === 'permission-denied' ? '저장할 권한이 없어요. 교사 가입 상태를 확인해 주세요.' : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
      btn.disabled = false
      btn.textContent = '저장'
    }
  }

  // ── 삭제 (내가 만든 작품만)
  async function remove(btn) {
    const ok = await confirmBox({
      title: `「${a.titleKo || a.title}」을(를) 지울까요?`,
      message: '이 작품을 고른 반(다른 선생님 반 포함)에서도 보이지 않게 돼요. 교과서 명화라면 목록에는 다시 나타나고, 담으면 새로 만들어져요.',
      ok: '삭제',
    })
    if (!ok) return
    btn.disabled = true
    try {
      await deleteArtwork(artwork.id)
      ctx.notify('작품을 지웠어요.')
      dirty = false
      await close(true)
      onDeleted?.(artwork.id)
    } catch (err) {
      console.error(err)
      showError('지우지 못했어요. 다시 해 주세요.')
      btn.disabled = false
    }
  }

  ;(editable ? f.title : el.querySelector('[data-close]')).focus({ preventScroll: true })
  el.querySelector('.aw-drawer__body').scrollTop = 0
}

/** 직접 추가한 작품의 기본 설명을 서버가 만들어 저장 (버튼 없이, 저장한 뒤 저절로) */
async function autoDescribe(ctx, artwork, onSaved) {
  ctx.notify(`「${artwork.titleKo || artwork.title}」의 작품 설명을 만드는 중이에요…`)
  try {
    const { description } = await callApi('intro-draft', { artworkId: artwork.id })
    onSaved?.({ ...artwork, description })
    ctx.notify(`「${artwork.titleKo || artwork.title}」의 작품 설명을 만들었어요. 서랍에서 고칠 수 있어요.`)
  } catch (err) {
    console.error(err)
    if (err.status === 409) return // 선생님이 그 사이 고침
    ctx.notify(
      err.status === 503
        ? 'AI 키가 설정되지 않아 작품 설명은 아직 비어 있어요. 서랍에서 직접 쓸 수 있어요.'
        : '작품 설명을 만들지 못했어요. 잠시 뒤 다시 저장하면 다시 만들어요.',
    )
  }
}

/** 탭을 떠날 때 열린 서랍 정리 */
export function closeArtworkDrawer() {
  return current ? current.close() : true
}
