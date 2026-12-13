// 학생 [내 정보] 작은 창 (학생 화면 맨 위 줄 오른쪽, 끝내기 버튼 왼쪽 — topbar.js)
// - 내 번호·별명 보기
// - [PIN 바꾸기]: 지금 PIN → 새 PIN 4자리 → 한 번 더 → /api/student-pin (서버가 지금 PIN을 확인)
// - 바꾸면 window에 'pin-changed' 이벤트 (학생 홈의 "PIN이 아직 1234예요" 띠를 숨김)
// 1234로도 들어갈 수 있고, PIN 바꾸기는 학생이 골라서 함 (결정사항 30)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'

/** 서버(netlify/lib/pin.mjs weakPinReason)와 같은 검사. 최종 확인은 서버가 함 */
function weakPinReason(pin) {
  if (!/^\d{4}$/.test(pin)) return '새 PIN은 숫자 4자리로 만들어요.'
  if (/^(\d)\1{3}$/.test(pin)) return '같은 숫자 4개는 쓸 수 없어요. 다른 숫자를 섞어 주세요.'
  if (pin === '1234' || pin === '4321') return '1234나 4321은 너무 쉬워요. 다른 숫자로 만들어 주세요.'
  return null
}

const pinInput = (id, label) => `
  <div class="myinfo__f">
    <label for="${id}">${label}</label>
    <input id="${id}" class="myinfo__pin mono" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" required>
  </div>`

/**
 * @param who { number, nickname, pinChanged }
 * @param opts.pin true면 PIN 바꾸기 칸을 펼친 채로 열기 ([지금 바꾸기])
 * @returns Promise (창이 닫히면 끝남)
 */
export function openMyInfo(who, { pin = false } = {}) {
  const d = document.createElement('dialog')
  d.className = 'confirm-box myinfo'
  d.setAttribute('aria-labelledby', 'myinfo-title')
  d.innerHTML = `
    <p class="confirm-box__q" id="myinfo-title">내 정보</p>
    <dl class="myinfo__list">
      <div><dt>번호</dt><dd class="mono">${esc(who.number ?? '')}번</dd></div>
      <div><dt>별명</dt><dd>${esc(who.nickname || '(아직 없어요)')}</dd></div>
      <div><dt>PIN</dt><dd data-pin-state>${who.pinChanged === false ? '아직 1234예요' : '내가 정한 PIN'}</dd></div>
    </dl>
    <button type="button" class="nbtn" data-open-pin aria-expanded="false" aria-controls="myinfo-pin">PIN 바꾸기</button>
    <form class="myinfo__form" id="myinfo-pin" hidden novalidate>
      ${pinInput('myinfo-cur', '지금 PIN')}
      ${pinInput('myinfo-new', '새 PIN 4자리')}
      ${pinInput('myinfo-again', '새 PIN 한 번 더')}
      <p class="form-error" data-pin-error role="alert" hidden></p>
      <p class="myinfo__note">🔒 새 PIN은 친구에게 알려 주지 마세요. 잊어버리면 선생님께 말해요.</p>
      <div class="confirm-box__actions">
        <button type="submit" class="nbtn nbtn--dark" data-save-pin>PIN 바꾸기</button>
      </div>
    </form>
    <p class="myinfo__done" data-pin-done role="status" hidden>PIN을 바꿨어요. 다음에 들어올 때 새 PIN을 눌러요.</p>
    <form method="dialog" class="confirm-box__actions">
      <button type="submit" class="nbtn" value="close">닫기</button>
    </form>`
  document.body.append(d)
  const back = document.activeElement
  const form = d.querySelector('#myinfo-pin')
  const openBtn = d.querySelector('[data-open-pin]')
  const error = d.querySelector('[data-pin-error]')
  const showError = (msg, field) => {
    error.textContent = msg
    error.hidden = !msg
    if (field) {
      field.value = ''
      field.focus()
    }
  }

  function openPin() {
    form.hidden = false
    openBtn.hidden = true
    openBtn.setAttribute('aria-expanded', 'true')
    d.querySelector('#myinfo-cur').focus()
  }
  openBtn.addEventListener('click', openPin)
  // 숫자만
  form.addEventListener('input', (e) => {
    if (e.target.matches('.myinfo__pin')) e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4)
  })

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const cur = d.querySelector('#myinfo-cur')
    const next = d.querySelector('#myinfo-new')
    const again = d.querySelector('#myinfo-again')
    if (!/^\d{4}$/.test(cur.value)) return showError('지금 PIN 4자리를 넣어 주세요.', cur)
    const weak = weakPinReason(next.value)
    if (weak) return showError(weak, next)
    if (next.value === cur.value) return showError('지금 PIN과 다른 숫자로 만들어 주세요.', next)
    if (again.value !== next.value) return showError('새 PIN 두 번이 달라요. 한 번 더 넣어 주세요.', again)
    showError('')
    const btn = d.querySelector('[data-save-pin]')
    btn.disabled = true
    btn.textContent = '바꾸는 중…'
    try {
      await callApi('student-pin', { currentPin: cur.value, newPin: next.value })
      form.hidden = true
      d.querySelector('[data-pin-done]').hidden = false
      d.querySelector('[data-pin-state]').textContent = '내가 정한 PIN'
      who.pinChanged = true
      window.dispatchEvent(new CustomEvent('pin-changed'))
      d.querySelector('[value="close"]').focus()
    } catch (err) {
      console.error(err)
      const wrongCurrent = err.status === 401
      showError(err.status ? err.message : '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?', wrongCurrent ? cur : null)
    } finally {
      btn.disabled = false
      btn.textContent = 'PIN 바꾸기'
    }
  })

  return new Promise((resolve) => {
    d.addEventListener('close', () => {
      d.remove()
      if (back instanceof HTMLElement && back.isConnected) back.focus()
      resolve()
    })
    d.showModal()
    if (pin) openPin()
    else openBtn.focus()
  })
}
