// [작품] 탭 오른쪽 편집 서랍 (화면을 바꾸지 않고 옆에서 열림, 폭 약 420px)
// - 큰 그림(카드에 보일 부분을 끌어서 고름), 작품 정보(제목·화가·연도·소장처·라이선스·출처 링크·이미지 주소·원제목·출처 표기)
// - "보이는 것 메모"(루미가 보는 aiContext), 작품 설명(학년별 소개 글 + 검수 완료, AI 초안)
// - [저장] [닫기], 내가 만든 작품이면 [삭제]. 다른 선생님 작품은 보기만
// - 교과서 명화에 note가 있으면 "선생님 확인: …"을 노란 글씨로
// - 아직 문서가 없는 교과서 명화를 저장하면 그때 내 작품 문서를 만듦(presetId)
// - [+ 작품 직접 추가]는 빈 서랍
import { esc } from '../lib/dom.js'
import { normalizeCrop } from '../lib/crop.js'
import { callApi } from '../lib/api.js'
import { createArtwork, updateArtwork, deleteArtwork } from '../lib/store.js'
import { confirmBox } from '../components/confirmBox.js'
import { createCropPicker } from './cropPicker.js'
import { missingParts } from './artworkReady.js'
import { presetToArtwork } from './presets.js'

let current = null // 열린 서랍 { el, close(force) }

/**
 * @param opts.artwork artworks 문서 (없으면 새 작품 또는 교과서 명화)
 * @param opts.preset 아직 문서가 없는 교과서 명화
 * @param opts.gradeLevel 지금 반 학년 (빠진 것 안내)
 * @param opts.onSaved (artwork) => void
 * @param opts.onDeleted (id) => void
 */
export async function openArtworkDrawer(ctx, { artwork = null, preset = null, gradeLevel = 4, onSaved, onDeleted }) {
  if (current && !(await current.close())) return // 고치던 서랍이 있으면 먼저 물어봄

  const me = ctx.user.uid
  const isNew = !artwork && !preset
  const a = artwork ?? (preset ? { ...presetToArtwork(preset), ownerUid: me } : { intro: { reviewed: {} } })
  const editable = !artwork || artwork.ownerUid === me
  const canDelete = !!artwork && artwork.ownerUid === me
  const intro = a.intro ?? {}
  const reviewed = intro.reviewed ?? {}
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
          <div class="aw-f"><label for="dw-credit">출처 표기 <span class="aw-sub">(소개 글 단계에서 학생에게 보여요)</span></label>
            <input id="dw-credit" name="credit" type="text" maxlength="300" placeholder="비우면 화가·제목·연도·소장처·라이선스로 만들어요" value="${esc(a.credit ?? '')}" /></div>
        </details>

        <div class="aw-f"><label for="dw-context">보이는 것 메모 <span class="aw-sub">(루미가 봐요)</span></label>
          <textarea id="dw-context" name="aiContext" rows="3" maxlength="600" placeholder="예: 가운데 씨름하는 두 사람, 둘레에 둥글게 앉은 구경꾼들">${esc(a.aiContext ?? '')}</textarea>
          <p class="aw-hint">그림에 보이는 것만 적어요. 작가·제목·해석은 쓰지 않아요. 루미는 학생에게 먼저 말하지 않아요.</p></div>

        <p class="aw-f__title">작품 설명 <span class="aw-sub">(검수 완료한 것만 학생에게 보여요)</span></p>
        <button type="button" class="aw-btn" data-draft>✨ AI로 설명 초안 만들기</button>
        <div class="aw-checklist" data-check-list hidden></div>
        <div class="aw-f"><label for="dw-g34">3~4학년용</label>
          <textarea id="dw-g34" name="g34" rows="4" maxlength="800">${esc(intro.g34 ?? '')}</textarea>
          <label class="aw-check"><input type="checkbox" name="reviewedG34" ${reviewed.g34 === true ? 'checked' : ''}> 검수 완료</label></div>
        <div class="aw-f"><label for="dw-g56">5~6학년용</label>
          <textarea id="dw-g56" name="g56" rows="5" maxlength="1200">${esc(intro.g56 ?? '')}</textarea>
          <label class="aw-check"><input type="checkbox" name="reviewedG56" ${reviewed.g56 === true ? 'checked' : ''}> 검수 완료</label></div>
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
  crop.setCrop(normalizeCrop(a.cardCrop))
  crop.setImage(a.imageUrl)
  crop.setDisabled(!editable)
  let imgTimer = null
  f.imageUrl.addEventListener('input', () => {
    clearTimeout(imgTimer)
    imgTimer = setTimeout(() => crop.setImage(f.imageUrl.value.trim()), 500)
  })
  form.addEventListener('input', markDirty)
  form.addEventListener('submit', (e) => e.preventDefault())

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
    if ('draft' in b.dataset) return draft(b)
  })

  // ── AI로 설명 초안 (/api/intro-draft): 칸만 채우고 검수 완료는 끔
  async function draft(btn) {
    showError('')
    const v = (n) => f[n].value.trim()
    if (!v('title') || !v('artist')) return showError('초안을 만들려면 제목과 화가를 먼저 넣어 주세요.', v('title') ? f.artist : f.title)
    if ((v('g34') || v('g56')) && !(await confirmBox({ title: '지금 쓴 설명을 AI 초안으로 바꿀까요?', ok: '바꾸기' }))) return
    const label = btn.textContent
    btn.disabled = true
    btn.textContent = '초안을 만드는 중… (최대 30초)'
    try {
      const d = await callApi('intro-draft', {
        artwork: { title: v('title'), artist: v('artist'), year: v('year'), collection: v('collection'), sourceUrl: v('sourceUrl'), aiContext: v('aiContext') },
      })
      f.g34.value = d.g34 ?? ''
      f.g56.value = d.g56 ?? ''
      f.reviewedG34.checked = false
      f.reviewedG56.checked = false
      markDirty()
      const items = (d.check_list ?? []).filter(Boolean)
      const box = el.querySelector('[data-check-list]')
      box.hidden = false
      box.innerHTML = `<p><b>🔍 사실 확인 필요${items.length ? ` (${items.length})` : ''}</b></p>
        ${items.length ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>원문과 한 번 대조해 주세요.</p>'}`
      f.g34.focus()
    } catch (err) {
      console.error(err)
      showError(err.message || 'AI 초안을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.')
    } finally {
      btn.disabled = false
      btn.textContent = label
    }
  }

  // ── 저장
  async function save(btn) {
    showError('')
    const v = (n) => f[n].value.trim()
    const data = {
      ...(preset && !artwork ? presetToArtwork(preset) : {}), // 교과서 명화를 처음 저장하면 목록 값을 바탕으로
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
      cardCrop: normalizeCrop(crop.getCrop()),
      intro: { g34: v('g34'), g56: v('g56'), reviewed: { g34: f.reviewedG34.checked, g56: f.reviewedG56.checked } },
    }
    if (!data.title) return showError('제목을 넣어 주세요.', f.title)
    if (!data.artist) return showError('화가를 넣어 주세요.', f.artist)
    if (!/^https:\/\/\S+$/.test(data.imageUrl)) return showError('이미지 주소를 https:// 로 시작하게 넣어 주세요.', f.imageUrl)
    if (data.sourceUrl && !/^https?:\/\/\S+$/.test(data.sourceUrl)) return showError('출처 링크는 http(s):// 로 시작해야 해요.', f.sourceUrl)
    if (data.intro.reviewed.g34 && !data.intro.g34) return showError('3~4학년용 설명이 비어 있어요. 글을 쓰거나 검수 완료를 꺼 주세요.', f.g34)
    if (data.intro.reviewed.g56 && !data.intro.g56) return showError('5~6학년용 설명이 비어 있어요. 글을 쓰거나 검수 완료를 꺼 주세요.', f.g56)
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
      ctx.notify(`「${data.title}」을(를) 저장했어요.`)
      dirty = false
      await close(true)
      onSaved?.(saved)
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
      message: '이 작품을 고른 반(다른 선생님 반 포함)에서도 보이지 않게 돼요. 교과서 명화라면 목록에는 다시 나타나고, 켜면 새로 만들어져요.',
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

/** 탭을 떠날 때 열린 서랍 정리 */
export function closeArtworkDrawer() {
  return current ? current.close() : true
}
