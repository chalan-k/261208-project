// 학생 [내 정보] 작은 창 (학생 화면 맨 위 줄 오른쪽, 끝내기 버튼 왼쪽 — topbar.js)
// - 내 번호 보기
// - "내 별명: ○○ [바꾸기]" → 칸 하나 + [저장] [취소]. 서버 /api/student-profile이 1~10자·같은 반 중복·쓸 수 없는 낱말·하루 3번을 검사
//   반 설정 [별명 바꾸기 막기](nicknameLocked)가 켜져 있으면 [바꾸기] 대신 "선생님이 별명을 정해 줘요"
//   바꾸면 window에 'nickname-changed' 이벤트 (detail: 새 별명) → 맨 위 이름, 학생 홈 인사 등이 바뀜
// - [PIN 바꾸기]: 지금 PIN → 새 PIN 4자리 → 한 번 더 → /api/student-pin (서버가 지금 PIN을 확인)
// - 바꾸면 window에 'pin-changed' 이벤트 (학생 홈의 "PIN이 아직 1234예요" 띠를 숨김)
// 1234로도 들어갈 수 있고, PIN 바꾸기는 학생이 골라서 함 (결정사항 30)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { getClass, setNickname } from '../lib/store.js'
import { cleanName, nicknameProblem, NICK_MAX, NICK_DAILY_LIMIT } from '../lib/nickname.js'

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
      <div><dt>내 별명</dt><dd class="myinfo__nick">
        <span data-nick-text>${esc(who.nickname || '(아직 없어요)')}</span>
        <button type="button" class="myinfo__change" data-open-nick aria-expanded="false" aria-controls="myinfo-nick" hidden>바꾸기</button>
        <span class="myinfo__locked" data-nick-locked hidden>선생님이 별명을 정해 줘요</span>
      </dd></div>
      <div><dt>PIN</dt><dd data-pin-state>${who.pinChanged === false ? '아직 1234예요' : '내가 정한 PIN'}</dd></div>
    </dl>
    <form class="myinfo__form" id="myinfo-nick" hidden novalidate>
      <div class="myinfo__f">
        <label for="myinfo-nick-input">새 별명 (1~${NICK_MAX}자)</label>
        <input id="myinfo-nick-input" class="myinfo__text" type="text" maxlength="${NICK_MAX}" autocomplete="off" required>
      </div>
      <p class="form-error" data-nick-error role="alert" hidden></p>
      <p class="myinfo__note">진짜 이름은 쓰지 않아요. 별명은 하루에 ${NICK_DAILY_LIMIT}번까지 바꿀 수 있어요.</p>
      <div class="confirm-box__actions">
        <button type="button" class="nbtn" data-nick-cancel>취소</button>
        <button type="submit" class="nbtn nbtn--dark" data-save-nick>저장</button>
      </div>
    </form>
    <p class="myinfo__done" data-nick-done role="status" hidden></p>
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

  // ── 별명 바꾸기
  const nickForm = d.querySelector('#myinfo-nick')
  const nickBtn = d.querySelector('[data-open-nick]')
  const nickInput = d.querySelector('#myinfo-nick-input')
  const nickError = d.querySelector('[data-nick-error]')
  const nickDone = d.querySelector('[data-nick-done]')
  const showNickError = (msg) => {
    nickError.textContent = msg || ''
    nickError.hidden = !msg
  }
  // 선생님이 별명을 정해 주는 반인지 (반 문서를 읽을 때까지 [바꾸기]는 숨김)
  getClass(who.classCode)
    .then((cls) => {
      const locked = cls?.nicknameLocked === true
      nickBtn.hidden = locked
      d.querySelector('[data-nick-locked]').hidden = !locked
    })
    .catch(() => (nickBtn.hidden = false))
  function closeNick() {
    nickForm.hidden = true
    nickBtn.setAttribute('aria-expanded', 'false')
    showNickError('')
  }
  nickBtn.addEventListener('click', () => {
    nickDone.hidden = true
    nickForm.hidden = false
    nickBtn.setAttribute('aria-expanded', 'true')
    nickInput.value = who.nickname || ''
    nickInput.focus()
    nickInput.select()
  })
  d.querySelector('[data-nick-cancel]').addEventListener('click', () => {
    closeNick()
    nickBtn.focus()
  })
  nickForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    const nick = cleanName(nickInput.value)
    const problem = nicknameProblem(nick)
    if (problem) {
      showNickError(problem)
      return nickInput.focus()
    }
    if (nick === who.nickname) {
      closeNick()
      return nickBtn.focus()
    }
    const btn = d.querySelector('[data-save-nick]')
    btn.disabled = true
    btn.textContent = '저장하는 중…'
    try {
      const res = await setNickname(nick)
      who.nickname = res.nickname
      d.querySelector('[data-nick-text]').textContent = res.nickname
      closeNick()
      nickDone.textContent = res.left == null ? '별명을 정했어요.' : `별명을 바꿨어요. 오늘 ${res.left}번 더 바꿀 수 있어요.`
      nickDone.hidden = false
      window.dispatchEvent(new CustomEvent('nickname-changed', { detail: res.nickname }))
      nickBtn.focus()
    } catch (err) {
      console.error(err)
      showNickError(err.status ? err.message : '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
      if (err.status === 403) nickBtn.hidden = true
      nickInput.focus()
    } finally {
      btn.disabled = false
      btn.textContent = '저장'
    }
  })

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
