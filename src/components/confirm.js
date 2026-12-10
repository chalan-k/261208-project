// 활동 영역 아래쪽에 뜨는 확인 창 (브라우저 기본 confirm 대신, 크게·터치하기 쉽게)
import { esc } from '../lib/dom.js'

export function askConfirm(host, { message, yes, no }) {
  return new Promise((resolve) => {
    const returnFocus = document.activeElement
    host.innerHTML = `
      <div class="confirm" role="alertdialog" aria-labelledby="confirm-msg">
        <p id="confirm-msg">${esc(message)}</p>
        <div class="row">
          <button type="button" class="btn btn--primary" data-yes>${esc(yes)}</button>
          <button type="button" class="btn btn--ghost" data-no>${esc(no)}</button>
        </div>
      </div>`
    host.hidden = false
    host.querySelector('[data-yes]').focus()

    function close(answer) {
      host.hidden = true
      host.innerHTML = ''
      host.removeEventListener('click', onClick)
      host.removeEventListener('keydown', onKey)
      if (!answer) returnFocus?.focus?.()
      resolve(answer)
    }
    function onClick(e) {
      if (e.target.closest('[data-yes]')) close(true)
      else if (e.target.closest('[data-no]')) close(false)
    }
    function onKey(e) {
      if (e.key === 'Escape') close(false)
    }
    host.addEventListener('click', onClick)
    host.addEventListener('keydown', onKey)
  })
}
