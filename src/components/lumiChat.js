// 루미 대화창 (③ 루미와 이야기, ⑥ 루미에게 물어보기가 함께 씀)
// - 대화 기록은 서버 함수(/api/lumi-chat)가 저장 → 여기서는 ctx.session.chat(onSnapshot)을 읽어 그리기만
// - 보내는 동안 "루미가 그림을 보는 중…" 표시 + 입력·버튼 잠금 (두 번 보내기 방지)
// - 인터넷·서버 오류가 나도 오류 문구 대신 루미의 예비 질문을 보여 줌 (기록되지 않는 화면용 말)
import { esc, insertAtCursor } from '../lib/dom.js'
import { lumiSend } from '../lib/lumi.js'
import { sessionMarks } from '../lib/marks.js'
import { fixJosa } from '../lib/josa.js'

// 오류 때 화면에만 보여 주는 예비 질문 (서버 prompts.mjs의 FALLBACK과 같은 결: 표시 메모를 넣어 만듦)
// 학생이 이미 표시하고 메모했으므로 "무엇이 보여?"는 묻지 않음
const LOCAL_FALLBACK = {
  first: [
    "'{mark}'을(를) 보면 어떤 느낌이 들어?",
    "'{mark}'을(를) 보고 그렇게 느낀 까닭은 뭐야? 어떤 색이나 모양 때문이야?",
    "'{mark}' 쪽에서는 무슨 일이 일어나고 있을 것 같아?",
    "'{mark}'의 모양은 어때?",
  ],
  connect: [
    "알고 다시 보니 '{mark}'이(가) 어떻게 달라 보여?",
    '알게 된 내용을 그림의 어디에서 확인할 수 있을까?',
  ],
}
const NO_MARK = '그림에서 가장 눈길이 가는 곳을 보면 어떤 느낌이 들어?'

/** n번째 화면용 예비 질문 (표시를 돌아가며, 이미 보인 루미 말은 피함) */
function localFallback(phase, marks, n, used) {
  const list = LOCAL_FALLBACK[phase] ?? LOCAL_FALLBACK.first
  const labels = (marks ?? [])
    .map((m) => String(m.note ?? '').replace(/['"‘’“”`]/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((s) => (s.length > 12 ? `${s.slice(0, 12)}…` : s))
  const candidates = []
  for (let k = 0; k < list.length * Math.max(1, labels.length); k++) {
    const t = list[(n + k) % list.length]
    if (!t.includes('{mark}')) candidates.push(t)
    else if (labels.length) candidates.push(fixJosa(t.replaceAll('{mark}', labels[(n + k) % labels.length])))
  }
  return candidates.find((t) => !used.includes(t)) ?? candidates[0] ?? NO_MARK
}

const lumiItem = (text, extra = '') =>
  `<li class="msg msg--lumi ${extra}"><img class="msg__avatar" src="/lumi.svg" alt="" width="40" height="40">
     <p class="msg__bubble"><span class="visually-hidden">루미: </span>${text}</p></li>`
const meItem = (text) =>
  `<li class="msg msg--me"><p class="msg__bubble"><span class="visually-hidden">나: </span>${esc(text)}</p></li>`

export function renderChatItems(chat, phase) {
  return (chat ?? [])
    .filter((m) => m.phase === phase)
    .map((m) => (m.role === 'lumi' ? lumiItem(esc(m.text)) : meItem(m.text)))
    .join('')
}

/**
 * @param host 대화창을 넣을 요소
 * @param opts.phase 'first' | 'connect'
 * @param opts.maxTurns 학생이 말할 수 있는 최대 횟수
 * @param opts.quick 바로 보내는 말 [{ say, icon }]
 * @param opts.inserts 입력창에 넣는 말 [{ text, label }] (표시 메모)
 * @param opts.onChange ({ turn, ended, busy }) 상태가 바뀔 때
 */
export function createLumiChat(host, ctx, { phase, maxTurns, quick = [], inserts = [], placeholder, opening, onChange }) {
  let busy = false
  let local = [] // 오류 때 화면에만 보이는 말 (다음에 보내기가 성공하면 지움)
  let fallbackIndex = 0
  const localUsed = [] // 화면용 예비 질문으로 이미 보여 준 말

  host.innerHTML = `
    <ol class="chat-log" aria-label="루미와 나눈 이야기"></ol>
    <p class="visually-hidden" aria-live="polite" data-announce></p>
    ${
      quick.length || inserts.length
        ? `<div class="chips" role="group" aria-label="눌러서 말하기">
            ${quick.map((q) => `<button type="button" class="chip" data-say="${esc(q.say)}">${q.icon ?? ''} ${esc(q.say)}</button>`).join('')}
            ${inserts.map((p) => `<button type="button" class="chip chip--mark" data-insert="${esc(p.text)}" aria-label="입력창에 넣기: ${esc(p.text)}">${esc(p.label)}</button>`).join('')}
          </div>`
        : ''
    }
    <form class="chat-form">
      <label for="chat-input-${phase}" class="visually-hidden">루미에게 할 말</label>
      <textarea id="chat-input-${phase}" rows="2" maxlength="200" placeholder="${esc(placeholder ?? '루미에게 하고 싶은 말을 써 보세요')}"></textarea>
      <button type="submit" class="btn btn--primary">보내기</button>
    </form>`

  const log = host.querySelector('.chat-log')
  const announce = host.querySelector('[data-announce]')
  const form = host.querySelector('.chat-form')
  const input = form.querySelector('textarea')
  const sendBtn = form.querySelector('[type=submit]')
  const chipButtons = host.querySelectorAll('.chip')

  const turnOf = () => ctx.session.turnCount?.[phase] ?? 0

  function render(pendingText = null) {
    const saved = renderChatItems(ctx.session.chat, phase)
    log.innerHTML =
      // 서버에 저장된 첫 말이 없으면(대화 시작이 실패한 경우 등) 화면에만 첫 질문을 보여 줌
      (saved || (opening ? lumiItem(esc(opening)) : '')) +
      local.join('') +
      (pendingText !== null
        ? meItem(pendingText) +
          lumiItem('루미가 그림을 보는 중<span class="dots" aria-hidden="true">…</span>', 'msg--typing')
        : '')
    log.scrollTop = log.scrollHeight
  }

  function state() {
    const turn = turnOf()
    const ended = turn >= maxTurns
    const lock = busy || ended
    input.disabled = lock
    sendBtn.disabled = lock
    sendBtn.textContent = busy ? '보내는 중…' : '보내기'
    chipButtons.forEach((b) => (b.disabled = lock))
    if (ended) input.placeholder = '루미와 이야기를 마쳤어요'
    onChange?.({ turn, ended, busy })
  }

  async function send(text) {
    const message = text.trim()
    if (!message || busy || turnOf() >= maxTurns) return
    busy = true
    ctx.setBusy?.(true) // 루미 답을 받는 동안 [다른 그림 고르기] 잠금
    render(message)
    state()
    let reply = null
    try {
      const res = await lumiSend(ctx.session.id, phase, message)
      reply = res.reply
      input.value = ''
      local = []
      await ctx.reloadSession().catch(() => {})
    } catch (err) {
      console.error(err)
      // 오류 문구 대신 루미의 예비 질문 (학생 말은 기록되지 않았으므로 그대로 화면에만)
      const used = [
        ...(ctx.session.chat ?? []).filter((m) => m.role === 'lumi' && m.phase === phase).map((m) => m.text),
        ...localUsed,
      ]
      reply = localFallback(phase, sessionMarks(ctx.session), fallbackIndex++, used)
      localUsed.push(reply)
      local.push(meItem(message), lumiItem(esc(reply)))
      input.value = ''
    }
    busy = false
    ctx.setBusy?.(false)
    render()
    state()
    announce.textContent = reply ? `루미: ${reply}` : ''
    if (!input.disabled) input.focus()
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    send(input.value)
  })
  // Enter로 보내기 (Shift+Enter는 줄바꿈, 한글 조합 중에는 보내지 않음)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      send(input.value)
    }
  })
  host.addEventListener('click', (e) => {
    const say = e.target.closest('[data-say]')
    if (say) return send(say.dataset.say)
    const ins = e.target.closest('[data-insert]')
    if (ins) insertAtCursor(input, ins.dataset.insert)
  })

  render()
  state()

  return {
    /** onSnapshot으로 세션이 바뀌었을 때 (보내는 중에는 기다림) */
    update() {
      if (busy) return
      render()
      state()
    },
    focus: () => input.focus(),
  }
}
