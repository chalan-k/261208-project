// [학생] 탭: 학생 일괄 만들기 → 로그인 카드 인쇄, 학생 목록과 관리
// 처음 비밀번호는 모두 1234 → 학생이 처음 들어올 때 새로 만듦. 목록에 "아직 1234 / 비밀번호 바꿈" 표시(students.pinChanged)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { listStudents, setStudentActive } from '../lib/store.js'

export const PRINT_KEY = 'gcn:printCards'

/** 번호를 인쇄 화면으로 넘기기 (카드에는 "처음 비밀번호: 1234"가 찍힘) */
function openPrintCards(cls, cards) {
  sessionStorage.setItem(
    PRINT_KEY,
    JSON.stringify({ classCode: cls.classCode, className: cls.name, url: `${location.origin}/`, cards }),
  )
  location.href = '/print-cards.html'
}

// pinChanged: false = 아직 1234, true = 학생이 바꿈, 값 없음 = 예전 방식(무작위 PIN)으로 만든 학생
function pinBadge(s) {
  if (s.pinChanged === false) return '<span class="badge badge--off">아직 1234</span>'
  if (s.pinChanged === true) return '<span class="badge">비밀번호 바꿈</span>'
  return '<span class="muted">예전 PIN</span>'
}

function formatTime(ts) {
  const d = ts?.toDate?.()
  if (!d) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export async function render(panel, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = `<h2>학생</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>`
    return
  }

  panel.innerHTML = `
    <h2>학생 <span class="sub">${esc(cls.name)} · <span class="mono">${esc(cls.classCode)}</span></span></h2>

    <section class="section">
      <h3>학생 만들기</h3>
      <form class="row-form" id="make-students" novalidate>
        <label for="st-count">인원 수</label>
        <input id="st-count" type="number" inputmode="numeric" min="1" max="40" value="${esc(cls.studentCount || 25)}" />
        <span>명</span>
        <button type="submit" class="btn btn--primary">학생 만들고 카드 인쇄</button>
        <span class="pin-hint">🔑 처음 비밀번호는 모두 <b>1234</b>예요. 학생이 처음 들어올 때 새로 만들어요.</span>
      </form>
      <p class="help">이미 있는 번호는 건너뛰어요. 비밀번호를 잊은 학생은 아래 목록에서 [비밀번호 1234로 되돌리기]를 눌러 주세요.
        아직 1234인 동안은 반 코드와 번호를 아는 친구가 대신 들어갈 수 있으니, 첫 시간에 모두 바꿨는지 확인해 주세요.</p>
      <p class="form-error" data-error role="alert" hidden></p>
    </section>

    <section class="section">
      <h3>학생 목록 <span class="sub" data-count></span></h3>
      <div data-list><p class="placeholder-text">불러오는 중이에요…</p></div>
    </section>`

  const error = panel.querySelector('[data-error]')
  const listBox = panel.querySelector('[data-list]')
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  let students = []

  async function loadList() {
    try {
      students = await listStudents(cls.classCode)
    } catch (err) {
      console.error(err)
      listBox.innerHTML = `<p class="form-error">학생 목록을 불러오지 못했어요. ${
        err?.code === 'permission-denied' ? 'Firestore 보안 규칙을 최신(docs/firestore.rules)으로 게시했는지 확인해 주세요.' : '다시 시도해 주세요.'
      }</p>`
      return
    }
    panel.querySelector('[data-count]').textContent = `(${students.length}명)`
    if (!students.length) {
      listBox.innerHTML = '<p class="placeholder-text">아직 학생이 없어요. 위에서 인원 수를 넣고 만들어 주세요.</p>'
      return
    }
    listBox.innerHTML = `
      <table class="table">
        <thead><tr><th scope="col">번호</th><th scope="col">별명</th><th scope="col">마지막 입장</th><th scope="col">비밀번호</th><th scope="col">상태</th><th scope="col">관리</th></tr></thead>
        <tbody>
          ${students
            .map(
              (s) => `<tr${s.active === false ? ' class="is-off"' : ''}>
                <td class="num-cell">${s.number}</td>
                <td>${s.nickname ? esc(s.nickname) : '<span class="muted">아직 없음</span>'}</td>
                <td>${formatTime(s.lastLoginAt)}</td>
                <td>${pinBadge(s)}</td>
                <td>${s.active === false ? '<span class="badge badge--off">사용 중지</span>' : '<span class="badge">사용 중</span>'}</td>
                <td class="actions">
                  <button type="button" class="btn btn--small" data-act="resetPin" data-num="${s.number}">비밀번호 1234로 되돌리기</button>
                  <button type="button" class="btn btn--small" data-act="unlock" data-num="${s.number}">잠금 풀기</button>
                  <button type="button" class="btn btn--small" data-act="toggle" data-num="${s.number}">${s.active === false ? '다시 사용' : '사용 중지'}</button>
                </td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
  }

  panel.querySelector('#make-students').addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    const count = Number(panel.querySelector('#st-count').value)
    if (!Number.isInteger(count) || count < 1 || count > 40) return showError('인원 수는 1~40으로 넣어 주세요.')
    const btn = e.submitter
    if (btn) btn.disabled = true
    try {
      const { created } = await callApi('teacher', { action: 'createStudents', classCode: cls.classCode, count })
      if (!created.length) {
        ctx.notify('새로 만든 학생이 없어요. 1~' + count + '번 학생이 이미 모두 있어요.')
        await loadList()
      } else {
        openPrintCards(cls, created)
        return
      }
    } catch (err) {
      console.error(err)
      showError(err.message)
    }
    if (btn) btn.disabled = false
  })

  listBox.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]')
    if (!btn) return
    const number = Number(btn.dataset.num)
    const s = students.find((x) => x.number === number)
    btn.disabled = true
    try {
      if (btn.dataset.act === 'resetPin') {
        if (!confirm(`${number}번 학생의 비밀번호를 1234로 되돌릴까요?
지금 비밀번호는 더 이상 쓸 수 없고, 다음에 들어올 때 새 비밀번호를 만들어요.`)) return
        await callApi('teacher', { action: 'resetPin', classCode: cls.classCode, number })
        ctx.notify(`${number}번 학생의 비밀번호를 1234로 되돌렸어요. (잠금도 풀렸어요)`)
        await loadList()
        return
      }
      if (btn.dataset.act === 'unlock') {
        await callApi('teacher', { action: 'unlock', classCode: cls.classCode, number })
        ctx.notify(`${number}번 학생의 잠금을 풀었어요.`)
      }
      if (btn.dataset.act === 'toggle') {
        const next = s.active === false
        if (!next && !confirm(`${number}번 학생을 사용 중지할까요? 다시 사용으로 바꿀 때까지 입장할 수 없어요.`)) return
        await setStudentActive(s.uid, next)
        ctx.notify(`${number}번 학생을 ${next ? '다시 사용하게' : '사용 중지'}했어요.`)
        await loadList()
      }
    } catch (err) {
      console.error(err)
      ctx.notify(err.message || '잠깐 문제가 생겼어요. 다시 해 볼까요?')
    } finally {
      btn.disabled = false
    }
  })

  await loadList()
}
