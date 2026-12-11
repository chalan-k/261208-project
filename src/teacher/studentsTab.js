// [학생] 탭: 학생 일괄 만들기 → 로그인 카드 인쇄, 학생 목록과 관리 (기능명세 5-3)
// 처음 비밀번호는 모두 1234 → 학생이 처음 들어올 때 새로 만듦. 비밀번호 칸 "1234 (아직 안 바꿈) / 학생이 바꿈" (students.pinChanged)
// 모든 작업은 서버 /api/teacher action "bulk" { classCode, numbers, op } (한 명이면 번호 하나)
// - 줄마다: 상태 칸 오른쪽에 [1234로 되돌리기] [잠김 풀기] [들어오기 막기 / 막기 풀기]
// - 표 위에 늘: [전체 잠김 풀기] [전체 비밀번호 1234로 되돌리기] + 잠김·막힘 차이 안내
// - 체크박스로 고르면 도구 막대 "○명 선택됨 …"
// 잠김 = 학생이 비밀번호를 5번 틀려 5분 동안 저절로 막힘 (students.locked + lockedUntil, 서버만 씀)
// 막힘 = 선생님이 일부러 막아 둠 (students.active = false)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { listStudents } from '../lib/store.js'

export const PRINT_KEY = 'gcn:printCards'
const LONG_PRESS_MS = 500

/** 번호를 인쇄 화면으로 넘기기 (카드에는 "처음 비밀번호: 1234"가 찍힘) */
function openPrintCards(cls, cards) {
  sessionStorage.setItem(
    PRINT_KEY,
    JSON.stringify({ classCode: cls.classCode, className: cls.name, url: `${location.origin}/`, cards }),
  )
  location.href = '/print-cards.html'
}

// pinChanged: false = 아직 1234, true = 학생이 바꿈, 값 없음 = 예전 방식(무작위 비밀번호로 만든 학생, 1234 아님)
function pinText(s) {
  if (s.pinChanged === false) return '<span class="st-pin st-pin--default">1234 (아직 안 바꿈)</span>'
  if (s.pinChanged === true) return '<span class="st-pin">학생이 바꿈</span>'
  return '<span class="st-pin" title="예전 방식으로 만든 학생이라 처음 비밀번호가 1234가 아니에요. 잊어버렸으면 [1234로 되돌리기]를 눌러 주세요.">1234 아님 (예전 방식)</span>'
}

/** 잠김이면 남은 분(1 이상), 아니면 0 */
export function lockedMinutes(s, now = Date.now()) {
  if (s.locked !== true) return 0
  const until = s.lockedUntil?.toMillis?.()
  if (until == null) return 5
  return until > now ? Math.max(1, Math.ceil((until - now) / 60000)) : 0
}
export const isLocked = (s, now) => lockedMinutes(s, now) > 0

function statusText(s) {
  const out = []
  if (s.active === false) out.push('<span class="st-status st-status--blocked">막힘 <span class="st-status__why">(선생님이 막음)</span></span>')
  const min = lockedMinutes(s)
  if (min) out.push(`<span class="st-status st-status--locked">잠김 <span class="st-status__why">(비밀번호 5번 틀림, ${min}분 뒤 자동으로 풀림)</span></span>`)
  return out.join('') || '<span class="st-status">사용 중</span>'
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

// 작업마다 버튼 이름, 한 줄 설명(마우스를 올리거나 길게 누르면), 확인 문구와 결과
export const OPS = {
  resetPin: {
    label: '1234로 되돌리기',
    tip: '비밀번호를 잊은 학생의 비밀번호를 1234로 되돌려요. 다음에 들어올 때 새로 만들어요.',
    ok: '되돌리기',
    ask: (who) => `${who}의 비밀번호를 1234로 되돌릴까요?`,
    result: '학생은 다음에 들어올 때 새 비밀번호를 만들어요. 잠김도 함께 풀려요.',
    done: '비밀번호를 1234로 되돌렸어요',
  },
  unlock: {
    label: '잠김 풀기',
    tip: '비밀번호를 여러 번 틀려 잠긴 학생을 바로 풀어 줘요. 5분이 지나면 저절로도 풀려요.',
    ok: '잠김 풀기',
    ask: (who) => `${who}의 잠김을 풀까요?`,
    result: '비밀번호를 여러 번 틀려 잠긴 학생도 바로 다시 들어올 수 있어요.',
    done: '잠김을 풀었어요',
  },
  disable: {
    label: '들어오기 막기',
    tip: '전학 간 학생처럼 더 이상 쓰지 않는 번호를 막아요. 기록은 지워지지 않아요.',
    ok: '들어오기 막기',
    ask: (who) => `${who}${/학생$/.test(who) ? '이' : '이(가)'} 들어오지 못하게 막을까요?`,
    result: '이 학생들은 들어올 수 없게 돼요. 감상 기록은 지워지지 않고, [막기 풀기]로 되돌릴 수 있어요.',
    done: '들어오지 못하게 막았어요',
    danger: true,
  },
  enable: {
    label: '막기 풀기',
    tip: '선생님이 막아 둔 번호를 다시 들어올 수 있게 해요.',
    ok: '막기 풀기',
    ask: (who) => `${who}의 막기를 풀까요?`,
    result: '이 학생들은 다시 들어올 수 있게 돼요.',
    done: '막기를 풀었어요',
  },
}

// 표 위 "전체" 버튼
const ALL_OPS = {
  unlock: { label: '전체 잠김 풀기', ask: (n) => `우리 반 학생 ${n}명 모두의 잠김을 풀까요?`, ok: '모두 풀기' },
  resetPin: {
    label: '전체 비밀번호 1234로 되돌리기',
    ask: (n) => `우리 반 학생 ${n}명 모두의 비밀번호를 1234로 되돌릴까요?`,
    result: '학생들은 다음에 들어올 때 새 비밀번호를 만들어요.',
    ok: '모두 되돌리기',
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
      <p class="help">이미 있는 번호는 건너뛰어요. 비밀번호를 잊은 학생은 아래 표에서 [1234로 되돌리기]를 눌러 주세요.
        아직 1234인 동안은 반 코드와 번호를 아는 친구가 대신 들어갈 수 있으니, 첫 시간에 모두 바꿨는지 확인해 주세요.</p>
      <p class="form-error" data-error role="alert" hidden></p>
    </section>

    <section class="section">
      <h3>학생 목록 <span class="sub" data-count></span></h3>
      <div class="st-all" data-all-bar hidden>
        <button type="button" class="st-btn" data-all-op="unlock" data-tip="${esc(OPS.unlock.tip)}">${ALL_OPS.unlock.label}</button>
        <button type="button" class="st-btn" data-all-op="resetPin" data-tip="${esc(OPS.resetPin.tip)}">${ALL_OPS.resetPin.label}</button>
        <p class="st-legend">잠김 = 비밀번호를 여러 번 틀려 잠깐 막힘 · 막힘 = 선생님이 막아 둠</p>
      </div>
      <div class="bulk-bar" data-bulk hidden></div>
      <div class="table-wrap" data-list><p class="placeholder-text">불러오는 중이에요…</p></div>
    </section>

    <div class="st-tip" data-tip-box role="tooltip" hidden></div>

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
  const allBar = panel.querySelector('[data-all-bar]')
  const bulkBar = panel.querySelector('[data-bulk]')
  const tipBox = panel.querySelector('[data-tip-box]')
  const confirmBox = panel.querySelector('[data-confirm]')
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  let students = []
  const selected = new Set() // 고른 번호
  let busy = false

  // ── 확인 상자 (화면 안): 누른 버튼에 따라 true/false
  function ask({ question, result = '', ok }) {
    confirmBox.querySelector('[data-q]').textContent = question
    const r = confirmBox.querySelector('[data-result]')
    r.textContent = result
    r.hidden = !result
    const okBtn = confirmBox.querySelector('[data-ok]')
    okBtn.textContent = ok
    confirmBox.returnValue = ''
    confirmBox.showModal()
    okBtn.focus()
    return new Promise((resolve) => {
      confirmBox.addEventListener('close', () => resolve(confirmBox.returnValue === 'ok'), { once: true })
    })
  }

  async function runOp(op, numbers, question) {
    if (busy || !numbers.length) return
    hideTip()
    const o = OPS[op]
    const confirmed = await ask(
      question ?? { question: o.ask(`${numberList(numbers)} (${numbers.length}명)`), result: o.result, ok: o.ok },
    )
    if (!confirmed) return
    busy = true
    renderBars()
    try {
      const { done, skipped } = await callApi('teacher', { action: 'bulk', classCode: cls.classCode, numbers, op })
      ctx.notify(`${done}명 완료 · ${o.done}` + (skipped.length ? ` (없는 번호: ${skipped.join(', ')})` : ''))
      selected.clear()
    } catch (err) {
      console.error(err)
      ctx.notify(err.message || '잠깐 문제가 생겼어요. 다시 해 볼까요?')
    } finally {
      busy = false
    }
    await loadList()
  }

  // ── 표 위: 전체 버튼(늘) + 고른 학생이 있으면 도구 막대
  function renderBars() {
    allBar.hidden = !students.length
    allBar.querySelectorAll('button').forEach((b) => (b.disabled = busy))
    bulkBar.hidden = !selected.size
    if (!selected.size) {
      bulkBar.innerHTML = ''
      return
    }
    const dis = busy ? ' disabled' : ''
    bulkBar.innerHTML = `
      <span class="bulk-bar__count" aria-live="polite"><b>${selected.size}명</b> 선택됨</span>
      ${Object.entries(OPS)
        .map(([op, o]) => `<button type="button" class="st-btn" data-op="${op}" data-tip="${esc(o.tip)}"${dis}>${o.label}</button>`)
        .join('')}
      <span class="bulk-bar__spacer"></span>
      <button type="button" class="st-btn st-btn--plain" data-clear${dis}>선택 해제</button>`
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
    renderBars()
  }

  // 줄마다 버튼 3개: [1234로 되돌리기] [잠김 풀기(잠겼을 때만 진하게)] [들어오기 막기 / 막기 풀기]
  function rowButtons(s) {
    const locked = isLocked(s)
    const blockOp = s.active === false ? 'enable' : 'disable'
    const btn = (op, extra = '') =>
      `<button type="button" class="st-btn" data-row-op="${op}" data-num="${s.number}" data-tip="${esc(OPS[op].tip)}"
               aria-label="${s.number}번 ${OPS[op].label}"${extra}>${OPS[op].label}</button>`
    return `<div class="st-actions">
      ${btn('resetPin')}
      ${btn('unlock', locked ? '' : ' aria-disabled="true"')}
      ${btn(blockOp)}
    </div>`
  }

  async function loadList() {
    try {
      students = await listStudents(cls.classCode)
    } catch (err) {
      console.error(err)
      listBox.innerHTML = `<p class="form-error">학생 목록을 불러오지 못했어요. ${
        err?.code === 'permission-denied' ? 'Firestore 보안 규칙을 최신(docs/firestore.rules)으로 게시했는지 확인해 주세요.' : '다시 시도해 주세요.'
      }</p>`
      allBar.hidden = true
      bulkBar.hidden = true
      return
    }
    for (const n of [...selected]) if (!students.some((s) => s.number === n)) selected.delete(n)
    panel.querySelector('[data-count]').textContent = `(${students.length}명)`
    if (!students.length) {
      listBox.innerHTML = '<p class="placeholder-text">아직 학생이 없어요. 위에서 인원 수를 넣고 만들어 주세요.</p>'
      renderBars()
      return
    }
    listBox.innerHTML = `
      <table class="table students-table">
        <thead><tr>
          <th scope="col" class="pick-cell"><label class="pick"><input type="checkbox" data-pick-all /><span class="visually-hidden">전체 선택</span></label></th>
          <th scope="col">번호</th><th scope="col">별명</th><th scope="col" class="st-time">마지막 입장</th><th scope="col">비밀번호</th><th scope="col">상태</th>
          <th scope="col">관리</th>
        </tr></thead>
        <tbody>
          ${students
            .map(
              (s) => `<tr class="${s.active === false ? 'is-disabled' : ''}${isLocked(s) ? ' is-locked' : ''}">
                <td class="pick-cell"><label class="pick"><input type="checkbox" data-pick="${s.number}" /><span class="visually-hidden">${s.number}번 선택</span></label></td>
                <td class="num-cell">${s.number}</td>
                <td>${s.nickname ? esc(s.nickname) : '<span class="muted">아직 없음</span>'}</td>
                <td class="st-time">${formatTime(s.lastLoginAt)}</td>
                <td>${pinText(s)}</td>
                <td class="st-status-cell">${statusText(s)}</td>
                <td class="st-actions-cell">${rowButtons(s)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
    syncChecks()
  }

  // ── 한 줄 설명: 마우스를 올리거나, 초점이 가거나, 길게 누르면
  let tipFor = null
  let tipTimer = null
  function showTip(btn) {
    const text = btn?.dataset.tip
    if (!text) return
    tipFor = btn
    tipBox.textContent = text
    tipBox.hidden = false
    const r = btn.getBoundingClientRect()
    const w = tipBox.offsetWidth
    const h = tipBox.offsetHeight
    const top = r.top - h - 8 < 4 ? r.bottom + 8 : r.top - h - 8
    tipBox.style.top = `${top}px`
    tipBox.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`
    btn.setAttribute('aria-describedby', 'st-tip-now')
    tipBox.id = 'st-tip-now'
  }
  function hideTip() {
    clearTimeout(tipTimer)
    tipFor?.removeAttribute('aria-describedby')
    tipFor = null
    tipBox.hidden = true
  }
  panel.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return
    const btn = e.target.closest('[data-tip]')
    if (!btn || btn === tipFor) return
    clearTimeout(tipTimer)
    tipTimer = setTimeout(() => showTip(btn), 350)
  })
  panel.addEventListener('pointerout', (e) => {
    const btn = e.target.closest('[data-tip]')
    if (btn && !btn.contains(e.relatedTarget)) hideTip()
  })
  panel.addEventListener('focusin', (e) => {
    const btn = e.target.closest('[data-tip]')
    if (btn && btn.matches(':focus-visible')) showTip(btn)
  })
  panel.addEventListener('focusout', (e) => {
    if (e.target.closest('[data-tip]')) hideTip()
  })
  // 길게 누르기(터치): 설명만 보여 주고 누른 것으로 치지 않음
  let press = null
  let suppressClick = false
  panel.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return
    const btn = e.target.closest('[data-tip]')
    if (!btn) return
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        suppressClick = true
        showTip(btn)
        press = null
      }, LONG_PRESS_MS),
    }
  })
  panel.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
      clearTimeout(press.timer)
      press = null
    }
  })
  const endPress = () => {
    if (press) clearTimeout(press.timer)
    press = null
  }
  panel.addEventListener('pointerup', endPress)
  panel.addEventListener('pointercancel', endPress)
  panel.addEventListener('contextmenu', (e) => {
    if (e.target.closest('[data-tip]')) e.preventDefault() // 길게 누를 때 뜨는 기본 메뉴 대신 설명
  })
  const onScroll = () => {
    if (!panel.isConnected) return window.removeEventListener('scroll', onScroll, true)
    if (!tipBox.hidden) hideTip()
  }
  window.addEventListener('scroll', onScroll, true)

  // ── 누르기 (줄 버튼, 전체 버튼, 도구 막대)
  panel.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('button')
      if (!btn) return
      if (suppressClick && btn.dataset.tip) {
        suppressClick = false
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      suppressClick = false
      if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return

      if (btn.dataset.rowOp) {
        const n = Number(btn.dataset.num)
        const o = OPS[btn.dataset.rowOp]
        // 한 명일 때는 '이 학생들은' → '이 학생은'
        return runOp(btn.dataset.rowOp, [n], { question: o.ask(`${n}번 학생`), result: o.result.replace('이 학생들은', '이 학생은'), ok: o.ok })
      }
      if (btn.dataset.allOp) {
        const op = btn.dataset.allOp
        const a = ALL_OPS[op]
        return runOp(
          op,
          students.map((s) => s.number),
          { question: a.ask(students.length), result: a.result ?? OPS[op].result, ok: a.ok },
        )
      }
      if (btn.dataset.op) return runOp(btn.dataset.op, [...selected].sort((x, y) => x - y))
      if (btn.hasAttribute('data-clear')) {
        selected.clear()
        syncChecks()
      }
    },
    true,
  )

  // ── 체크박스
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
