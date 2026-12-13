// ④ 첫 감상 쓰기
// - 작품 정보(제목·작가·소개 글)는 이 단계까지 절대 보이지 않음
// - 도움말 3개 접기·펴기, 문장 틀 버튼(3~4학년 기본 켜짐)은 커서 위치에 넣기
// - "첫 감상 저장" 뒤에는 고칠 수 없음
// - [💬 루미와 나눈 이야기 불러오기]: 내가 쓴 말·표시 메모를 골라 커서 자리(없으면 맨 끝)에 넣기 (importBox.js)
//   불러온 수는 importedFromChat·importedFromMarks에 더함
import { esc, insertAtCursor } from '../lib/dom.js'
import { askConfirm } from '../components/confirm.js'
import { renderChatItems } from './chat.js'
import { openImportBox } from './importBox.js'

const MIN_LENGTH = 10

const HELPS = [
  { icon: '👀', title: '보이는 것', text: '그림에서 무엇이 보였나요? 그것은 그림의 어디에 있었나요?' },
  { icon: '🔍', title: '그렇게 생각한 까닭', text: '왜 그렇게 생각했나요? 그림의 어느 부분 때문인가요?' },
  { icon: '💭', title: '느낌', text: '그림을 보고 어떤 느낌이나 생각이 들었나요?' },
]

const FRAMES = ['○○가 보여서 △△ 느낌이 든다.', '○○을 보니 ~인 것 같다.', '○○ 때문에 ~라고 생각한다.']

export function mount(ctx) {
  const { activity, session } = ctx
  const framesOn = (session.gradeLevel ?? 4) <= 4

  activity.classList.add('activity--write')
  activity.innerHTML = `
    <h2 tabindex="-1">④ 첫 감상 쓰기</h2>
    <details class="recap">
      <summary>💬 루미와 나눈 이야기 보기</summary>
      <ol class="chat-log chat-log--recap">${renderChatItems(session.chat ?? [], 'first')}</ol>
    </details>

    <div class="helps">
      <div class="chips" role="group" aria-label="도움말">
        ${HELPS.map(
          (h, i) => `<button type="button" class="chip" aria-expanded="false" aria-controls="help-${i}" data-help="${i}">${h.icon} ${esc(h.title)}</button>`,
        ).join('')}
      </div>
      ${HELPS.map((h, i) => `<p class="help-text" id="help-${i}" hidden>${h.icon} ${esc(h.text)}</p>`).join('')}
    </div>

    <div class="frames">
      <button type="button" class="chip chip--toggle" data-frames-toggle aria-pressed="${framesOn}">✏️ 문장 틀</button>
      <div class="chips frames__list" ${framesOn ? '' : 'hidden'} role="group" aria-label="문장 틀 넣기">
        ${FRAMES.map((f) => `<button type="button" class="chip chip--frame" data-frame="${esc(f)}">${esc(f)}</button>`).join('')}
      </div>
    </div>

    <div class="import-row">
      <button type="button" class="chip" data-import>💬 루미와 나눈 이야기 불러오기</button>
    </div>

    <label for="first-essay" class="visually-hidden">첫 감상</label>
    <textarea id="first-essay" class="essay" placeholder="그림에서 본 것, 그렇게 생각한 까닭, 느낌을 써 보세요.">${esc(session.firstEssay ?? '')}</textarea>

    <div class="activity__actions activity__actions--row">
      <span class="char-count" aria-live="polite"></span>
      <button type="button" class="btn btn--primary" data-save>첫 감상 저장</button>
    </div>
    <div class="confirm-host" hidden></div>`

  const essay = activity.querySelector('#first-essay')
  const charCount = activity.querySelector('.char-count')
  const framesList = activity.querySelector('.frames__list')
  const framesToggle = activity.querySelector('[data-frames-toggle]')
  const confirmHost = activity.querySelector('.confirm-host')

  const updateCount = () => (charCount.textContent = `${essay.value.trim().length}자`)

  // 학생이 글 칸에 커서를 둔 적이 있는지 (없으면 불러온 말은 맨 끝에)
  let cursorSet = false
  for (const type of ['focus', 'click', 'keyup', 'select']) essay.addEventListener(type, () => (cursorSet = true))

  async function importFromChat() {
    // 창을 열기 전 커서 자리를 기억 (창이 닫히며 포커스가 돌아올 때 브라우저가 커서를 옮길 수 있음)
    const end = essay.value.length
    if (document.activeElement === essay) cursorSet = true
    const [start, stop] = cursorSet ? [essay.selectionStart ?? end, essay.selectionEnd ?? end] : [end, end]
    const picked = await openImportBox(ctx.session)
    if (!picked) return
    essay.setSelectionRange(start, stop)
    const after = essay.value.slice(stop)
    insertAtCursor(essay, picked.text + (after && !/^\s/.test(after) ? ' ' : '')) // 커서 자리에 넣고 input → 저장
    // 연구 기록: 불러온 문장 수 (대화 / 표시 메모)
    ctx.save({
      importedFromChat: (ctx.session.importedFromChat ?? 0) + picked.chatCount,
      importedFromMarks: (ctx.session.importedFromMarks ?? 0) + picked.markCount,
    })
  }

  essay.addEventListener('input', () => {
    ctx.save({ firstEssay: essay.value })
    updateCount()
  })

  activity.addEventListener('click', async (e) => {
    const help = e.target.closest('[data-help]')
    if (help) {
      const panel = activity.querySelector(`#help-${help.dataset.help}`)
      const open = panel.hidden
      panel.hidden = !open
      help.setAttribute('aria-expanded', String(open))
      return
    }
    if (e.target.closest('[data-frames-toggle]')) {
      const on = framesList.hidden
      framesList.hidden = !on
      framesToggle.setAttribute('aria-pressed', String(on))
      return
    }
    if (e.target.closest('[data-import]')) return importFromChat()
    const frame = e.target.closest('[data-frame]')
    if (frame) return insertAtCursor(essay, frame.dataset.frame)

    if (e.target.closest('[data-save]')) {
      const text = essay.value.trim()
      if (text.length < MIN_LENGTH) {
        ctx.notify(`조금 더 써 볼까요? ${MIN_LENGTH}자 이상 써 주세요.`)
        essay.focus()
        return
      }
      const ok = await askConfirm(confirmHost, {
        message: '저장하면 첫 감상은 고칠 수 없어요. 저장할까요?',
        yes: '저장할래요',
        no: '더 쓸래요',
      })
      if (ok) ctx.advance('reading', { firstEssay: text })
    }
  })

  updateCount()
}
