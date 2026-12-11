// [학생] 탭: 학생 일괄 만들기 → 로그인 카드 인쇄, 학생 목록과 관리
// 처음 비밀번호는 모두 1234 → 학생이 처음 들어올 때 새로 만듦. 목록에 "아직 1234 / 비밀번호 바꿈" 표시(students.pinChanged)
// 여러 학생 한꺼번에: 체크박스로 고르고 도구 막대에서 작업 (서버 /api/teacher action "bulk")
// 한 명: 줄 끝 [⋯] 메뉴 (같은 bulk 작업을 그 학생 한 명에게)
// 잠김 표시: students.locked + lockedUntil (서버가 잠글 때·풀 때 기록, 5분 지나면 저절로 풀린 것으로 봄)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { listStudents } from '../lib/store.js'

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

export function isLocked(s, now = Date.now()) {
  if (s.locked !== true) return false
  const until = s.lockedUntil?.toMillis?.()
  return until == null || until > now
}

function statusBadges(s) {
  const out = []
  if (s.active === false) out.push('<span class="nbadge nbadge--dark">사용 중지</span>')
  if (isLocked(s)) out.push('<span class="nbadge nbadge--line">🔒 잠김</span>')
  return out.join(' ') || '<span class="muted">사용 중</span>'
}

function formatTime(ts) {
  const d = ts?.toDate?.()
  if (!d) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "3번, 7번, 12번" (많으면 앞 12명만 쓰고 "…") */
export function numberList(numbers) {
  const shown = numbers.slice(0, 12).map((n) => `${n}번`).join(', ')
  return numbers.length > 12 ? `${shown} …` : shown
}

// 작업마다 확인 문구와 결과 (결과를 꼭 알려 줌)
export const OPS = {
  resetPin: {
    label: '비밀번호 1234로 되돌리기',
    ok: '되돌리기',
    ask: (who) => `${who}의 비밀번호를 1234로 되돌릴까요?`,
    result: '학생은 다음에 들어올 때 새 비밀번호를 만들어요. 잠금도 함께 풀려요.',
    done: '비밀번호를 1234로 되돌렸어요',
  },
  unlock: {
    label: '잠금 풀기',
    ok: '잠금 풀기',
    ask: (who) => `${who}의 잠금을 풀까요?`,
    result: '비밀번호를 여러 번 틀려 잠긴 학생도 바로 다시 들어올 수 있어요.',
    done: '잠금을 풀었어요',
  },
  disable: {
    label: '사용 중지',
    ok: '사용 중지',
    ask: (who) => `${who}을(를) 사용 중지할까요?`,
    result: '이 학생들은 들어올 수 없게 돼요. 감상 기록은 지워지지 않고, [사용 다시 허용]으로 되돌릴 수 있어요.',
    done: '사용 중지했어요',
    danger: true,
  },
  enable: {
    label: '사용 다시 허용',
    ok: '다시 허용',
    ask: (who) => `${who}의 사용을 다시 허용할까요?`,
    result: '이 학생들은 다시 들어올 수 있게 돼요.',
    done: '사용을 다시 허용했어요',
  },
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
      <p class="help">이미 있는 번호는 건너뛰어요. 비밀번호를 잊은 학생은 아래 목록에서 골라 [비밀번호 1234로 되돌리기]를 눌러 주세요.
        아직 1234인 동안은 반 코드와 번호를 아는 친구가 대신 들어갈 수 있으니, 첫 시간에 모두 바꿨는지 확인해 주세요.</p>
      <p class="form-error" data-error role="alert" hidden></p>
    </section>

    <section class="section">
      <h3>학생 목록 <span class="sub" data-count></span></h3>
      <div class="bulk-bar" data-bulk hidden></div>
      <div data-list><p class="placeholder-text">불러오는 중이에요…</p></div>
    </section>

    <div class="row-menu" data-menu role="menu" hidden></div>

    <dialog class="confirm-box" data-confirm aria-labelledby="confirm-q">
      <form method="dialog">
        <p class="confirm-box__q" id="confirm-q" data-q></p>
        <p class="confirm-box__result" data-result></p>
        <div class="confirm-box__actions">
          <button type="submit" class="nbtn" value="cancel">취소</button>
          <button type="submit" class="nbtn nbtn--dark" value="ok" data-ok></button>
        </div>
      </form>
    </dialog>`

  const error = panel.querySelector('[data-error]')
  const listBox = panel.querySelector('[data-list]')
  const bulkBar = panel.querySelector('[data-bulk]')
  const menu = panel.querySelector('[data-menu]')
  const confirmBox = panel.querySelector('[data-confirm]')
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  let students = []
  const selected = new Set() // 고른 번호
  let busy = false

  // ── 확인 상자 (화면 안): 누른 버튼에 따라 true/false
  function ask(op, numbers, whoText) {
    const o = OPS[op]
    const who = whoText || `${numberList(numbers)} (${numbers.length}명)`
    confirmBox.querySelector('[data-q]').textContent = o.ask(who)
    confirmBox.querySelector('[data-result]').textContent = o.result
    const okBtn = confirmBox.querySelector('[data-ok]')
    okBtn.textContent = o.ok
    okBtn.classList.toggle('nbtn--danger', !!o.danger)
    confirmBox.returnValue = ''
    confirmBox.showModal()
    okBtn.focus()
    return new Promise((resolve) => {
      confirmBox.addEventListener('close', () => resolve(confirmBox.returnValue === 'ok'), { once: true })
    })
  }

  async function runOp(op, numbers, whoText) {
    if (busy || !numbers.length) return
    closeMenu()
    if (!(await ask(op, numbers, whoText))) return
    busy = true
    renderBulkBar()
    try {
      const { done, skipped } = await callApi('teacher', { action: 'bulk', classCode: cls.classCode, numbers, op })
      ctx.notify(
        `${done}명 완료 · ${OPS[op].done}` + (skipped.length ? ` (없는 번호: ${skipped.join(', ')})` : ''),
      )
      selected.clear()
    } catch (err) {
      console.error(err)
      ctx.notify(err.message || '잠깐 문제가 생겼어요. 다시 해 볼까요?')
    } finally {
      busy = false
    }
    await loadList()
  }

  // ── 표 위 막대: 고른 학생이 있으면 도구 막대, 없으면 [전체 잠금 풀기]만
  function renderBulkBar() {
    bulkBar.hidden = !students.length
    if (!students.length) return
    const dis = busy ? ' disabled' : ''
    if (!selected.size) {
      bulkBar.classList.remove('is-active')
      bulkBar.innerHTML = `<button type="button" class="nbtn nbtn--small" data-all-unlock${dis}>🔓 전체 잠금 풀기</button>`
      return
    }
    bulkBar.classList.add('is-active')
    bulkBar.innerHTML = `
      <span class="bulk-bar__count" aria-live="polite"><b>${selected.size}명</b> 선택됨</span>
      ${Object.entries(OPS)
        .map(([op, o]) => `<button type="button" class="nbtn${o.danger ? ' nbtn--danger' : ''}" data-op="${op}"${dis}>${o.label}</button>`)
        .join('')}
      <span class="bulk-bar__spacer"></span>
      <button type="button" class="nbtn nbtn--plain" data-clear${dis}>선택 해제</button>`
  }

  function syncChecks() {
    for (const box of listBox.querySelectorAll('[data-pick]')) {
      box.checked = selected.has(Number(box.dataset.pick))
      box.closest('tr').classList.toggle('is-picked', box.checked)
    }
    const all = listBox.querySelector('[data-pick-all]')
    if (all) {
      all.checked = selected.size > 0 && selected.size === students.length
      all.indeterminate = selected.size > 0 && selected.size < students.length
    }
    renderBulkBar()
  }

  async function loadList() {
    try {
      students = await listStudents(cls.classCode)
    } catch (err) {
      console.error(err)
      listBox.innerHTML = `<p class="form-error">학생 목록을 불러오지 못했어요. ${
        err?.code === 'permission-denied' ? 'Firestore 보안 규칙을 최신(docs/firestore.rules)으로 게시했는지 확인해 주세요.' : '다시 시도해 주세요.'
      }</p>`
      bulkBar.hidden = true
      return
    }
    for (const n of [...selected]) if (!students.some((s) => s.number === n)) selected.delete(n)
    panel.querySelector('[data-count]').textContent = `(${students.length}명)`
    if (!students.length) {
      listBox.innerHTML = '<p class="placeholder-text">아직 학생이 없어요. 위에서 인원 수를 넣고 만들어 주세요.</p>'
      renderBulkBar()
      return
    }
    listBox.innerHTML = `
      <table class="table students-table">
        <thead><tr>
          <th scope="col" class="pick-cell"><label class="pick"><input type="checkbox" data-pick-all /><span class="visually-hidden">전체 선택</span></label></th>
          <th scope="col">번호</th><th scope="col">별명</th><th scope="col">마지막 입장</th><th scope="col">비밀번호</th><th scope="col">상태</th>
          <th scope="col" class="menu-cell"><span class="visually-hidden">관리</span></th>
        </tr></thead>
        <tbody>
          ${students
            .map(
              (s) => `<tr class="${s.active === false ? 'is-disabled' : ''}">
                <td class="pick-cell"><label class="pick"><input type="checkbox" data-pick="${s.number}" /><span class="visually-hidden">${s.number}번 선택</span></label></td>
                <td class="num-cell">${s.number}</td>
                <td>${s.nickname ? esc(s.nickname) : '<span class="muted">아직 없음</span>'}</td>
                <td>${formatTime(s.lastLoginAt)}</td>
                <td>${pinBadge(s)}</td>
                <td>${statusBadges(s)}</td>
                <td class="menu-cell"><button type="button" class="dots-btn" data-menu-for="${s.number}" aria-haspopup="menu" aria-expanded="false" aria-label="${s.number}번 관리">⋯</button></td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
    syncChecks()
  }

  // ── 줄 끝 [⋯] 메뉴
  let menuNumber = null
  let menuButton = null
  function closeMenu() {
    menu.hidden = true
    menuButton?.setAttribute('aria-expanded', 'false')
    menuNumber = null
    menuButton = null
  }
  function openMenu(btn) {
    const number = Number(btn.dataset.menuFor)
    const s = students.find((x) => x.number === number)
    if (!s) return
    menuNumber = number
    menuButton = btn
    btn.setAttribute('aria-expanded', 'true')
    const items = ['resetPin', 'unlock', s.active === false ? 'enable' : 'disable']
    menu.innerHTML = items
      .map((op) => `<button type="button" role="menuitem" class="row-menu__item${OPS[op].danger ? ' is-danger' : ''}" data-menu-op="${op}">${OPS[op].label}</button>`)
      .join('')
    menu.hidden = false
    // 버튼 바로 아래, 화면 밖으로 나가지 않게
    const r = btn.getBoundingClientRect()
    const w = menu.offsetWidth
    const h = menu.offsetHeight
    const top = r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4
    menu.style.top = `${Math.max(4, top)}px`
    menu.style.left = `${Math.max(4, r.right - w)}px`
    menu.querySelector('button').focus()
  }

  menu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-menu-op]')
    if (!item || menuNumber == null) return
    const number = menuNumber
    const btn = menuButton
    closeMenu()
    runOp(item.dataset.menuOp, [number], `${number}번 학생`).finally(() => btn?.isConnected && btn.focus())
  })
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'Escape') {
      const btn = menuButton
      closeMenu()
      btn?.focus()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(i + 1) % items.length].focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(i - 1 + items.length) % items.length].focus()
    }
  })
  function onOutside(e) {
    if (!panel.isConnected) return document.removeEventListener('pointerdown', onOutside)
    if (!menu.hidden && !menu.contains(e.target) && !e.target.closest('[data-menu-for]')) closeMenu()
  }
  document.addEventListener('pointerdown', onOutside)
  // 화면이 움직이면 메뉴 위치가 어긋나므로 닫기
  function onScroll() {
    if (!panel.isConnected) return window.removeEventListener('scroll', onScroll, true)
    if (!menu.hidden) closeMenu()
  }
  window.addEventListener('scroll', onScroll, true)

  // ── 표: 체크박스, [⋯]
  listBox.addEventListener('change', (e) => {
    if (e.target.matches('[data-pick-all]')) {
      if (e.target.checked) students.forEach((s) => selected.add(s.number))
      else selected.clear()
    } else if (e.target.matches('[data-pick]')) {
      const n = Number(e.target.dataset.pick)
      if (e.target.checked) selected.add(n)
      else selected.delete(n)
    } else return
    syncChecks()
  })
  listBox.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu-for]')
    if (!btn) return
    if (menuButton === btn) closeMenu()
    else openMenu(btn)
  })

  // ── 도구 막대
  bulkBar.addEventListener('click', (e) => {
    const t = e.target.closest('button')
    if (!t || t.disabled) return
    if (t.hasAttribute('data-clear')) {
      selected.clear()
      syncChecks()
    } else if (t.hasAttribute('data-all-unlock')) {
      runOp('unlock', students.map((s) => s.number), `우리 반 학생 모두 (${students.length}명)`)
    } else if (t.dataset.op) {
      runOp(t.dataset.op, [...selected].sort((a, b) => a - b))
    }
  })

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

  await loadList()
}
