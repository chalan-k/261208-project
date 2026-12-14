// [학생] 탭 > [메모 이름 한꺼번에 넣기] 창
// - 큰 칸 하나: 한 줄에 한 명 "번호 이름" (예: 1 김하늘). 엑셀에서 번호·이름 두 칸을 복사해 붙여도 됨(탭으로 나뉨)
//   지금 학생 번호와 메모 이름이 미리 들어 있음. 이름을 지우면 그 학생 메모 이름도 지움
//   번호 없이 이름만 여러 줄이면 번호 순서대로 넣음 (1번째 줄 → 가장 작은 번호)
// - 바로 아래 미리보기 "넣기 n명 · 지우기 m명". 없는 번호·10자 넘는 이름·같은 번호 두 번은 올리브색 굵은 글씨로 알리고 [넣기]를 막음
// - 메모 이름은 교사 화면에만 (classes/{반}/private/roster). 학생·갤러리·OpenAI로 보내지 않음
import { esc } from '../lib/dom.js'
import { setRosterLabels } from '../lib/store.js'
import { cleanName, labelProblem, LABEL_MAX } from '../lib/nickname.js'

/** 칸의 글 → { labels: { uid: 이름 }, problems: [문장] } */
export function parseRosterText(text, students) {
  const byNumber = new Map(students.map((s) => [s.number, s]))
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const problems = []
  const labels = {}
  const numbered = lines.map((l) => l.match(/^(\d{1,3})\s*(?:번)?[\s\t,.:)]*(.*)$/))
  if (lines.length && numbered.every((m) => !m)) {
    // 이름만: 번호 순서대로
    if (lines.length > students.length) problems.push(`이름이 ${lines.length}줄인데 학생은 ${students.length}명이에요.`)
    lines.slice(0, students.length).forEach((l, i) => {
      const name = cleanName(l)
      const bad = labelProblem(name)
      if (bad) problems.push(`${students[i].number}번: ${bad}`)
      labels[students[i].uid] = name
    })
    return { labels, problems }
  }
  const seen = new Set()
  lines.forEach((l, i) => {
    const m = numbered[i]
    if (!m) return problems.push(`'${l.slice(0, 12)}' 줄에 번호가 없어요.`)
    const n = Number(m[1])
    const s = byNumber.get(n)
    if (!s) return problems.push(`${n}번 학생이 없어요.`)
    if (seen.has(n)) return problems.push(`${n}번이 두 번 들어 있어요.`)
    seen.add(n)
    const name = cleanName(m[2])
    const bad = labelProblem(name)
    if (bad) problems.push(`${n}번: ${bad}`)
    labels[s.uid] = name
  })
  return { labels, problems }
}

/**
 * @param cls 반, @param students 학생 목록(번호 순), @param roster 지금 메모 이름 { uid: 이름 }
 * @returns Promise<null | { uid: 이름 }> 저장한 뒤의 메모 이름 전체 (닫으면 null)
 */
export function openRosterBulkDialog(cls, students, roster) {
  const d = document.createElement('dialog')
  d.className = 'confirm-box roster-bulk'
  d.setAttribute('aria-labelledby', 'roster-bulk-title')
  const start = students.map((s) => `${s.number} ${roster[s.uid] ?? ''}`.trimEnd()).join('\n')
  d.innerHTML = `
    <p class="confirm-box__q" id="roster-bulk-title">메모 이름 한꺼번에 넣기</p>
    <p class="confirm-box__result">한 줄에 한 명씩 <b>번호 이름</b>으로 써요(이름은 ${LABEL_MAX}자까지). 엑셀에서 번호와 이름 두 칸을 복사해 붙여도 돼요.
      메모 이름은 선생님 화면에만 보여요. 학생, 갤러리, AI에는 보내지 않아요.</p>
    <label for="roster-bulk-text" class="visually-hidden">번호와 메모 이름</label>
    <textarea id="roster-bulk-text" class="roster-bulk__text mono" rows="12" spellcheck="false" aria-describedby="roster-bulk-msg">${esc(start)}</textarea>
    <p class="roster-bulk__msg" id="roster-bulk-msg" data-msg aria-live="polite"></p>
    <div class="confirm-box__actions">
      <button type="button" class="nbtn" data-cancel>취소</button>
      <button type="button" class="nbtn nbtn--dark" data-ok>넣기</button>
    </div>`
  document.body.append(d)
  const back = document.activeElement
  const text = d.querySelector('textarea')
  const msg = d.querySelector('[data-msg]')
  const okBtn = d.querySelector('[data-ok]')
  let result = null
  let parsed = null

  function check() {
    parsed = parseRosterText(text.value, students)
    const changes = Object.entries(parsed.labels).filter(([uid, name]) => (roster[uid] ?? '') !== name)
    const put = changes.filter(([, name]) => name).length
    const clear = changes.length - put
    msg.classList.toggle('is-problem', parsed.problems.length > 0)
    msg.textContent = parsed.problems.length
      ? parsed.problems.slice(0, 4).join(' ') + (parsed.problems.length > 4 ? ` 외 ${parsed.problems.length - 4}곳` : '')
      : changes.length
        ? `넣기 ${put}명${clear ? ` · 지우기 ${clear}명` : ''}`
        : '바뀐 것이 없어요.'
    okBtn.disabled = parsed.problems.length > 0 || !changes.length
    return changes
  }
  text.addEventListener('input', check)
  d.querySelector('[data-cancel]').addEventListener('click', () => d.close())
  okBtn.addEventListener('click', async () => {
    const changes = check()
    if (okBtn.disabled) return
    okBtn.disabled = true
    okBtn.textContent = '넣는 중…'
    try {
      await setRosterLabels(cls.classCode, Object.fromEntries(changes))
      result = { ...roster }
      for (const [uid, name] of changes) {
        if (name) result[uid] = name
        else delete result[uid]
      }
      d.close()
    } catch (err) {
      console.error(err)
      msg.classList.add('is-problem')
      msg.textContent = '저장하지 못했어요. 인터넷 연결과 Firestore 보안 규칙(docs/firestore.rules)을 확인해 주세요.'
      okBtn.textContent = '넣기'
      okBtn.disabled = false
    }
  })
  check()

  return new Promise((resolve) => {
    d.addEventListener('close', () => {
      d.remove()
      if (back instanceof HTMLElement && back.isConnected) back.focus()
      resolve(result)
    })
    d.showModal()
    text.focus()
  })
}
