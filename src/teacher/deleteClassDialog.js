// [반 설정] > 반 정리 > [반 삭제] 확인 창
// - "○○을 삭제할까요?" + 지워지는 것(학생 n명, 감상 m개, 갤러리 글 k개 — 실제 개수) / 남는 것(작품 라이브러리)
// - [감상 기록 먼저 내려받기]: 번호·별명·작품·첫 감상·마무리 감상·상태·날짜 CSV (UTF-8 BOM, src/lib/csv.js)
//   학생 실명·이메일은 원래 없음 → 번호와 별명만
// - 반 이름을 그대로 넣어야 [영구 삭제]가 눌림. 실제 삭제는 서버 함수 teacher action "deleteClass" (서버가 주인·반 이름을 다시 확인)
// - Esc·바깥 클릭으로 닫힘, 처음 포커스는 [취소]. 지우는 동안은 닫히지 않음
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { toCsv, downloadCsv } from '../lib/csv.js'
import { countClassData, listStudents, listClassSessions, listArtworksByIds, latestEssay } from '../lib/store.js'
import { displayTitle } from '../lib/artwork.js'
import { seoulDayKey, toMs } from '../lib/seoulDay.js'

const STATUS_TEXT = { done: '마침', dropped: '그만둠' }

/**
 * 감상 기록 CSV (그만둔 감상은 빼고, 번호 → 날짜 순). [학생] 탭 [− 학생 빼기] 확인 창도 씀
 * @param opts.uids 이 학생들의 감상만 (없으면 반 전체)
 */
export async function downloadClassCsv(cls, { uids = null } = {}) {
  const [students, sessions] = await Promise.all([listStudents(cls.classCode), listClassSessions(cls.classCode)])
  const nick = new Map(students.map((s) => [s.uid, s.nickname ?? '']))
  const only = uids ? new Set(uids) : null
  const list = sessions.filter((s) => s.status !== 'dropped' && (!only || only.has(s.studentUid)))
  const artworks = new Map((await listArtworksByIds([...new Set(list.map((s) => s.artworkId).filter(Boolean))])).map((a) => [a.id, a]))
  const when = (s) => toMs(s.recordAt ?? s.timing?.doneAt ?? s.updatedAt)
  list.sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || when(a) - when(b))
  const rows = list.map((s) => [
    s.number ?? '',
    nick.get(s.studentUid) ?? '',
    displayTitle(artworks.get(s.artworkId)) || '(지워진 작품)',
    s.firstEssay ?? '',
    latestEssay(s),
    STATUS_TEXT[s.status] ?? '하는 중',
    when(s) ? seoulDayKey(when(s)) : '',
  ])
  const header = ['번호', '별명', '작품', '첫 감상', '마무리 감상', '상태', '날짜']
  const who = only ? '_선택한학생' : ''
  downloadCsv(`감상기록_${cls.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_${cls.classCode}${who}.csv`, toCsv(header, rows))
  return rows.length
}

/**
 * @param cls 지울 반 { classCode, name }
 * @returns Promise<null | { deleted: { students, sessions, gallery } }> (닫으면 null)
 */
export function openDeleteClassDialog(cls) {
  const d = document.createElement('dialog')
  d.className = 'confirm-box del-class'
  d.setAttribute('aria-labelledby', 'del-class-title')
  d.innerHTML = `
    <p class="confirm-box__q" id="del-class-title">${esc(cls.name)}을(를) 삭제할까요?</p>
    <ul class="del-class__list">
      <li><b>지워지는 것</b><span class="del-class__counts" data-counts>개수를 세는 중…</span></li>
      <li><b>남는 것</b><span>선생님이 올린 작품과 작품 설명 (작품 라이브러리는 그대로)</span></li>
    </ul>
    <button type="button" class="nbtn" data-csv>감상 기록 먼저 내려받기</button>
    <div class="del-class__field">
      <label for="del-class-name">삭제하려면 반 이름 '${esc(cls.name)}'을 그대로 입력하세요</label>
      <input id="del-class-name" type="text" autocomplete="off" spellcheck="false" />
    </div>
    <p class="del-class__status" data-status role="status" aria-live="polite"></p>
    <div class="confirm-box__actions">
      <button type="button" class="nbtn" data-cancel>취소</button>
      <button type="button" class="nbtn del-class__ok" data-delete-ok disabled>영구 삭제</button>
    </div>`
  document.body.append(d)
  const back = document.activeElement
  const input = d.querySelector('#del-class-name')
  const okBtn = d.querySelector('[data-delete-ok]')
  const status = d.querySelector('[data-status]')
  let busy = false
  let result = null

  const close = () => !busy && d.close()
  input.addEventListener('input', () => (okBtn.disabled = busy || input.value !== cls.name))
  d.querySelector('[data-cancel]').addEventListener('click', close)
  // 바깥(창 밖 어두운 곳) 클릭으로 닫기
  d.addEventListener('click', (e) => {
    if (e.target !== d) return
    const r = d.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  })
  // Esc: 지우는 중에는 닫지 않음
  d.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault()
  })

  countClassData(cls.classCode)
    .then((n) => (d.querySelector('[data-counts]').textContent = `학생 ${n.students}명, 감상 ${n.sessions}개, 갤러리 글 ${n.gallery}개`))
    .catch((err) => {
      console.error(err)
      d.querySelector('[data-counts]').textContent = '학생, 감상 기록, 갤러리 글 모두 (개수를 세지 못했어요)'
    })

  d.querySelector('[data-csv]').addEventListener('click', async (e) => {
    const btn = e.currentTarget
    btn.disabled = true
    status.textContent = '감상 기록을 모으는 중…'
    try {
      const n = await downloadClassCsv(cls)
      status.textContent = `감상 ${n}개를 CSV로 내려받았어요.`
    } catch (err) {
      console.error(err)
      status.textContent = '내려받지 못했어요. 다시 눌러 주세요.'
    } finally {
      btn.disabled = false
    }
  })

  okBtn.addEventListener('click', async () => {
    if (input.value !== cls.name) return
    busy = true
    okBtn.disabled = true
    input.disabled = true
    d.querySelectorAll('[data-cancel], [data-csv]').forEach((b) => (b.disabled = true))
    okBtn.textContent = '지우는 중…'
    status.textContent = '반과 학생, 감상 기록을 지우고 있어요. 창을 닫지 말고 기다려 주세요.'
    try {
      const res = await callApi('teacher', { action: 'deleteClass', classId: cls.classCode, confirmName: input.value })
      result = { deleted: res.deleted }
      busy = false
      d.close()
    } catch (err) {
      console.error(err)
      busy = false
      status.textContent = err.status
        ? err.message
        : '인터넷이 끊겨 다 지우지 못했을 수 있어요. [영구 삭제]를 다시 누르면 남은 것을 이어서 지워요.'
      okBtn.textContent = '영구 삭제'
      input.disabled = false
      okBtn.disabled = input.value !== cls.name
      d.querySelectorAll('[data-cancel], [data-csv]').forEach((b) => (b.disabled = false))
    }
  })

  return new Promise((resolve) => {
    d.addEventListener('close', () => {
      d.remove()
      if (!result && back instanceof HTMLElement && back.isConnected) back.focus()
      resolve(result)
    })
    d.showModal()
    d.querySelector('[data-cancel]').focus()
  })
}
