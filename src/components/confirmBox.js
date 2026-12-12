// 화면 안 확인 상자 (브라우저 confirm 대신)
// const ok = await confirmBox({ title: '정말 끝낼까요?', message: '…', ok: '끝내기' })
// - 흰색·검정·회색 공통 스타일(.confirm-box, .nbtn — base.css)
// - Esc나 [취소]는 false, 확인 버튼은 true. 열 때 확인 버튼에 포커스, 닫으면 원래 자리로 포커스

let box = null

function ensureBox() {
  if (box) return box
  box = document.createElement('dialog')
  box.className = 'confirm-box'
  box.setAttribute('aria-labelledby', 'confirm-box-title')
  box.innerHTML = `
    <form method="dialog">
      <p class="confirm-box__q" id="confirm-box-title" data-title></p>
      <p class="confirm-box__result" data-message></p>
      <div class="confirm-box__actions">
        <button type="submit" class="nbtn" value="cancel" data-cancel></button>
        <button type="submit" class="nbtn nbtn--dark" value="ok" data-ok></button>
      </div>
    </form>`
  document.body.append(box)
  return box
}

/** @returns {Promise<boolean>} */
export function confirmBox({ title, message = '', ok = '확인', cancel = '취소' }) {
  const d = ensureBox()
  if (d.open) d.close('cancel')
  d.querySelector('[data-title]').textContent = title
  const msg = d.querySelector('[data-message]')
  msg.textContent = message
  msg.hidden = !message
  d.querySelector('[data-ok]').textContent = ok
  d.querySelector('[data-cancel]').textContent = cancel
  const back = document.activeElement
  d.returnValue = ''
  d.showModal()
  d.querySelector('[data-ok]').focus()
  return new Promise((resolve) => {
    d.addEventListener(
      'close',
      () => {
        if (back instanceof HTMLElement && back.isConnected) back.focus()
        resolve(d.returnValue === 'ok')
      },
      { once: true },
    )
  })
}

/**
 * 고르기 상자: 버튼 여러 개 중 하나 (Esc·바깥 = null)
 * const v = await choiceBox({ title, message, choices: [{ value: 'continue', label: '이어서 하기', primary: true }, …] })
 * primary 버튼에 처음 포커스 (Enter = 기본 선택)
 */
let choice = null
export function choiceBox({ title, message = '', choices }) {
  if (!choice) {
    choice = document.createElement('dialog')
    choice.className = 'confirm-box'
    choice.setAttribute('aria-labelledby', 'choice-box-title')
    document.body.append(choice)
  }
  const d = choice
  if (d.open) d.close('')
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  d.innerHTML = `
    <form method="dialog">
      <p class="confirm-box__q" id="choice-box-title">${esc(title)}</p>
      ${message ? `<p class="confirm-box__result">${esc(message)}</p>` : ''}
      <div class="confirm-box__actions">
        <button type="submit" class="nbtn" value="">닫기</button>
        ${choices.map((c) => `<button type="submit" class="nbtn ${c.primary ? 'nbtn--dark' : ''}" value="${esc(c.value)}">${esc(c.label)}</button>`).join('')}
      </div>
    </form>`
  const back = document.activeElement
  d.returnValue = ''
  d.showModal()
  ;(d.querySelector('.nbtn--dark') ?? d.querySelector('.nbtn')).focus()
  return new Promise((resolve) => {
    d.addEventListener(
      'close',
      () => {
        if (back instanceof HTMLElement && back.isConnected) back.focus()
        resolve(d.returnValue || null)
      },
      { once: true },
    )
  })
}
