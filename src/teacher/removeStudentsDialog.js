// [학생] 탭 > [− 학생 빼기] > [선택한 학생 빼기] 확인 창
// - "3명(5번, 12번, 26번)을 반에서 뺄까요?"
// - "이 학생들의 감상 n개, 갤러리 글 k개, 로그인 계정이 함께 지워져요. 되돌릴 수 없어요." (실제 개수를 셈)
// - [감상 기록 먼저 내려받기]: 반 삭제와 같은 CSV를 고른 학생만 (src/teacher/deleteClassDialog.js downloadClassCsv)
// - [취소] [빼기] — 처음 포커스는 [취소]. Esc·바깥 클릭으로 닫힘. 빼는 동안은 닫히지 않음
// - 실제로 빼기는 서버 teacher action "removeStudents" { classId, uids } (서버가 반 주인인지 다시 확인)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { countStudentData } from '../lib/store.js'
import { downloadClassCsv } from './deleteClassDialog.js'

/**
 * @param cls 반 { classCode, name }
 * @param students 뺄 학생 [{ uid, number }] (번호 순)
 * @returns Promise<null | { removed, sessions, gallery, numbers, studentCount }> (닫으면 null)
 */
export function openRemoveStudentsDialog(cls, students) {
  const numbersText = students.map((s) => `${s.number}번`).join(', ')
  const d = document.createElement('dialog')
  d.className = 'confirm-box del-class rm-students'
  d.setAttribute('aria-labelledby', 'rm-students-title')
  d.setAttribute('aria-describedby', 'rm-students-what')
  d.innerHTML = `
    <p class="confirm-box__q" id="rm-students-title">${students.length}명(${esc(numbersText)})을 반에서 뺄까요?</p>
    <p class="confirm-box__result" id="rm-students-what" data-what>이 학생들의 감상 기록(개수를 세는 중…), 갤러리 글, 로그인 계정이 함께 지워져요. 되돌릴 수 없어요.</p>
    <p class="del-class__status" data-status role="status" aria-live="polite"></p>
    <div class="confirm-box__actions rm-students__actions">
      <button type="button" class="nbtn rm-students__csv" data-csv>감상 기록 먼저 내려받기</button>
      <button type="button" class="nbtn" data-cancel>취소</button>
      <button type="button" class="nbtn del-class__ok" data-ok>빼기</button>
    </div>`
  document.body.append(d)
  const back = document.activeElement
  const status = d.querySelector('[data-status]')
  const okBtn = d.querySelector('[data-ok]')
  let busy = false
  let result = null

  const close = () => !busy && d.close()
  d.querySelector('[data-cancel]').addEventListener('click', close)
  d.addEventListener('click', (e) => {
    if (e.target !== d) return
    const r = d.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  })
  d.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault()
  })

  // 실제 개수 (학생마다 감상·갤러리 글 수를 더함)
  Promise.all(students.map((s) => countStudentData(cls.classCode, s.uid)))
    .then((list) => {
      const n = list.reduce((a, c) => a + c.sessions, 0)
      const k = list.reduce((a, c) => a + c.gallery, 0)
      d.querySelector('[data-what]').textContent = `이 학생들의 감상 ${n}개, 갤러리 글 ${k}개, 로그인 계정이 함께 지워져요. 되돌릴 수 없어요.`
    })
    .catch((err) => {
      console.error(err)
      d.querySelector('[data-what]').textContent = '이 학생들의 감상 기록, 갤러리 글, 로그인 계정이 함께 지워져요. 되돌릴 수 없어요.'
    })

  d.querySelector('[data-csv]').addEventListener('click', async (e) => {
    const btn = e.currentTarget
    btn.disabled = true
    status.textContent = '감상 기록을 모으는 중…'
    try {
      const n = await downloadClassCsv(cls, { uids: students.map((s) => s.uid) })
      status.textContent = `감상 ${n}개를 CSV로 내려받았어요.`
    } catch (err) {
      console.error(err)
      status.textContent = '내려받지 못했어요. 다시 눌러 주세요.'
    } finally {
      btn.disabled = false
    }
  })

  okBtn.addEventListener('click', async () => {
    busy = true
    d.querySelectorAll('button').forEach((b) => (b.disabled = true))
    okBtn.textContent = '빼는 중…'
    status.textContent = '학생과 감상 기록을 지우고 있어요. 창을 닫지 말고 기다려 주세요.'
    try {
      result = await callApi('teacher', { action: 'removeStudents', classId: cls.classCode, uids: students.map((s) => s.uid) })
      busy = false
      d.close()
    } catch (err) {
      console.error(err)
      busy = false
      status.textContent = err.status ? err.message : '인터넷이 끊겨 다 빼지 못했을 수 있어요. 다시 눌러 주세요.'
      okBtn.textContent = '빼기'
      d.querySelectorAll('button').forEach((b) => (b.disabled = false))
    }
  })

  return new Promise((resolve) => {
    d.addEventListener('close', () => {
      d.remove()
      if (back instanceof HTMLElement && back.isConnected) back.focus()
      resolve(result)
    })
    d.showModal()
    d.querySelector('[data-cancel]').focus()
  })
}
