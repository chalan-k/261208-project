// 아래쪽 저장 막대 (교사 화면 공통: [반 설정], [작품] > 우리 반에 보여 줄 작품)
// - 화면 아래에 붙어 있음(sticky). 바뀐 것이 있으면 "저장하지 않은 변경이 있어요" + [되돌리기] [저장] 이 살아남
// - 저장 중에는 버튼을 잠그고, 끝나면 "저장했어요 ✓"
//
// const bar = createSaveBar(host, { onSave: async () => {...}, onReset: () => {...}, label: '저장' })
// bar.setDirty(true)  /  bar.dirty  /  bar.setMessage('학생 화면에 8점이 보여요')
import { esc } from '../lib/dom.js'

export function createSaveBar(host, { onSave, onReset, label = '저장' }) {
  host.classList.add('save-bar')
  host.setAttribute('role', 'region')
  host.setAttribute('aria-label', '저장')
  host.innerHTML = `
    <p class="save-bar__state" data-state aria-live="polite"></p>
    <p class="save-bar__note" data-note></p>
    <span class="save-bar__spacer"></span>
    ${onReset ? '<button type="button" class="nbtn" data-reset>되돌리기</button>' : ''}
    <button type="button" class="nbtn nbtn--dark" data-save>${esc(label)}</button>`

  const stateEl = host.querySelector('[data-state]')
  const noteEl = host.querySelector('[data-note]')
  const saveBtn = host.querySelector('[data-save]')
  const resetBtn = host.querySelector('[data-reset]')
  let dirty = false
  let saving = false
  let justSaved = false

  function draw() {
    host.classList.toggle('is-dirty', dirty)
    stateEl.textContent = saving ? '저장하는 중…' : dirty ? '● 저장하지 않은 변경이 있어요' : justSaved ? '저장했어요 ✓' : '바뀐 것 없음'
    saveBtn.disabled = saving || !dirty
    if (resetBtn) resetBtn.disabled = saving || !dirty
  }

  saveBtn.addEventListener('click', async () => {
    if (saving || !dirty) return
    saving = true
    draw()
    try {
      const ok = await onSave()
      if (ok !== false) {
        dirty = false
        justSaved = true
      }
    } catch (err) {
      console.error(err)
    } finally {
      saving = false
      draw()
    }
  })
  resetBtn?.addEventListener('click', () => {
    onReset()
    dirty = false
    justSaved = false
    draw()
  })

  draw()
  return {
    get dirty() {
      return dirty
    },
    setDirty(value = true) {
      dirty = value
      if (value) justSaved = false
      draw()
    },
    setMessage(html) {
      noteEl.innerHTML = html ?? ''
    },
  }
}
