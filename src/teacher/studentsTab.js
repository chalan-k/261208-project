// [학생] 탭: 학생 목록과 관리 (기능명세 5-3)
// - 학생 번호는 [반 설정] > 새 반 만들기에서 정함 (반과 학생이 한 번에 만들어짐)
// - 표 열: [체크칸] | 번호 | 선생님 메모 이름 | 별명 | 비밀번호(PIN 상태) | 마지막 입장 | 상태 | 관리
// - 메모 이름·별명 칸을 누르면 그 자리에서 고침: Enter·칸 밖 클릭 = 저장, Esc = 취소, 저장되면 ✓ 1초
//   · 메모 이름(선택, 10자): 교사 화면에만. classes/{반}/private/roster { 학생uid: 이름 } (학생·갤러리·OpenAI로 보내지 않음)
//   · 별명(1~10자): 서버 teacher setNickname (같은 반 중복·금칙어·Moderation, 갤러리 글 별명도 바뀜, nicknameHistory 기록)
// - [메모 이름 한꺼번에 넣기]: "번호 이름" 여러 줄 (src/teacher/rosterBulkDialog.js)
// - 표 맨 아래 줄 [+ 학생 추가] [− 학생 빼기]
//   · [+ 학생 추가]: 번호 칸(비어 있는 다음 번호) — "26", "26-28", "30, 32"처럼 (src/lib/numberList.js) → 서버 createStudents { numbers }
//     추가된 줄은 1초 동안 올리브색으로 깜빡임
//   · [− 학생 빼기](전학 등) → 빼기 모드: 체크칸으로 고르고(머리줄 = 전체), 아래 줄 "n명 선택 [선택한 학생 빼기] [취소]"
//     그동안 칸 고치기·학생 추가·줄 버튼·표 위 버튼은 막음. Esc·[취소] = 체크를 모두 풀고 원래 표로
//     [선택한 학생 빼기] → 확인 창(src/teacher/removeStudentsDialog.js) → 서버 removeStudents (감상·갤러리 글·로그인 계정·메모 이름까지)
// - [로그인 카드 인쇄]: 아직 1234인 학생의 카드
// 처음 비밀번호는 모두 1234 → 그대로 들어올 수 있고, 학생이 [내 정보]에서 바꿈. 비밀번호 칸 "1234 (아직 안 바꿈) / 학생이 바꿈" (students.pinChanged)
// 관리 작업은 서버 /api/teacher action "bulk" { classCode, numbers, op } (한 명이면 번호 하나)
// - 줄마다: 상태 칸 오른쪽에 [1234로 되돌리기] [잠김 풀기] [들어오기 막기 / 막기 풀기]
// - 표 위에 늘: [전체 잠김 풀기] [전체 비밀번호 1234로 되돌리기] + 잠김·막힘 차이 안내
// - 체크박스로 고르면 도구 막대 "○명 선택됨 …" (빼기 모드에서는 같은 체크칸으로 뺄 학생을 고름)
// 잠김 = 학생이 비밀번호를 5번 틀려 5분 동안 저절로 막힘 (students.locked + lockedUntil, 서버만 씀)
// 막힘 = 선생님이 일부러 막아 둠 (students.active = false)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { listStudents, getRoster, setRosterLabels } from '../lib/store.js'
import { parseNumberList, spans, MAX_NUMBER } from '../lib/numberList.js'
import { cleanName, nicknameProblem, labelProblem, NICK_MAX, LABEL_MAX } from '../lib/nickname.js'
import { openRemoveStudentsDialog } from './removeStudentsDialog.js'
import { openRosterBulkDialog } from './rosterBulkDialog.js'

export const PRINT_KEY = 'gcn:printCards'
const LONG_PRESS_MS = 500

/** 번호를 인쇄 화면으로 넘기기 (카드에는 "처음 비밀번호: 1234"가 찍힘). [반 설정] 새 반 만들기도 씀 */
export function openPrintCards(cls, cards) {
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
    tip: '비밀번호를 잊은 학생의 비밀번호를 1234로 되돌려요. 학생은 1234로 들어와 [내 정보]에서 다시 바꿀 수 있어요.',
    ok: '되돌리기',
    ask: (who) => `${who}의 비밀번호를 1234로 되돌릴까요?`,
    result: '학생은 1234로 들어올 수 있어요. 잠김도 함께 풀려요.',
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
    result: '학생들은 1234로 들어올 수 있어요.',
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
      <div class="st-head">
        <h3>학생 목록 <span class="sub" data-count></span></h3>
        <div class="st-head__btns">
          <button type="button" class="nbtn nbtn--small" data-roster-bulk hidden>메모 이름 한꺼번에 넣기</button>
          <button type="button" class="nbtn nbtn--small" data-print hidden>로그인 카드 인쇄</button>
        </div>
      </div>
      <p class="help">처음 비밀번호는 모두 <b>1234</b>예요. 학생은 들어와서 [내 정보]에서 바꿀 수 있어요. 아직 1234인 동안은 반 코드와 번호를 아는 친구가 대신 들어갈 수 있으니 바꾸도록 안내해 주세요.</p>
      <p class="form-error" data-error role="alert" hidden></p>
      <div class="st-all" data-all-bar hidden>
        <button type="button" class="st-btn" data-all-op="unlock" data-tip="${esc(OPS.unlock.tip)}">${ALL_OPS.unlock.label}</button>
        <button type="button" class="st-btn" data-all-op="resetPin" data-tip="${esc(OPS.resetPin.tip)}">${ALL_OPS.resetPin.label}</button>
        <p class="st-legend">잠김 = 비밀번호를 여러 번 틀려 잠깐 막힘 · 막힘 = 선생님이 막아 둠</p>
      </div>
      <div class="bulk-bar" data-bulk hidden></div>
      <div class="table-wrap" data-list><p class="placeholder-text">불러오는 중이에요…</p></div>
      <div class="st-add" data-add-row></div>
      <p class="visually-hidden" data-remove-live aria-live="polite"></p>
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
  let roster = {} // 선생님 메모 이름 { uid: 이름 }
  const selected = new Set() // 고른 번호
  let busy = false
  let removeMode = false // [− 학생 빼기]를 누른 동안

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
    if (removeMode) {
      allBar.hidden = true
      bulkBar.hidden = true
      renderAddRow()
      return
    }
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
    const off = removeMode ? ' disabled' : ''
    const btn = (op, extra = '') =>
      `<button type="button" class="st-btn" data-row-op="${op}" data-num="${s.number}" data-tip="${esc(OPS[op].tip)}"
               aria-label="${s.number}번 ${OPS[op].label}"${extra}${off}>${OPS[op].label}</button>`
    return `<div class="st-actions">
      ${btn('resetPin')}
      ${btn('unlock', locked ? '' : ' aria-disabled="true"')}
      ${btn(blockOp)}
    </div>`
  }

  // 메모 이름·별명 칸 (누르면 그 자리에서 고침)
  function editCell(s, kind) {
    const value = kind === 'label' ? roster[s.uid] ?? '' : s.nickname ?? ''
    const what = kind === 'label' ? '선생님 메모 이름' : '별명'
    const empty = kind === 'label' ? '—' : '아직 없음'
    return `<button type="button" class="st-cell" data-edit="${kind}" data-uid="${esc(s.uid)}" aria-label="${s.number}번 ${what}: ${esc(value || '없음')} (눌러서 고치기)"${removeMode ? ' disabled' : ''}>${
      value ? esc(value) : `<span class="muted">${empty}</span>`
    }</button><span class="st-saved" aria-hidden="true" hidden>✓</span>`
  }

  async function loadList() {
    try {
      ;[students, roster] = await Promise.all([
        listStudents(cls.classCode),
        getRoster(cls.classCode).catch((err) => {
          console.error('메모 이름을 읽지 못함 (Firestore 보안 규칙을 게시했는지 확인)', err)
          return {}
        }),
      ])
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
    if (!students.length && removeMode) removeMode = false
    renderTable()
  }

  function renderTable() {
    printBtn.hidden = !students.some((s) => s.pinChanged !== true)
    rosterBtn.hidden = !students.length
    printBtn.disabled = removeMode
    rosterBtn.disabled = removeMode
    panel.querySelector('.section').classList.toggle('is-removing', removeMode)
    renderAddRow()
    if (!students.length) {
      listBox.innerHTML = '<p class="placeholder-text">아직 학생이 없어요. 아래 [+ 학생 추가]로 번호를 넣어 주세요.</p>'
      renderBars()
      return
    }
    listBox.innerHTML = `
      <table class="table students-table">
        <thead><tr>
          <th scope="col" class="pick-cell"><label class="pick"><input type="checkbox" data-pick-all /><span class="visually-hidden">전체 선택</span></label></th>
          <th scope="col">번호</th><th scope="col">선생님 메모 이름</th><th scope="col">별명</th><th scope="col">비밀번호</th><th scope="col" class="st-time">마지막 입장</th><th scope="col">상태</th>
          <th scope="col">관리</th>
        </tr></thead>
        <tbody>
          ${students
            .map(
              (s) => `<tr data-row="${s.number}" class="${s.active === false ? 'is-disabled' : ''}${isLocked(s) ? ' is-locked' : ''}${justAdded.has(s.number) ? ' is-new' : ''}">
                <td class="pick-cell"><label class="pick"><input type="checkbox" data-pick="${s.number}" /><span class="visually-hidden">${s.number}번 선택</span></label></td>
                <td class="num-cell">${s.number}</td>
                <td class="st-edit-cell">${editCell(s, 'label')}</td>
                <td class="st-edit-cell">${editCell(s, 'nick')}</td>
                <td>${pinText(s)}</td>
                <td class="st-time">${formatTime(s.lastLoginAt)}</td>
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

  // ══ 메모 이름·별명 칸 고치기 ══
  let editing = null // { td, kind, uid, input, saving }
  listBox.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-edit]')
    if (!cell || removeMode || busy || cell.disabled) return
    startEdit(cell)
  })

  function startEdit(cell) {
    if (editing) finishEdit(false)
    const td = cell.closest('td')
    const kind = cell.dataset.edit
    const uid = cell.dataset.uid
    const s = students.find((x) => x.uid === uid)
    if (!s) return
    const value = kind === 'label' ? roster[uid] ?? '' : s.nickname ?? ''
    const what = kind === 'label' ? '선생님 메모 이름' : '별명'
    td.innerHTML = `<input type="text" class="st-edit" maxlength="${kind === 'label' ? LABEL_MAX : NICK_MAX}" autocomplete="off" spellcheck="false"
      aria-label="${s.number}번 ${what}" value="${esc(value)}" /><span class="st-edit__msg" role="alert"></span>`
    const input = td.querySelector('input')
    editing = { td, kind, uid, s, input, saving: false, before: value }
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault()
        commitEdit()
      } else if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        finishEdit(false, true)
      }
    })
    input.addEventListener('blur', () => setTimeout(() => editing?.input === input && !editing.saving && commitEdit(), 0))
    input.focus()
    input.select()
  }

  /** 칸을 원래 모양으로 (saved면 ✓ 1초) */
  function finishEdit(saved, refocus = false) {
    if (!editing) return
    const { td, kind, s } = editing
    editing = null
    td.innerHTML = editCell(s, kind)
    if (saved) {
      const mark = td.querySelector('.st-saved')
      mark.hidden = false
      setTimeout(() => (mark.hidden = true), 1000)
    }
    if (refocus) td.querySelector('[data-edit]')?.focus()
  }

  async function commitEdit() {
    if (!editing || editing.saving) return
    const ed = editing
    const value = cleanName(ed.input.value)
    const msg = ed.td.querySelector('.st-edit__msg')
    if (value === ed.before) return finishEdit(false)
    // 별명은 비울 수 없음(1~10자) → 빈칸이면 취소
    if (ed.kind === 'nick' && !value) return finishEdit(false)
    const problem = ed.kind === 'label' ? labelProblem(value) : nicknameProblem(value)
    if (problem) {
      msg.textContent = problem
      return ed.input.focus()
    }
    ed.saving = true
    ed.input.disabled = true
    msg.textContent = ''
    try {
      if (ed.kind === 'label') {
        await setRosterLabels(cls.classCode, { [ed.uid]: value })
        if (value) roster[ed.uid] = value
        else delete roster[ed.uid]
      } else {
        const res = await callApi('teacher', { action: 'setNickname', classCode: cls.classCode, number: ed.s.number, nickname: value })
        ed.s.nickname = res.nickname
      }
      if (editing === ed) finishEdit(true, true)
    } catch (err) {
      console.error(err)
      ed.saving = false
      ed.input.disabled = false
      if (editing !== ed) return
      msg.textContent = err.status
        ? err.message
        : err?.code === 'permission-denied'
          ? '저장하지 못했어요. Firestore 보안 규칙(docs/firestore.rules)을 게시했는지 확인해 주세요.'
          : '저장하지 못했어요. 다시 해 볼까요?'
      ed.input.focus()
    }
  }

  // ══ [메모 이름 한꺼번에 넣기] ══
  const rosterBtn = panel.querySelector('[data-roster-bulk]')
  rosterBtn.addEventListener('click', async () => {
    if (removeMode) return
    const next = await openRosterBulkDialog(cls, students, roster)
    if (!next) return
    roster = next
    renderTable()
    ctx.notify('메모 이름을 넣었어요.')
  })

  // ══ [+ 학생 추가]: 표 맨 아래 얇은 줄 → 번호 칸 ══
  const addRow = panel.querySelector('[data-add-row]')
  const printBtn = panel.querySelector('[data-print]')
  const justAdded = new Set() // 방금 추가한 번호 (1초 깜빡임)
  let addOpen = false

  /** 비어 있는 다음 번호 (마지막 번호 다음, 99를 넘으면 비어 있는 가장 작은 번호) */
  function nextFree() {
    const have = new Set(students.map((x) => x.number))
    const last = students.reduce((m, x) => Math.max(m, x.number), 0)
    if (last < MAX_NUMBER) return last + 1
    for (let n = 1; n <= MAX_NUMBER; n++) if (!have.has(n)) return n
    return ''
  }

  function renderAddRow() {
    if (removeMode) {
      const n = selected.size
      const had = addRow.querySelector('[data-remove-ok]')
      if (had) {
        // 체크할 때마다 막대를 다시 그리지 않음 (포커스 유지)
        addRow.querySelector('[data-remove-count]').textContent = `${n}명 선택`
        had.disabled = !n || busy
      } else {
        addRow.innerHTML = `
          <div class="st-remove-bar">
            <span class="st-remove-bar__count"><b data-remove-count>${n}명 선택</b><span class="st-remove-bar__hint">뺄 학생을 체크해 주세요</span></span>
            <button type="button" class="nbtn st-remove-bar__ok" data-remove-ok${!n || busy ? ' disabled' : ''}>선택한 학생 빼기</button>
            <button type="button" class="nbtn" data-remove-cancel>취소</button>
          </div>`
      }
      return
    }
    if (!addOpen) {
      addRow.innerHTML = `
        <div class="st-foot">
          <button type="button" class="st-add__open" data-add-open>+ 학생 추가</button>
          <button type="button" class="st-remove__open" data-remove-open${students.length ? '' : ' disabled'}>− 학생 빼기</button>
        </div>`
      return
    }
    addRow.innerHTML = `
      <form class="st-add__form" data-add-form novalidate>
        <label for="st-add-num">번호</label>
        <input id="st-add-num" class="st-add__input mono" type="text" inputmode="numeric" autocomplete="off" value="${esc(nextFree())}"
               aria-describedby="st-add-msg" />
        <button type="submit" class="nbtn nbtn--dark nbtn--small" data-add-ok>추가</button>
        <button type="button" class="nbtn nbtn--small" data-add-cancel>취소</button>
        <span class="st-add__msg" id="st-add-msg" data-add-msg aria-live="polite"></span>
      </form>
      <p class="st-add__hint">여러 명은 26-28 또는 30, 32처럼 써요. 처음 비밀번호는 1234예요.</p>`
    const input = addRow.querySelector('#st-add-num')
    input.focus()
    input.select()
    checkAdd()
  }

  /** 번호 칸 검사: 잘못 쓴 곳·이미 있는 번호는 올리브색 굵은 글씨 + [추가] 막기 */
  function checkAdd() {
    const input = addRow.querySelector('#st-add-num')
    if (!input) return null
    const msg = addRow.querySelector('[data-add-msg]')
    const { numbers, problems } = parseNumberList(input.value)
    const have = new Set(students.map((x) => x.number))
    const taken = numbers.filter((n) => have.has(n))
    const all = [...problems, ...(taken.length ? [`${spans(taken)}번은 이미 있어요.`] : [])]
    msg.classList.toggle('is-problem', all.length > 0)
    msg.textContent = all.length ? all.join(' ') : numbers.length > 1 ? `${spans(numbers)}번 (${numbers.length}명)` : ''
    addRow.querySelector('[data-add-ok]').disabled = all.length > 0 || !numbers.length
    return all.length ? null : numbers
  }

  addRow.addEventListener('click', (e) => {
    if (e.target.closest('[data-remove-open]')) return enterRemoveMode()
    if (e.target.closest('[data-remove-cancel]')) return leaveRemoveMode(true)
    if (e.target.closest('[data-remove-ok]')) return removeChosen()
    if (e.target.closest('[data-add-open]')) {
      addOpen = true
      return renderAddRow()
    }
    if (e.target.closest('[data-add-cancel]')) {
      addOpen = false
      renderAddRow()
      addRow.querySelector('[data-add-open]')?.focus()
    }
  })
  addRow.addEventListener('input', checkAdd)
  addRow.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && addOpen && !removeMode) addRow.querySelector('[data-add-cancel]')?.click()
  })
  addRow.addEventListener('submit', async (e) => {
    e.preventDefault()
    const numbers = checkAdd()
    if (!numbers?.length) return
    const ok = addRow.querySelector('[data-add-ok]')
    ok.disabled = true
    ok.textContent = '추가하는 중…'
    showError('')
    try {
      await callApi('teacher', { action: 'createStudents', classCode: cls.classCode, numbers })
      numbers.forEach((n) => justAdded.add(n))
      addOpen = false
      await loadList()
      ctx.notify(`${spans(numbers)}번 학생을 추가했어요. 처음 비밀번호는 1234예요.`)
      listBox.querySelector(`[data-row="${numbers[0]}"]`)?.scrollIntoView({ block: 'nearest' })
      setTimeout(() => {
        numbers.forEach((n) => justAdded.delete(n))
        listBox.querySelectorAll('tr.is-new').forEach((tr) => tr.classList.remove('is-new'))
      }, 1000)
    } catch (err) {
      console.error(err)
      const msg = addRow.querySelector('[data-add-msg]')
      if (msg) {
        msg.textContent = err.message
        msg.classList.add('is-problem')
      }
      ok.textContent = '추가'
      ok.disabled = false
    }
  })

  // ══ [− 학생 빼기]: 빼기 모드 ══
  function enterRemoveMode() {
    if (busy || !students.length) return
    if (editing) finishEdit(false)
    hideTip()
    addOpen = false
    removeMode = true
    selected.clear()
    renderTable()
    panel.querySelector('[data-remove-live]').textContent = '빼기 모드: 뺄 학생을 체크해 주세요. Esc를 누르면 취소돼요.'
    listBox.querySelector('[data-pick-all]')?.focus()
  }

  function leaveRemoveMode(refocus = false) {
    if (!removeMode) return
    removeMode = false
    selected.clear()
    renderTable()
    panel.querySelector('[data-remove-live]').textContent = ''
    if (refocus) addRow.querySelector('[data-remove-open]')?.focus()
  }

  // Esc = 취소 (확인 창이 열려 있을 때는 창이 먼저 닫힘)
  const onKey = (e) => {
    if (!panel.isConnected) return document.removeEventListener('keydown', onKey)
    if (e.key === 'Escape' && removeMode && !busy && !document.querySelector('dialog[open]')) leaveRemoveMode(true)
  }
  document.addEventListener('keydown', onKey)

  async function removeChosen() {
    const chosen = students.filter((s) => selected.has(s.number))
    if (!chosen.length || busy) return
    const res = await openRemoveStudentsDialog(cls, chosen)
    if (!res) return
    busy = true
    try {
      ctx.notify(`${res.removed}명을 뺐어요. (감상 ${res.sessions}개, 갤러리 글 ${res.gallery}개도 지움)`)
      // "내 반" 학생 수 (다음에 [반 설정]을 열 때도 실제 수를 다시 셈)
      cls.studentCount = res.studentCount
      const listed = ctx.classes?.find((c) => c.classCode === cls.classCode)
      if (listed) listed.studentCount = res.studentCount
      removeMode = false
      selected.clear()
      panel.querySelector('[data-remove-live]').textContent = ''
    } finally {
      busy = false
    }
    await loadList()
    addRow.querySelector('[data-remove-open]')?.focus()
  }

  // ══ [로그인 카드 인쇄]: 아직 처음 비밀번호(1234)인 학생 ══
  printBtn.addEventListener('click', () => {
    const cards = students.filter((x) => x.pinChanged !== true).map((x) => ({ number: x.number, pin: '1234' }))
    if (cards.length) openPrintCards(cls, cards)
  })

  await loadList()
}

